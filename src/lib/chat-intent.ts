// SPDX-License-Identifier: AGPL-3.0-only

// Each tool has two standalone names and a pattern for requests in context.
// Specific tasks such as comparing a proposal take priority over general review.
const tasks = [
  ["repair", "resolve conflicts", "устранить противоречия",
    /\b(?:resolve|reconcile|repair|fix|correct|align|harmonise|remove)\b.*\b(?:contradictions?|conflicts?|inconsistenc(?:y|ies)|terms|deadlines?|clauses?)\b|(?:устрани|исправь|разреши|согласуй|синхронизируй|приведи).*(?:противореч|несоответств|расхожден|конфликт|срок|между пункт|в соответствие)/u],
  ["scenarios", "scenario checks", "проверка сценариев",
    /\bscenarios?\b|сценари/u],
  ["simulation", "dispute simulation", "симуляция спора",
    /\bdispute simulation\b|(?:simulate|model|play out) (?:a |the )?(?:dispute|trial|hearing)\b|(?:смоделируй|разыграй|симулируй|симуляци[юя]) (?:судебный )?спор/u],
  ["attack", "attack my contract", "атака на договор",
    /\b(?:challenge|weaknesses|weak points|loopholes|attack|argue against)\b|атакуй|атаковать|оспор|уязвим|слабы[ех] мест|лазейк|против нашей позиции/u],
  ["memory", "memory", "память",
    /\b(?:remember|memory|save (?:these |the )?facts?)\b|запомни|сохрани факт|памят[ьи]|факты из чата/u],
  ["facts", "my facts", "мои факты",
    /^(?:(?:show|open|list|find) (?:me )?(?:(?:my|the) )?(?:saved |private |client |company )?facts|(?:покажи|открой|найди) (?:мне )?(?:мои |сохраненные )?факты)(?: |$)/u],
  ["rules", "company rules", "правила компании",
    /^(?:(?:show|open|list|find) (?:me )?(?:(?:the|our|my) )?company rules|(?:покажи|открой|найди) (?:мне )?правила (?:нашей )?компании)(?: |$)/u],
  ["experience", "company experience", "опыт компании",
    /\b(?:company experience|lessons learnt|past incidents)\b|опыт компании|прошлые инциденты/u],
  ["tests", "contract tests", "тесты договора",
    /\b(?:contract tests?|regression|tests)\b|тесты|тестов|регресси/u],
  ["preview", "print preview", "предпросмотр",
    /\b(?:preview|pdf|print copy)\b|предпросмотр|печатн\p{L}* верси/u],
  ["overview", "contract overview", "обзор договора",
    /\b(?:overview|summary|summarise)\b|обзор|сводк|резюме/u],
  ["search", "project search", "поиск по проекту",
    /\b(?:where else|search (?:the )?project|other contracts?)\b|где еще|по проекту|других договорах/u],
  ["rationale", "decision history", "обоснования решений",
    /\b(?:rationale|decision history|why (?:did we|was this))\b|обосновани|почему мы выбрали/u],
  ["notes", "internal notes", "внутренние заметки",
    /\b(?:comments|notes|discussion)\b|заметк|комментари|обсуждени/u],
  ["proposals", "proposed edits", "предложенные правки",
    /\b(?:(?:pending|open|clause) proposals|proposed edits)\b|предложени\p{L}* (?:правок|к пункту)|(?:несогласованные|предложенные) правки/u],
  ["negotiation", "negotiation assistant", "переговоры",
    /\b(?:negotiations?|counter[ -]?offer|redlines?|(?:client|customer)s? (?:edits|changes))\b|переговор|встречн\p{L}* предложени|правк\p{L}* клиент|красн\p{L}* лини/u],
  ["deal", "deal consistency", "сверка договоренностей",
    /\b(?:deal consistency|agreed terms|proposal|correspondence)\b|условия сделки|договоренност|коммерческ\p{L}* предложени|переписк/u],
  ["changes", "version history", "история версий",
    /\b(?:changed|who edited|version history|edit history|versions|revisions)\b|изменил|поменял|истори\p{L}* (?:изменени|правок|верси)|сравни версии/u],
  ["compare", "compare wording", "сравнить формулировки",
    /\b(?:compare|try|optimise|optimize) (?:the |this )?(?:alternative |different )?(?:wording|alternatives|versions of |options for )|(?:сравни|попробуй|оптимизируй) (?:разные |другие )?(?:вариант|формулировк)/u],
  ["edit", "agent edits", "правки ии",
    /^(?:rewrite|redraft|edit|rephrase|reword|amend|suggest edits|перепиши|измени|переформулируй|исправь|предложи (?:правки|формулировку))(?: |$)/u],
  ["sources", "sources", "источники",
    /\b(?:sources|bookmarks)\b|источники|закладки/u],
  ["research", "research", "исследование",
    /\b(?:research|laws?|statutes?|case law|court cases?|judge?ments?|legislation|legal)\b|закон|праву|правов|судебн|прецедент/u],
  ["checks", "integrity checks", "проверки договора",
    /\b(?:checks|integrity|broken (?:links|references))\b|целостност|ошибки ссылок|битые ссылки|проверки/u],
  ["map", "link map", "карта связей",
    /\b(?:map|dependencies|linked|references)\b|связ|зависимост|ссылается|карту/u],
  ["questions", "open questions", "открытые вопросы",
    /\bquestions\b|вопросы|что осталось решить/u],
  ["review", "review agreement", "проверить договор",
    /\b(?:contradictions?|conflicts?|risks?|inconsistencies)\b|противореч|риск|^(?:check|review|analyse) (?:the |this |my )?(?:entire |whole )?(?:agreement|contract|document)\b|^(?:проверь|проанализируй) (?:весь )?(?:договор|контракт|документ)/u],
] as const

