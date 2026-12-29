// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import test from "node:test"

const { parse } = createRequire(import.meta.url)("next/dist/compiled/babel/parser")
const root = new URL("../../../", import.meta.url)
const read = path => readFileSync(new URL(path, root), "utf8")
const english = JSON.parse(read("src/i18n/messages/en-GB.json"))
const russian = JSON.parse(read("src/i18n/messages/ru.json"))

// These files show text before the account is known.
const notInterface = new Map([
  ["src/app/layout.tsx", "browser metadata before sign-in"],
  ["src/components/identity-forms.tsx", "sign-in form before the account is known"],
])
// This wording is printed on the contract sheet or inserted into the contract.
const documentText = new Map([
  ["src/components/contract-workspace.tsx", ["Commercial agreement", "Draft", "and", "Footnotes"]],
  ["src/app/workspace/[organisationId]/letterheads/designer.tsx", ["Sample services agreement", "The services and deliverables are described in",
    "The supplier will provide an initial report in the agreed format", "An example client-facing footnote", "Include the agreed delivery dates"]],
  ["src/components/insert-commands.tsx", ["For and on behalf of"]],
])
const productNames = /^(Crossclause|DOCX|PDF|UTC|Word|Markdown|AI|CC|C)$/
const textAttributes = /^(aria-label|aria-description|placeholder|title|label|alt|description|heading|failureLabel)$/

function flatten(messages, prefix = "", entries = new Map()) {
  for (const [key, value] of Object.entries(messages)) {
    if (typeof value === "string") entries.set(prefix + key, value)
    else flatten(value, prefix + key + ".", entries)
  }
  return entries
}

function parameters(message) {
  return [...new Set([...message.matchAll(/\{\s*(\w+)\s*[,}]|<(\w+)>/g)].map(match => match[1] ?? match[2]))].sort()
}

function* nodes(node, parent) {
  if (typeof node?.type !== "string") return
  yield [node, parent]
  for (const [key, value] of Object.entries(node)) {
    if (/^(loc|leadingComments|trailingComments|innerComments)$/.test(key)) continue
    for (const child of Array.isArray(value) ? value : [value]) if (child && typeof child === "object") yield* nodes(child, node)
  }
}

const sources = readdirSync(new URL("src/", root), { recursive: true })
  .filter(path => /\.tsx?$/.test(path)).map(path => {
    const file = "src/" + path.replaceAll("\\", "/")
    const plugins = file.endsWith("x") ? ["typescript", "jsx"] : ["typescript"]
    return { file, nodes: [...nodes(parse(read(file), { sourceType: "module", plugins }).program)] }
  })

test("UX-001 both interface languages define the same messages and parameters", () => {
  const [first, second] = [flatten(english), flatten(russian)]
  assert.deepEqual([...second.keys()].sort(), [...first.keys()].sort())
  for (const [key, message] of first) assert.deepEqual(parameters(second.get(key)), parameters(message), key)
})

function translatorNamespace(node) {
  const call = node?.type === "AwaitExpression" ? node.argument : node
  if (call?.type !== "CallExpression" || !/^(use|get)Translations$/.test(call.callee.name)) return undefined
  const [namespace] = call.arguments
  return namespace?.type === "StringLiteral" ? namespace.value : undefined
}

function possibleKeys(node) {
  if (node?.type === "StringLiteral") return [node.value]
  if (node?.type === "ConditionalExpression") return [...possibleKeys(node.consequent), ...possibleKeys(node.alternate)]
  if (node?.type === "TemplateLiteral") return [node.quasis.map(part => part.value.cooked)]
  return []
}

test("UX-001 every message named in the interface exists", () => {
  const messages = [...flatten(english).keys()]
  const missing = []
  for (const source of sources) {
    const translators = new Map()
    const add = (name, namespace) => {
      if (name && namespace) translators.set(name, [...translators.get(name) ?? [], namespace])
    }
    for (const [node] of source.nodes) {
      if (node.type !== "VariableDeclarator") continue
      add(node.id.name, translatorNamespace(node.init))
      const all = node.init?.type === "AwaitExpression" ? node.init.argument : undefined
      if (node.id.type === "ArrayPattern" && all?.type === "CallExpression" && all.arguments[0]?.type === "ArrayExpression") {
        node.id.elements.forEach((element, index) => add(element?.name, translatorNamespace(all.arguments[0].elements[index])))
      }
    }
    for (const [node] of source.nodes) {
      if (node.type !== "CallExpression") continue
      const name = node.callee.name ?? (/^(rich|markup)$/.test(node.callee.property?.name) ? node.callee.object?.name : undefined)
      const namespaces = translators.get(name)
      if (!namespaces) continue
      for (const key of possibleKeys(node.arguments[0])) {
        const matches = namespaces.some(namespace => typeof key === "string"
          ? messages.includes(`${namespace}.${key}`)
          : messages.some(message => message.startsWith(`${namespace}.${key[0]}`) && message.endsWith(key.at(-1))))
        if (!matches) missing.push(`${source.file}:${node.loc.start.line} ${name}(${[key].flat().join("…")})`)
      }
    }
  }
  assert.deepEqual(missing, [])
})

test("UX-001 pages and controls take their wording from the message files", () => {
  const found = []
  for (const source of sources) {
    if (!source.file.endsWith(".tsx") || notInterface.has(source.file)) continue
    for (const [node, parent] of source.nodes) {
      let text
      if (node.type === "JSXText") text = node.value
      else if (node.type === "StringLiteral" && parent.type === "JSXAttribute") {
        if (textAttributes.test(parent.name.name.name ?? parent.name.name)) text = node.value
      } else if (node.type === "StringLiteral" || node.type === "TemplateElement") {
        const value = node.type === "StringLiteral" ? node.value : node.value.cooked
        if (/^[A-Z][a-z’]+ [a-z]/.test(value)) text = value
      }
      const phrase = text?.replace(/&\w+;/g, " ").replace(/\s+/g, " ").replace(/^[\s·.,:()–—-]+|[\s·.,:()–—-]+$/g, "")
      if (phrase && /[A-Za-z]{2}/.test(phrase) && !productNames.test(phrase) &&
        !documentText.get(source.file)?.includes(phrase)) found.push(`${source.file}:${node.loc.start.line} ${phrase}`)
    }
  }
  assert.deepEqual(found, [])
})
