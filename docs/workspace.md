[Home](../README.md) / [Requirements](requirements/README.md) / [Interface](requirements/interface.md)

# Workspace walkthrough

This proposed screen map connects the requirements. The linked entries own the behaviour and acceptance criteria. Placement and labels are provisional until tested with a prototype.

## Where work happens

| Surface | Primary action | Where it leads |
| --- | --- | --- |
| [Home](requirements/interface.md#ux-005) | Select a company, pending review or open question | An authorised workspace or a filtered queue |
| [Notification Centre](requirements/collaboration.md#col-005) | Inspect a warning, mention or review request | The permitted source item at its relevant revision |
| [Organisation](requirements/workspace.md#org-003) | Find a project, client or recent change | Project documents, client record or revision history |
| [Project](requirements/workspace.md#org-012) | Browse [folders](requirements/workspace.md#org-011), [search](requirements/connections.md#lnk-009) or choose [New contract](requirements/interface.md#ux-008) | Existing document tab or creation chooser |
| [Editor](requirements/drafting.md#doc-012) | Write, read or preview | The same revision with tools appropriate to the task |
| [Contract Overview](requirements/review.md#rev-019) | Choose a measure for the selected revision | A filtered list and the underlying clause or check |
| [Review](requirements/review.md#rev-003) | Select a finding or compare versions | Evidence, decision and a route back to the exact passage |
| [Export](requirements/drafting.md#doc-006) | Confirm snapshot and client preview | DOCX or PDF, with the internal report separate |

Keep project navigation behind a workspace control while editing. Place reusable [templates](requirements/templates.md), [sources](requirements/evidence.md) and [scenarios](requirements/scenarios.md) at organisation level. Put [provider settings](requirements/models.md), [connections](requirements/integrations.md#api-011) and permissions outside the editor. Hide actions the user cannot perform.

## Desktop layout proposal

```text
Company / Project / Agreement                         Search     Overview
[Services agreement] [Schedule A]                          Saved · Revision 3
─────────────────────────────────────────────────────────────────────────────
Outline | Pages       Write   Read   Print Preview                      Chat
                      ────────────────────────────         ──────────────────
1  Definitions        4. Payment                           Open question
2  Services                                                When does the
3  Acceptance         4.1 The Customer shall pay           payment period
4  Payment            each invoice within 30 days          start?
5  Termination        of acceptance under clause 3.
                                                           Inspect clause 3
```

This sketch illustrates placement. Apply the [visual direction](requirements/interface.md#ux-010) consistently across the workspace. Use the actual document style in [Print Preview](requirements/drafting.md#doc-009). Reading and editing space takes priority over extra panels.

<a id="one-question"></a>
## One question in the editor

The editor opens on the agreement. A returning author can expand the activity summary into [Overview](requirements/review.md#rev-019) and start with decisions. An author in the middle of drafting can continue alongside [Chat](requirements/interface.md#ux-016). Both routes lead back to the same wording and conversation. Keep the white sheet and white working panels distinct from the pale blue canvas in the [light theme](requirements/interface.md#ux-010).

**Open layout trials.** Compare the current document and chat layout with a focus view that keeps the sheet, minimal formatting controls and a way to restore the previous layout. Test whether authors need to edit two live drafts side by side beyond [comparing saved copies](requirements/interface.md#ux-003). Check whether they can identify the active company, the draft receiving each edit and the scope of an unsent question. Neither trial commits the product to a new default.

Imagine that the customer asks for delivery within ten days of signature. The supplier must wait until day twelve for print approval. The customer may supply the artwork on day fifteen. Quote the relevant passages and ask, “Can we promise this?” The first useful answer is the clash between those dates, with links to the source wording.

| Follow-up in the same conversation | Task | Result to inspect |
| --- | --- | --- |
| What if delivery runs from approval instead? | [What If](requirements/review.md#rev-014) | The assumption and its effect on payment and performance |
| How could the customer hold us to ten days? | [Attack My Contract](requirements/review.md#rev-012) | The strongest challenge, our defence and the missing evidence |
| Let me defend our position | [Dispute Simulation](requirements/scenarios.md#sim-001) | Arguments over several rounds and a [separate assessment](requirements/scenarios.md#sim-002) |
| Keep five days for production. Which wording works best? | [Smart Clause Optimisation](requirements/review.md#rev-018) | A comparison of delivery triggers, obligations on both sides and connected amendments |
| Does the volume discount take this order below our minimum? | [Check the deal](requirements/negotiation.md#neg-005) | The net fee, the applicable company rule and links to the price and discount schedule |
| Ask our manager to decide whether to accept that discount | [Assign a decision](requirements/review.md#rev-020) | A private question with the proposed recipient and a preview of what they will see |

These are alternative next steps. An author can go directly to an option or leave the question open. Use the [map](requirements/connections.md#lnk-012) when the author asks how a term is connected. The [project summary](requirements/connections.md#lnk-005) provides the wider context. Neither detour is required to compare wording.

## Walk through a payment question

1. From Home choose a pending review. Show the company, agreement and revision before presenting the finding.
2. Select the [underlined period](requirements/interface.md#ux-009). Open its explanation without inserting wording. For missing content, show the question by the relevant heading.
3. Inspect clause 3, then follow a definition. Use [Back](requirements/interface.md#ux-007) twice and check the unfinished message and cursor. On a wide screen try pinning the chat while inspecting evidence. On tablet use a single secondary surface.
4. Ask [What If](requirements/review.md#rev-014) the customer never responds. Compare alternatives. Only an authorised editor can apply a change. A reviewer can record a decision or return the draft.
5. Check the [impact list](requirements/scenarios.md#sim-005) before paying for another run. Open the client preview and verify that neither the private question nor the underline is visible.

## From a selected clause to an evidence-based answer

1. Open a pinned agreement from the project. In [Contract Overview](requirements/review.md#rev-019), follow a financial obligation to the payment clause.
2. Select the deadline and use the [context menu](requirements/interface.md#ux-011) to start a [new conversation](requirements/assistant.md#ast-005).
3. [Mention](requirements/assistant.md#ast-006) an earlier agreement and the current payment policy. Compare the cited wording, then return to the original filtered list.

## Choosing an interaction

Use [slash commands](requirements/interface.md#ux-012) to insert content at the caret, the [selection menu](requirements/interface.md#ux-011) to work on existing words and the [Command Centre](requirements/interface.md#ux-013) to act across documents. Open [AI Actions History](requirements/assistant.md#ast-007) from document history. Keep the [presence list and share link](requirements/collaboration.md#col-001) alongside the revision controls.

## Prototype review

Use [scenario O](acceptance.md#o) to evaluate the first prototype. Observe whether a participant can identify the active company, find a pending document, inspect a reference without losing their place and distinguish a suggestion from an applied edit. Record where they hesitate before fixing panel widths or adding more permanent controls.