export type ChatIntent = typeof tasks[number][0]

const toolNames = new Map<string, string>(tasks.map(([id, english, russian]) => [id, english + " " + russian]))

export function chatToolNames(id: string) {
  return toolNames.get(id) ?? ""
}

// A noun in pasted contract wording is rarely a request to use that tool.
const requestWords = new Set([
  "show find check compare run rerun open list flag explain start suggest how who what which where is are does can could why",
  "attack challenge simulate model play remember save review research rewrite redraft edit rephrase reword amend analyse search summarise",
  "покажи поищи найди проверь сравни сверь запусти открой объясни предложи проведи как кто что какие какой где есть почему",
  "атакуй оспорь смоделируй разыграй симулируй запомни сохрани перепиши измени переформулируй исправь проанализируй",
  "try optimise optimize resolve reconcile repair fix correct align harmonise remove попробуй оптимизируй устрани разреши согласуй синхронизируй приведи",
].flatMap(words => words.split(" ")))

const negated = /(?:^| )(?:dont|do not|not to|never|without|не|без)(?: |$)/u

function suggestion(request: string) {
  // Keep the built-in local lookup prompts quiet.
  if (request === "show the integrity checks" || request === "покажи результаты проверки") return
  // A negative condition in a hypothetical question is still a scenario.
  if (/^(?:what if|what happens if|(?:а )?что(?: будет)? если|а если) /u.test(request)) return "scenarios"
  if (negated.test(request)) return
  const explicit = requestWords.has(request.split(" ", 1)[0])
  return tasks.find(([, en, ru, pattern]) => request === en || request === ru || (explicit && pattern.test(request)))?.[0]
}

function requests(text: string) {
  return text.toLowerCase().replaceAll("ё", "е")
    .replace(/(?<=\p{L})['’](?=\p{L})/gu, "") // Keep contractions and possessives in one word.
    .replace(/^[ \t]*>.*$/gmu, "")
    .replace(/```.*?(?:```|$)|`[^`]*(?:`|$)/gsu, " ")
    .replace(/«[^»]*»?|„[^“]*“?|“[^”]*”?|"[^"]*"?|‘[^’]*’?|'[^']*'?/gu, " ")
    .replace(/что( будет)?,\s+если/gu, "что$1 если")
    .split(/[!?;,\n]|\.(?!\d)|\s(?:then|but|затем|потом|но)\s/u)
    .flatMap(sentence => {
      const parts = sentence.split(/\s(?:and|и)\s/u)
      // “Don't attack and rewrite” excludes both actions.
      return negated.test(parts[0]) ? [parts[0]] : parts
    })
}

// Pure, local suggestions. Never dispatch a task based on wording.
export function suggestedChatActions(text: string, allowed?: ReadonlySet<string>, limit = 3): ChatIntent[] {
  const actions = new Set<ChatIntent>()
  for (const part of requests(text)) {
    const request = part.trim().replace(/\s+/gu, " ")
      .replace(/^(?:(?:please|can you|could you|можешь|пожалуйста|давай|а потом|затем|потом|then) )+/u, "")
    const task = suggestion(request)
    if (task && (!allowed || allowed.has(task))) actions.add(task)
    if (actions.size === limit) break
  }
  return [...actions]
}
