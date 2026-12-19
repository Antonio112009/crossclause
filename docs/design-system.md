[Home](../README.md) / [Screen map](workspace.md) / [Interface requirements](requirements/interface.md)

# Design system

Implementation proposal for Next.js, Tailwind and shadcn/ui. Validate sample values in the first prototype. Follow [shadcn/ui theming](https://ui.shadcn.com/docs/theming) for semantic CSS variables. Keep document styles in the pinned presentation version. The shell can be dark while the print sheet remains white.

## Application surfaces

Use the same interlocking page mark and wordmark throughout. On screen, use a soft blue canvas and navigation surfaces, white work surfaces, blue primary actions and soft blue selection fills. Use an icon beside the page title on task screens, a compact segmented control for alternative views and a visible focus ring for keyboard navigation. Leave room for translated labels to wrap. Keep warnings and errors distinct from selection. Do not apply application decoration to document content or printed output.

### Home and editing

Use the folded sheets on Home to identify the document workspace. Present the signed-in name, organisation directory and a direct route to creation. Group review, drafting and flag counts with their organisation. Keep recent saves in aligned rows with a single link for each revision. Never imply that a restricted or unavailable count is zero.

In the editor use the brand for Home, the organisation switcher for context and the project name for the document list. Keep version history and tags beside sharing. Separate document actions from editing tools. Use a visible grip and keyboard focus on each resizable boundary. Keep widths with the tools when their positions are exchanged.

## Visual tokens

| Semantic role | Light | Dark | Use |
| --- | --- | --- | --- |
| background | #E8F2FB | #101724 | Workspace around the sheet |
| card, popover | #FFFFFF | #192333 | Panels, menus and dialogs |
| foreground | #17243A | #F1F5FB | Main labels and controls |
| muted-foreground | #52637B | #B1BED2 | Metadata and supporting text |
| primary | #194FAC | #A6C8FF | Main action and current navigation |
| primary-foreground | #FFFFFF | #0C2143 | Text on primary |
| border | #DCE3ED | #35455C | Decorative dividers |
| input | #7B8DA5 | #8192AC | Interactive boundaries |
| ring | #194FAC | #9FC5FF | Two-pixel focus outline with offset |
| selection | #DBEAFE | #223B59 | Active navigation, outline items and pressed tools |
| destructive | #A22637 | #FFA4AE | Irreversible action or failure label |
| warning | #865000 | #FFD083 | Attention label with icon |
| success | #17664C | #8DDEBD | Confirmed result with icon |

Use token pairs on their specified surfaces. Target at least 4.5:1 for normal text and 3:1 for large text and control boundaries. Verify focus against adjacent surfaces in both themes. Decorative dividers must never be the only indication of interactivity. For client pages use explicit ink, paper and branding tokens. Review highlights never become document styles.

## Type and geometry

| Element | Proposed default |
| --- | --- |
| Shell | Locally available system sans with Latin and Cyrillic. Body 14/21 px, metadata 13/18 px, page title 24/32 px |
| Document | Self-hosted serif with verified embedding rights and Cyrillic coverage. Starter body 11.5/17 pt, headings 18/23 and 14/19 pt. Print in physical units |
| Spacing | 4 px base. Steps 4, 8, 12, 16, 24, 32, 48. Card padding 20, rows 44 high, toolbar 48 high |
| Edges | 6 px control radius, 10 px panel radius, 1 px rules. Elevation only for overlays and the document sheet |
| Page | A4 default with 22 mm margins. Continuous reading width around 72 characters. Provide zoom and fit-width without changing stored font size |
| Input | Touch targets at least 44 px on tablet. Preserve visible labels at 200% zoom. Tabular figures for amounts, dates and clause numbers |

## Responsive layout

- **From 1440 px.** Proposed outline 240 px, inspector 352 px, 16 px gutters. Give remaining space to the sheet. Allow a second 320 px pinned tool only when at least 720 px remains for the document after gutters.
- **1024–1439 px.** One secondary panel by default. Swap overlay tools using a back stack. Preserve the active selection when resizing.
- **768–1023 px.** One main view with a touch-accessible sheet for the outline or inspector. Use full-width comparison switching where columns would be unreadable. Keep mobile keyboard clear of the active input.
- **Below 768 px.** Prioritise reading, accessible link inspection and return. Reflow the reading view. Offer pan and zoom for actual print geometry. Never silently change contractual layout.

## Component recipes

| Surface | shadcn/ui building blocks | Behaviour contract |
| --- | --- | --- |
| Home | Card, Badge, Button, Skeleton | [Workspace cards](requirements/interface.md#ux-005). Separate activity, waiting counts and scoped empty states |
| Project | Sidebar, Breadcrumb, Table, Dropdown Menu, Sheet | [Folders](requirements/workspace.md#org-011). Drag and keyboard Move share one command |
| Editor | Resizable, Tabs, Scroll Area, Tooltip, Popover | [Panel navigation](requirements/interface.md#ux-007). Preserve selection while interacting with controls |
| Review | Accordion, Badge, Alert, Scroll Area | [Findings](requirements/review.md#rev-003). Show excerpt, reason, consequence and decision in order |
| Commands | Command, Dialog, Context Menu | [Palette](requirements/interface.md#ux-004) and [selection actions](requirements/interface.md#ux-011). Keep the selection range stable |
| Conversations | Textarea, Popover, Sheet | [Mentions](requirements/assistant.md#ast-006). Show scope and version before submission |
| History | Table, Dialog, Alert Dialog | [Selective reversal](requirements/drafting.md#doc-017). Preview changes before confirmation |
| Notifications | Popover, Tabs, Badge | [Inbox](requirements/collaboration.md#col-005). A read alert is distinct from a resolved risk |

Use one primitive family consistently. Confirm exact component APIs when scaffolding. Keep editor nodes and print layout free of dependencies on shell components.

## State and accessibility contract

| Situation | Visual and interaction response |
| --- | --- |
| Loading, empty, unavailable | Reserve final dimensions. Show skeleton, then either a next action or a retry. Never substitute zero findings for failed retrieval |
| Sync pending, saved, offline | Short text and icon near revision. Announce state changes without taking focus. Keep local text visible |
| Conflict | Show both attributed values and base text, preserve all work, offer explicit resolution. Never use a transient toast as the only warning |
| Stale or partial analysis | Show input version, changed dependency, missing coverage, next step and applicable cost before rerun |
| Restricted or revoked | Clear protected text, counts and previews. Return focus to the nearest authorised workspace |
| AI suggestion | Underline plus keyboard-accessible explanation. Use a distinct marker for absent content. Proposed and applied text remain distinguishable |

Use logical heading levels, labelled landmarks and predictable focus restoration. Escape dismisses the innermost overlay first. Respect reduced motion. Do not animate page reflow. Test Russian expansion, mixed scripts, long company names, pasted URLs, narrow tables and negative currency amounts.

## Prototype boards

1. **Home and project.** Two companies, one isolated, three outstanding reviews and a failed activity request. Check that the user can distinguish unavailable data from an empty queue.
2. **Draft and inspect.** A payment clause, nested reference and unfinished Russian chat message. Test the wide, tablet and keyboard routes in [O](acceptance.md#o).
3. **Review and resolve.** Two conflicting price edits with author names, a later independent change and an assistant suggestion. Show the comparison, reversal preview and current cost in [Q](acceptance.md#q) and [S](acceptance.md#s).

Capture screenshots and interaction evidence for each board before treating the design as validated.

## Workspace navigation and document tools

Use the same brand, account actions, focus ring, spacing and type scale on Home, organisation, project and folder screens. At each level give the current name the strongest heading. Show the parent route beside the workspace controls. Keep the primary action close to the title. Group authorised destinations in a collapsible navigation area. On small screens place navigation above content so that it cannot obscure the active form.

On the project page give the contract list the first reading position after the heading and filters. Retain the quick draft form after the results. Keep view options and personal shortcuts distinct from shared pins. Opening a document replaces project navigation with its [outline](requirements/interface.md#ux-006). Keep [presence](requirements/collaboration.md#col-002) in the editor toolbar, with initials for quick recognition and names and modes available on expansion. Never simulate connections.

Check the same journey with keyboard navigation, long names, narrow screens and restricted roles. Follow [Home](requirements/interface.md#ux-005), [project access](requirements/workspace.md#org-003) and [list preferences](requirements/workspace.md#org-012).

### Applying the layout across screens

| Screen | Main content | Navigation and secondary work |
| --- | --- | --- |
| Home | Accessible organisations, prioritised review work and links back to drafts | Language and account preferences. Hide cross-company summaries for isolated organisations |
| Organisation | Projects, resume action and recent activity | Search, reviews and notifications first. Group membership, security and company settings separately |
| Project and folders | Documents, their status, type and tags. Place layout controls next to filters | Provide the same project destinations on both pages. Keep the parent route visible when navigation is folded |
| Editor | The active clause and the saved revision in context | The outline and inspector collapse independently. When chat is on the left, the outline moves right. Keep one overlay at narrow widths |
| History and review · proposed | Chronological rows or findings, with a persistent link back to the contract | Preview changes in context before restoring or resolving. Show author, time and original revision beside the change |
| Search and notifications · proposed | Results grouped by source, with the current scope in the heading | Retain filters and scroll position on return. Recheck access before showing a preview |

### Project library

Keep the project tree and its navigation together. Use a distinct active row and an independent disclosure control. Show folder locations in the project table, keep tags with the title and use the same status wording as the filters. Align actions in the final column. At narrow widths stack the row fields beneath the title, retaining links and move confirmation. Use the editor divider interaction on desktop.

### Editor walkthrough

1. Open a draft containing a definition, an acceptance clause that uses the definition and a payment clause that refers to acceptance. In the [dependency map](requirements/connections.md#lnk-005), start at the definition. Show acceptance as a direct dependency and payment via acceptance. Inspect payment and close the preview without moving the caret.
2. Open [chat](requirements/assistant.md#ast-005), prepare a question and move the conversation to the other side. The same unsent question, selected passage and revision remain visible. Show the difference between a local structural answer and model-assisted drafting.
3. When another authorised colleague opens the same draft, expose their name and state from the participant control. A second tab for the same account does not add a person.
4. Use [internal notes](requirements/drafting.md#doc-013) for team discussion. Proposed margin markers open the corresponding [thread](requirements/collaboration.md#col-004) alongside the text. Keep personal chat, team discussion and client output separate.
