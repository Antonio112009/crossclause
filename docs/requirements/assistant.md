[Home](../../README.md) / [Requirements](README.md)

# Drafting assistant

Apply [access boundaries](workspace.md#org-004) and [external processing policy](operations.md#ops-008) to every operation. Internal replies, ideas and [hypotheses](review.md#rev-014) remain separate from contract text until the editor requests a change.

<a id="ast-001"></a>
### AST-001 · M1 · draft · Ask, suggest and draft within any session

Without switching modes, ask questions, request ideas, alternatives, a rewritten selection, a section or a whole contract. Respect permissions and visible scope. Questions leave text unchanged. Suggestions show a diff. Explicit edit instructions produce an undoable working revision. Run full analysis separately. Expose results in the [shared activity log](integrations.md#api-009).

**Agent edits in document chat.** An editor can request a set of proposed replacements under the drafting permission for one saved clause or all saved clauses. Use the [same preview, route and spending controls](models.md#mdl-002) as document chat and explicitly identify the request for edits. Ordinary answers never create edits. Keep the conversation, prompt and undecided suggestions private. Show the source revision, model, clause, original words, replacement, reason and expected effect. Identify unverified model judgement. A clarification or an answer with no recommended changes leaves nothing to decide.

Accept up to eight distinct, non-overlapping edits per reply. Each original must uniquely match a replaceable text passage of up to 500 UTF-16 units inside one paragraph of a supplied clause. Validate the whole response against the exact revision on the server. Reject extra operations. Refuse an invalid set as a whole, keep the charge visible, and offer a fresh request without automatically retrying. Do not execute model output, invent sources, flatten references or touch unselected clauses.

**Individual decisions.** Keep suggestions available after reopening. Preview [in context](interface.md#ux-009) and ask for explicit confirmation of each acceptance or rejection. Explain that a confirmed [proposal and decision](drafting.md#doc-018) enter the team's history with attribution and the reason. Require a rejection reason. Never share the private transcript. Write both records atomically. Only acceptance writes a new revision. Preserve the approved snapshot and allow normal revision recovery. Follow independent edits in the same response, adjusting ranges for earlier accepted replacements. Block application against changed wording, an unsaved draft, a stale review or lost edit access. Recheck actor, conversation, contract, original range and current head on the server. Use stored wording only. Retrying a confirmed decision cannot duplicate the revision or reverse a choice.

**Acceptance.** Ask about a conflict, request alternatives and apply the second in one conversation. Only the last step changes a draft. Clarify ambiguous instructions.

<a id="ast-002"></a>
### AST-002 · M1 · draft · Create a contract by interview

Start with a free-form deal description. Extract attributed facts and clarify parties, scope, price, dates and terms under the [question rules](review.md#rev-010). Propose structure, show unknowns and allow pause and resume. On request generate a draft with [conditional sections](templates.md#tpl-006).

**Acceptance.** For a £25,000 four-month app project with staged payments, ask about milestones without repeating price or duration questions. Preserve progress and visibly flag unanswered fields.

<a id="ast-003"></a>
### AST-003 · M1 · draft · Manage memory

Separate personal preferences, company policies, client characteristics, project context and contract decisions. Show why and where a preference applies and allow correction or removal. Ask before remembering recurring practice. Explain conflicts with policy or deal terms. Never generalise a concession automatically.

For [private test memory](workspace.md#org-005), offer the current authorised statements for reuse and send only the explicitly selected snapshots under [the test approval rules](review.md#rev-016). Recheck versions on preview, dispatch and return. Do not feed profile entries or historical findings into ordinary chat automatically.

**Smart Memory Extraction.** From document chat, let an editor review a private account of events (up to 6,000 characters), including an unsent question. Offer the company and, optionally, one directory client linked to this project. Let the editor select the existing facts to compare. Show the exact request, permitted review model, destination, retention, volume and maximum charge before a separate, single-use approval. Apply the [processing grant](operations.md#ops-008) and [budget](models.md#mdl-003). Send the account and the selected statements with classifications and temporary references only. Keep names from the directory, source notes, identifiers, contract text, other facts and conversation history local. Check the saved revision, permissions, client link and selected versions at preview, dispatch and return. Refuse stale approvals, withhold stale results and never retry a paid call automatically.

Return up to eight suggested statements. Show the exact supporting passage from the account, the party, proposed classification, scope and explanation. Separate new information, possible conflicts, duplicates and clarifications. Compare only with supplied statements for the same party. Reject unsupported quotations, foreign references or malformed responses as a whole. Keep unknowns and hypotheses distinct from assertions. Ask for clarification where the account is ambiguous and flag one-off terms before generalising them. An editor can correct, classify, skip or explicitly save each suggestion. Show the previous statement before any explicit, version-checked replacement. Never change the agreement, tests, saved history or ordinary chat transcript during extraction.

**Recheck suggestions.** Resolve candidate agreements locally with current editing access. Prioritise the editor's own tests linked to the referenced fact. Distinguish direct dependencies from possible matches by wording or client context. Give a reason and an authorised link for up to five agreements per statement. Never accept model-generated links or send the contract list to the provider. Bind private actions to the original editor. On return to chat, recheck access to the suggested agreements and the selected facts before showing them again. Suggestions alone do not mark tests stale or run reviews. After a correction use [test impact](scenarios.md#sim-006).

**Acceptance for extraction.** Describe a new company insurance policy and a tentative client request. Compare with a selected statement that the company is uninsured. Show both accounts, identify the dependent agreement, and allow updating only the insurance fact. The original test and historical results retain their inputs. A revoked grant, altered selection, invented quote or client mismatch cannot create a fact. Dismissing the review leaves memory unchanged.

**Conflicts in the [memory dashboard](workspace.md#org-005).** When the editor keeps a conflicting suggestion as a separate fact, disclose and retain a private link to the compared versions. Retain no unsaved proposal, transcript or model explanation. Only show a link between current versions in the same profile. Also check locally for potential contradictions in closely matching statements, including opposite assertions or differing quantities in otherwise matching wording. Explain the signal, display both statements and offer correction. Treat matches as prompts for human review. Do not equate a difference from a saved test snapshot with a contradiction. Show stale snapshots separately with the exact changes to review. Never run a provider in the background.

**Acceptance for conflicts.** Retain a conflicting account separately, reload and inspect the pair. Replacing or forgetting a statement removes the obsolete link. Identical wording for different clients never forms a pair.

Store a contract decision as an entry in the clause’s [rationale](drafting.md#doc-019) rather than as a separate memory, and link the memory view to it. When the assistant cites a remembered policy, client characteristic or colleague statement as a source, record it with the matching [source type](evidence.md#law-012), such as an internal position or counterparty input, never as law.

**Acceptance.** Under [sharing permissions](workspace.md#org-006) authors may draw on several companies. Shared chats cannot reveal restricted facts. After revocation exclude source and derived memories even from personal prompts. Hypothetical events remain hypothetical. A client’s preference for a monthly payment run cited in a proposal appears as counterparty input.

<a id="ast-004"></a>
### AST-004 · M1 · draft · Resolve contradictions on instruction

Explain each conflict using [alignment checks](review.md#rev-017). When instructed, automatically repair one or more unambiguous conflicts in a separate draft. Explain each substitution, show the diff, affected clauses and recheck results. Ask when a commercial decision or legal applicability is uncertain.

**Coordinated corrections in chat.** In a [whole agreement review](review.md#rev-004), keep all changes needed to resolve one finding together. Require drafting permission for the model to propose edits. Only propose changes in the cited clauses. If commercial intent is unclear, ask for a decision and leave the finding without edits. Apply the same anchoring, explanation, replacement and total edit limits as [individual suggestions](#ast-001). Show all before and after pairs, reasons and expected effects before confirmation. The author may accept the complete set or reject it with a reason. No caller can apply just one part.

Use one server transaction for the shared proposals and decisions. Acceptance creates one attributed revision for all replacements. Rejection creates no revision. A repeated identical decision returns the recorded result. Keep explanations of the risk, private quotes and questions in chat. A newer revision invalidates pending sets unless every intervening revision was an accepted, independent set in this same review and neither set changes a clause cited by the other. Recheck the head, the user's access and all original passages at decision time. On any mismatch, preserve the draft, do not publish partial proposals and offer a fresh review. Retain the original review as historical evidence.

**Deal Resolution.** From a [private comparison](review.md#rev-017), let an editor select up to eight reported conflicts to resolve together. Offer only conflicts with cited wording where the user identified an agreed source that takes precedence over the draft. An unconfirmed offer, a missing obligation, a historical example or unknown precedence needs human review first. Request a separate, costed proposal with drafting and review permission, project editing and discussion access and the same data grants as the comparison. Rebuild the exact evidence, send only the selected targets alongside the comparison input and require the same route, depth and language. Keep commentary and local references private.

Require a clarification instead of partial changes where terms compete or intent is uncertain. Check the entire answer against the selected quotations, original clauses and non-overlapping ranges. Cover every selected conflict with at most eight edits or make no proposal. Show the proposed wording, reasons, consequences and source for each change. Explain which details become visible to colleagues. An authenticated, time-limited proposal binds the editor, policy, contract, input versions and complete set. Recheck those boundaries at decision time. Record each shared proposal and the group decision in one transaction. Acceptance creates one attributed revision, rejection requires a reason and leaves the text intact. Exclude the private assessment, source material and model instructions from the shared record. An identical retry cannot apply the set or charge again.

**Acceptance.** Given an agreed 14-day term, repair inconsistent references to that payment but preserve separate deposit dates. Never invent an agreed term. Stop on base revision changes. Allow undo and preserve approved snapshots. Reject a substituted finding, changed source, revoked grant or invalid last edit without saving any part of the set. Offer [recomparison](review.md#rev-017) on acceptance.

<a id="ast-005"></a>
### AST-005 · M1 · draft · Resume or start scoped chat sessions

Provide a persistent default conversation per document and multiple independent, named sessions. Allow users to start a session from a selected passage with its exact revision and range. Offer project and organisation conversations for broader questions about activity, outstanding work and agreements. Show the active scope, selected material and permitted sources used for each answer. A project or organisation scope describes eligible sources. Proposed default — conversations are private to the initiating user unless explicitly shared with authorised colleagues.

Open document conversations from the editor's right-hand tools. Keep the current message and its selected clause or references while the user inspects a passage. Use a single tool surface on narrower screens. Returning restores the same session, its visible messages and the unsent text. When the contract changes, show the selected saved revision before sending. Private conversations only become available through a configured [processing path](operations.md#ops-008).

**Private model dialogue.** Record each completed model question and answer in the author's chosen document conversation, interleaved with local turns. Display the provider, task, effective model, reasoning depth, saved revision, context choice, time, token counts and estimated GBP charge. Link a supplied clause to that exact revision. Keep earlier replies searchable in the conversation and allow the author to resume a named session after reopening. Preserve independent drafts when switching sessions. A model reply is plain text and never changes the contract. Historical messages remain local when an owner disables the provider. Losing document access removes access to the conversation. An owner viewing costs cannot inspect another person's conversation.

Bind preview, dispatch and storage to the same authorised conversation. Never save a preview, an incomplete or withheld response, or a duplicate exchange. Recheck access on completion. A follow-up starts without earlier messages. With [explicit history permission](operations.md#ops-008), the author may include up to six recent eligible model exchanges from this conversation for one request. Exclude local turns, other sessions, other tasks, other destinations and previously used fields outside today's grant. Preview the exact text and count every included byte. Invalidate confirmation if context changes. Switching sessions, reopening or searching must not contact the provider.

Store the default and named document sessions under the authenticated account and the exact organisation, project and contract. Record completed local turns once per request with the selected saved revision. Recheck the actor's current access before opening a session and before saving a turn. In the local structural assistant, answer supported questions from the displayed saved clause, its outgoing references or the saved integrity checks. Explain the available questions when the text cannot be handled locally. Resolve a numbered clause in the saved revision selected for the turn. Show when the number is absent and link to the original passage when an excerpt has been shortened. Close the private panel and discard its in-memory state when the editor confirms that project access has been removed. Keep user messages, responses and evidence references inside the installation.

In an empty local conversation, offer editable questions in the interface language for the selected saved clause, its outgoing references and the agreement’s structural checks. Offer only the checks when the selection has no saved counterpart. Choosing a question fills and focuses the empty composer. Never replace a draft or submit it automatically. Show the saved clause number and heading beside the revision. Use the number printed in that revision’s outline for both quotes and references, including nested numbers. A number in the question takes precedence over the selection. New citations include the number as it appeared in their saved revision. Recognise numbers introduced by # or №. Use the language of the question for finding labels and retain the agreement’s original headings.

Give an example of a numbered lookup, such as “Show clause 5.3”, before the first local question. Retain local and model drafts separately within the selected conversation. Switching to a model leaves the local draft private. Offer to copy the local question into an empty model request explicitly, without sending it or including earlier messages. Switching back keeps the local text intact. A specialist action in [Tools](interface.md#ux-016) must never send or approve a request by itself.

**Acceptance.** With clauses 1, 1.1 and 2, ask for 2 while editing 1.1 and receive the second top-level clause. Ask in Russian for the links from 1.1, then renumber it. The earlier citation still opens the original passage. An absent number returns no passage. Resume a document conversation after reopening. Start a second session about the same clause without importing the first transcript. Show any applicable [saved preferences](#ast-003) separately. Ask what changed across a project and follow an answer to a permitted revision. An organisation-wide answer excludes restricted projects, including their counts. Recheck access before restoring history or using earlier messages.

<a id="ast-006"></a>
### AST-006 · M1 · draft · Mention sources with @

Typing @ opens a keyboard-accessible picker for permitted clauses, documents, revisions, schedules, clients, templates, policies and legal sources. Distinguish similar names by type, project and version. Resolve each selection to a stable reference and show the exact version used when sending. Preview and remove references before sending. Link the answer to supporting passages. A mention grants no access and never silently broadens the [session scope](#ast-005).

**Acceptance.** Compare clause 4.2 with a previous agreement and a payment policy in one message. After renumbering, the historical answer opens its original clause. On a follow-up, disclose newer versions and offer to refresh. If access lapses before submission, remove restricted details and request a replacement or explicit removal rather than silently answering with incomplete context.

<a id="ast-007"></a>
### AST-007 · M1 · draft · Inspect and reverse AI actions

Provide an AI Actions History view over the [shared activity log](integrations.md#api-009). Filter by document, actor, date, model and outcome. For each action show initiator, timestamp, source application, base and resulting revisions, before-and-after wording, concise rationale, accessible evidence, provider, model version, [cost and usage](models.md#mdl-004) and the identity and time of acceptance or rejection. Distinguish proposals, applied edits, rejected changes, failures and reversals. Show a user-facing explanation without exposing private conversations or internal model reasoning.

**Acceptance.** Trace an MCP suggestion through editor acceptance and a later [selective reversal](drafting.md#doc-017). Keep the original action, decision and inverse linked. A rejected proposal or read-only analysis offers no content rollback. Reversing text never reverses charges. Hide restricted evidence and cost data when permissions change.

<a id="ast-008"></a>

### AST-008 · M1 · draft · Turn discussion into proposals and rationale

When the assistant suggests wording in chat, present it as a [proposal](drafting.md#doc-018) card with the diff, reason, scenario, effect, sources and affected passages rather than as free text. Add an optional translation and plain-language explanation in the conversation language ([UX-002](interface.md#ux-002)). Offer to record the outcome of a discussion as a [rationale entry](drafting.md#doc-019) or an [open question](review.md#rev-020). Show the draft entry for editing and save it only after confirmation. Never record what the user did not confirm.

When asked why a clause reads as it does, answer from its rationale history with dates and sources first, and label any new reasoning as new. Before proposing a change that contradicts a recorded decision, show that decision and its reason.

**Acceptance.** Discuss a clause, accept the offered entry and find it in the clause history with the sources cited in chat. Ask why a term is 30 days and receive the dated decision. Propose a return to 14 days and see the earlier decision first. Decline an offer and nothing is stored.

<a id="ast-009"></a>

### AST-009 · M1 · draft · Review a contract section by section

Start a guided review of a contract or contract set in the order the user chooses. For each clause show its wording, a translation and plain-language meaning in the conversation language ([UX-002](interface.md#ux-002)), an assessment of acceptable, gap or problem, and any [proposals](drafting.md#doc-018). Stay on the current section until the user moves on, and ask before skipping a section reviewed earlier. Keep each answer short and let the user expand the details. Record review progress for each clause so a later session resumes where it stopped and shows what changed since.

**Acceptance.** Start at section 1 after an earlier session and the assistant asks before skipping ahead. Close and resume at section 5 with a list of changes since the last session. Each proposal made during the review appears as its own card.
