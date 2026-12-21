// SPDX-License-Identifier: AGPL-3.0-only
import { draftingBriefFields } from "@/lib/drafting-brief"
import { projectTemplateDraftingFields, projectTemplateHeadingRows,
  type ProjectTemplateDraftingField, type ProjectTemplateOutline } from "@/lib/project-template-outlines"

export type ProjectOutlineLabels = {
  defaults: string
  defaultFields: Record<ProjectTemplateDraftingField, string>
  outline: string
  required: string
  inputs: string
}

export function ProjectOutlineSummary({ outline, labels, idPrefix }: {
  outline: ProjectTemplateOutline
  labels: ProjectOutlineLabels
  idPrefix: string
}) {
  const nested = outline.headingDepths?.some(depth => depth > 0)
  return <>
    {outline.purpose && <p>{outline.purpose}</p>}
    {outline.draftingDefaults && Object.keys(outline.draftingDefaults).length > 0 && <section aria-labelledby={idPrefix + "-defaults"}>
      <h3 id={idPrefix + "-defaults"}>{labels.defaults}</h3>
      <dl>{projectTemplateDraftingFields.map(({ name }) => {
        const value = outline.draftingDefaults?.[name]
        return value && <div key={name}><dt>{labels.defaultFields[name]}</dt><dd>{value}</dd></div>
      })}</dl>
    </section>}
    <section aria-labelledby={idPrefix + "-outline"}>
      <h3 id={idPrefix + "-outline"}>{labels.outline}</h3>
      <ol className={nested ? "template-numbered-outline" : undefined} role="list">
        {projectTemplateHeadingRows(outline).map(({ heading, depth, number }, index) =>
          <li key={number} style={depth ? { marginInlineStart: Math.min(depth, 6) * 12 } : undefined}>
            {nested ? number + ". " : ""}{heading}
            {outline.requiredSections?.includes(index + 1) && <span className="font-medium"> · {labels.required}</span>}
            {outline.clauseTexts?.[index] && <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{outline.clauseTexts[index]}</p>}
          </li>)}
      </ol>
    </section>
    {outline.requiredFields.length > 0 && <section aria-labelledby={idPrefix + "-inputs"}>
      <h3 id={idPrefix + "-inputs"}>{labels.inputs}</h3>
      <ul>{draftingBriefFields.filter(field => outline.requiredFields.includes(field.name))
        .map(({ name, label }) => <li key={name}>{label}</li>)}</ul>
    </section>}
  </>
}
