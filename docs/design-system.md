[Home](../README.md) / [Screen map](workspace.md) / [Interface requirements](requirements/interface.md)

# Design system

Implementation proposal for Next.js, Tailwind and shadcn/ui. Validate sample values in the first prototype. Follow [shadcn/ui theming](https://ui.shadcn.com/docs/theming) for semantic CSS variables. Keep document styles in the pinned presentation version. The shell can be dark while the print sheet remains white.

## Visual tokens

| Semantic role | Light | Dark | Use |
| --- | --- | --- | --- |
| surface | #E8F2FB | #111A2A | Workspace around the sheet |
| selection | #DBEAFE | #2E4466 | Active tab, current clause and selected controls |
| card, popover | #FFFFFF | #192333 | Panels, menus and dialogs |
| foreground | #17243A | #F1F5FB | Main labels and controls |
| muted-foreground | #52637B | #B1BED2 | Metadata and supporting text |
| primary | #194FAC | #A6C8FF | Main action and current navigation |
| primary-foreground | #FFFFFF | #0C2143 | Text on primary |
| border | #D9E1EC | #35455C | Decorative dividers |
| input | #768399 | #8192AC | Interactive boundaries |
| ring | #245EC2 | #9FC5FF | Two-pixel focus outline with offset |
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

## Editor shell

Decision of 19 December 2026: keep the restrained blue direction of [UX-010](requirements/interface.md#ux-010) and change the structure rather than the palette. Alternatives should differ in layout, not colour.

| Row | Height | Contents |
| --- | --- | --- |
| Workspace bar | 48 px | Brand, [workspace path](requirements/interface.md#ux-013), [Overview](requirements/review.md#rev-019), Share, Commands and account menu |
| Contract tabs | 40 px | Open contracts. The active tab has a details control. No save state |
| Editing toolbar | 48 px | File and View menus, undo and redo, formatting, Insert, Clause and panel toggle ([UX-014](requirements/interface.md#ux-014)) |
| Work area | Remaining | Outline, sheet and resizable [inspector](requirements/interface.md#ux-007) with Clause, Questions, Checks and [Chat](requirements/interface.md#ux-016) |
| Status bar | 32 px | Save state, revision, colleagues, current clause and open questions |

Row actions in the outline appear on hover and focus: a drag handle and a menu with rename, add, move and delete. At 1024 px the outline starts closed and workspace-bar actions show icons with labels as tooltips.

Status chips without their own role use a neutral surface: #EFF2F7 in light and #2A3A55 in dark. The warning surface is #FFF6E5 in light and #3A2E14 in dark. Check text contrast on both.

**Proposed M1 layout to test.** Keep the agreement visible on entry. Compare the [navigation tree](requirements/interface.md#ux-013) opened from the top path with the same tree pinned on the left. Preserve separate controls for the outline and the inspector. Keep Preview and Download together in the existing toolbar. Give Overview a visible label and a short indication of unseen activity. When the author opens a change, show the author’s initials in the margin and the previous text on demand. Never put a permanent second dashboard beside the chat.

Use separate optional overlays for changes and [balance](requirements/review.md#rev-018). Test blue for our side, violet for the counterparty and grey for neutral, with named parties and strength in text. Keep amber and red for warnings. Show both parties for mixed effects and a question mark for insufficient information. Test the legend in both themes and without colour. Keep the signed rating in the detail view beside the explanation. The label alone must make the effect clear.

## Workspace shell

Decision of 22 December 2026: organisation and project pages share one 240 px side menu that shows a single level at a time ([UX-019](requirements/interface.md#ux-019)). The rejected alternative listed organisation sections and the open project together, which made the menu nearly twice as long.

Decision of 23 December 2026: the organisation overview and the project contract list use the available width up to 1180 px ([UX-020](requirements/interface.md#ux-020)). Other pages keep the 850 px column. The overview leads with waiting work, then projects. Recent activity and organisation settings sit in a side column from 1280 px and below the projects on narrower screens.

Decision of 24 December 2026: quick search uses the same dialogue as the editor’s command palette ([UX-021](requirements/interface.md#ux-021)), so one shortcut and one layout serve every page.

## Link map

Keep the three [map modes](requirements/connections.md#lnk-012) in a single switch above the blue workspace. Project groups agreements. Clause shows draggable cards inside dashed contract boundaries. Arrows point to the cited clause. Impact labels the direction of consequences explicitly. A change to delivery can affect acceptance, which in turn can affect support. Solid curves join direct neighbours and dashed branches show indirect paths. Keep the words establishing each relationship on the card and the selected text beside the canvas. On narrow screens use headings and named routes to convey the same information.

In the [inspector](requirements/interface.md#ux-007), lead with the current clause number and title. Keep the stable ID secondary and the map action nearby. Use distinct group headings for references and affected clauses. Keep the same visual distinction for indirect dependencies as on the map.

Decision of 25 December 2026: the link type filter is a row of buttons above the columns. It hides cards only among the clauses relied on. The clauses to check are reordered and never hidden, so a filter cannot make an edit look safer than it is.

Decision of 25 December 2026: the editor shows the project menu to the left of the outline from 1440 px and over the page on narrower screens ([UX-019](requirements/interface.md#ux-019)). A new tab is a page rather than a dialogue, so closing the last contract has somewhere to lead ([UX-003](requirements/interface.md#ux-003)).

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
