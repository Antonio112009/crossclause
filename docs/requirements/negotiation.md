[Home](../../README.md) / [Requirements](README.md)

# Negotiations and incoming changes

Only the team uses this workspace. The user handles external correspondence. [Import](drafting.md#doc-007) and [export](drafting.md#doc-006) keep private and client-facing material separate.

<a id="neg-001"></a>
### NEG-001 · M1 · draft · Record the sent version and receive a response

Editors manually mark the exact snapshot sent, party, date and round label. Accept DOCX with tracked changes and comments, text PDF, pasted text or chat messages. Confirm the comparison base and map partial suggestions to clauses. Keep the original and proposals separate from the working draft.

**Private round in the editor.** An editor with access to the current agreement can open Negotiations and select the actual sent revision, including an older revision. Keep the round, source and draft response in this view only until the editor explicitly records a proposal or [saves the round](#neg-004). Extract DOCX, text-layer PDF or plain text in the browser. Keep the file, filename, document metadata and comments out of model input. Read insertions and moves into their final positions, omit tracked deletions and warn about tracked content, comments, uncertain layout and unsupported elements. Treat extracted text as untrusted. Reject malformed, oversized or unreadable material with a route to paste text. Show all extracted wording for correction before analysis. Explain that the user must check the extraction and identify who proposed the changes. Never silently import a file as a saved contract.

Offer both a full return and an extract. Require an explicit target for an extract. For a full return align the received wording to numbered clauses and headings. Make uncertain matches and unmatched material visible and allow correction. Treat absences as possible omissions requiring review. Surface differences in the current working revision separately. Never infer consent to overwrite intervening edits.

**Acceptance.** If V3 follows sent V2, compare replies with V2 and separately surface conflicts with V3. A pasted paragraph cannot delete other clauses. Flag unsupported edits or ambiguous authorship before acceptance.

<a id="neg-002"></a>
### NEG-002 · M1 · draft · Assess client changes

Compare sent and received wording side by side. Separate insertions, deletions, moves, formatting and semantic changes including numbers, dates, negatives, exceptions and references. Show original purpose, client argument, [impact on both parties](review.md#rev-018), [agreed terms](review.md#rev-017), policy and available legal grounds. Flag unknowns and request clarification.

**Assisted assessment.** Local comparison works without a model. Show the exact before and after passages, with changes to numbers and qualifications visible. Let the editor choose which changes to assess, our side, the model and reasoning depth. For each selected change require a distinct analysis linked to the supplied wording, including the likely purpose, possible counterparty rationale, severity, risk to each side, a concrete question and a possible alternative. Distinguish hypotheses from evidence. Do not assert a legal obligation, invent an authority or infer commercial agreement from a proposed term. The first assessment covers wording and commercial risk. Legal verification and [strategy checks](#neg-005) remain separate.

The optional model action requires current editing rights, the installation switch, a project grant for both review and drafting, and question and document disclosure. Preview the exact sent wording, selected incoming terms, role, destination, retention, model and charge ceiling. Exclude private history, strategy, notes and unselected changes. Use [model budgets](models.md#mdl-003) and a short-lived, single-use confirmation bound to the exact input, editor, sent and current revisions, contract, policy and route. Reject partial or invented mappings and changed approvals. Invalidate stale results and avoid automatic retries or charges on upload, navigation or local editing.

**Acceptance.** Removing a liability cap and extending payment from 14 to 45 days produce separate assessments even without tracked changes. Commercial refusal is never presented as a legal requirement.

<a id="neg-003"></a>
### NEG-003 · M1 · draft · Prepare a counterproposal and reply

Editors accept, decline, request clarification or counter each proposal. Suggest compromises, internal reasoning and a separate plain-language reply. Preview it without private notes, client analysis, strategy or chat history. Merge accepted changes into a fresh draft, recheck and record decisions.

Record each counterparty edit as a [change proposal](drafting.md#doc-018) with counterparty input as its [source](evidence.md#law-012), so it is decided with the team’s own proposals. A counter becomes a superseding proposal. Each decision adds an entry to the clause’s [rationale](drafting.md#doc-019), and the reply never includes that rationale.

**Reply workspace.** Keep the internal assessment separate from the outgoing draft. Let the editor choose positions per change, review the proposed alternative and assemble an editable reply in the chosen language. Include only selected client-facing points with their reasons and proposed terms. Separate commercial preferences from legal claims. Warn about sensitive wording before copying. Use the sent clause number and heading to identify a change, distinguish a possible removal or move, and require an editor-supplied reference for an unmatched addition. If the positions change, warn on reopening a superseded reply and disable its copy action until the editor regenerates the text. Never automatically address, send or publish a reply. A reply position alone cannot change the agreement. Only an explicit action may transfer an exact, non-conflicting passage into shared proposal history for the normal [decision process](drafting.md#doc-018). Disclose what the team will see. Keep unsupported structural edits and ambiguous passages for manual reconciliation.

**Acceptance.** Accept one edit, explain a rejection and offer a third option. Preserve the source version and message. Never overwrite conflicting local edits or send anything automatically. The rejected counterparty edit appears in the clause rationale with its reason and the source message.

<a id="neg-004"></a>
### NEG-004 · M1 · draft · Keep the negotiation history of an agreement

An editor can record each round in an append-only history for the current agreement. Make the audience and contents clear before sharing. Include its label, counterparty and date, sent and working revisions, perspective, returned changes, our positions and counteroffers, and an optional checked reply. Record concessions explicitly as ours, theirs or mutual. Distinguish open discussion from an expressly confirmed term with the agreed wording. A draft response, concession, proposed change or AI recommendation alone never establishes agreement. The next explicit agreement on the same stable clause updates its comparison baseline. A later open discussion leaves it in place. Retain the earlier terms and their round numbers. Treat unmatched additions separately. Allow express confirmation of unchanged sent clauses, including a return without edits. Never carry confirmation or concession marks into a follow-up.

Show a chronological list with author, time, revision references and counts. Open an earlier entry to inspect the wording and decisions, including prior concessions. Allow corrections through a new round. Keep the file, private AI assessment, strategy, internal notes and unselected reply drafts out of the record. Recording a round never edits a contract or sends correspondence. Use [access boundaries](workspace.md#org-004) for every read and write. Limit access to current editors of the project. Preserve records on archive and restoration. Include them in project purging. Validate the expected history, red line version and working revision under lock. Reject a competing append and make exact retries idempotent.

**Acceptance.** Record an offer and a subsequent agreement, reload and inspect both. Retain an earlier agreement after an unconfirmed concession. Reject a stale save without losing the editor's draft and prevent access from another project, organisation or revoked editor. A duplicate submission produces one entry.

<a id="neg-005"></a>
### NEG-005 · M1 · draft · Check the negotiating position against company red lines

Owners maintain versioned limits for the organisation. Explain that the limits are visible to project editors. Support a maximum payment period, protected and prohibited wording, and instructions requiring judgement. Apply current limits and prior confirmed terms to incoming terms and our proposed responses. Show provisional local warnings without model access or charges. Re-evaluate on edits, including the final letter. Flag a potentially weakened commitment with the source round and relevant text. Treat a missing match, a changed reference and a limit that requires judgement as uncertain. Never imply that silence establishes compliance.

**Red lines across clauses.** Apply each hard limit from the [applicable policy](review.md#rev-009) to the transaction as a whole. Define what to measure, for which party and over which period or order. For monetary limits specify currency, tax basis, adjustments and whether equality is allowed. Evaluate the current draft, each offer and each [alternative](review.md#rev-018) separately, including the terms that would remain unchanged. A favourable trade-off elsewhere cannot offset a breach.

Show the rule, result and calculation internally. Link each input to the exact wording and version of the relevant clause, definition, schedule or order, even without explicit cross-references. Count each obligation once. Explain any contractual exceptions and show any authorised policy exception separately from the underlying result. Where coverage, precedence or interpretation is unclear, show the conflicting or missing evidence and ask what would resolve it. Keep the check open. Recheck the whole rule when a contributing term changes or disappears, or a new term could affect it.

A separate, optional strategy assessment compares the selected changes, our intended position or draft reply, applicable prior agreements and concessions and current company limits. Require the separate, default-off [negotiation data permission](operations.md#ops-008) in addition to [assessment permissions](#neg-002). Preview the exact request and charge. Exclude unrelated documents, the raw archive, actor details and internal assessments. Bind approval to the exact content and both history and policy versions. Check again before dispatch and on return. Report specific, grounded warnings, what may be lost and a safer course internally. Keep strategic input and output separate from the outgoing draft, proposals and ordinary AI review. Invalidate advice when the relevant text or assumptions change. Do not automatically transmit any edits. Preserve local warnings after model failure and never automatically retry a paid call.

**Acceptance.** After agreeing 21 days, compare a 45-day request and a 35-day counter with a 30-day company limit. Flag a regression even if a new offer stays under the company maximum. Show the different effects of the client's demand and our counter. An owner change, revocation or new round invalidates an outstanding approval. No private guidance is included automatically in a reply.

For a hypothetical policy requiring our fee per order to exceed £10,000 (GBP, excluding VAT, after discounts), a £12,000 order payable in two £6,000 instalments counts as £12,000. A rule applied per instalment would fail twice. A £2,000 discount in a separate schedule brings the fee to exactly £10,000 and breaches the limit. If the schedule’s applicability is disputed, show both outcomes and leave the result unresolved. Once it applies, editing only the discount to £1,999.99 makes the fee £10,000.01 and meets the limit.
