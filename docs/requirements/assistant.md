[Home](../../README.md) / [Requirements](README.md)

# Drafting assistant

Apply [access boundaries](workspace.md#org-004) and [external processing policy](operations.md#ops-008) to every operation. Internal replies, ideas and [hypotheses](review.md#rev-014) remain separate from contract text until the editor requests a change.

<a id="ast-001"></a>
### AST-001 · M1 · draft · Ask, suggest and draft within any session

Without switching modes, ask questions, request ideas, alternatives, a rewritten selection, a section or a whole contract. Respect permissions and visible scope. Questions leave text unchanged. Suggestions show a diff. Explicit edit instructions produce an undoable working revision. Run full analysis separately. Expose results in the [shared activity log](integrations.md#api-009).

**Acceptance.** Ask about a conflict, request alternatives and apply the second in one conversation. Only the last step changes a draft. Clarify ambiguous instructions.

<a id="ast-002"></a>
### AST-002 · M1 · draft · Create a contract by interview

Start with a free-form deal description. Extract attributed facts and clarify parties, scope, price, dates and terms under the [question rules](review.md#rev-010). Propose structure, show unknowns and allow pause and resume. On request generate a draft with [conditional sections](templates.md#tpl-006).

**Acceptance.** For a £25,000 four-month app project with staged payments, ask about milestones without repeating price or duration questions. Preserve progress and visibly flag unanswered fields.

<a id="ast-003"></a>
### AST-003 · M1 · draft · Manage memory

Separate personal preferences, company policies, client characteristics, project context and contract decisions. Show why and where a preference applies and allow correction or removal. Ask before remembering recurring practice. Explain conflicts with policy or deal terms. Never generalise a concession automatically.

**Acceptance.** Under [sharing permissions](workspace.md#org-006) authors may draw on several companies. Shared chats cannot reveal restricted facts. After revocation exclude source and derived memories even from personal prompts. Hypothetical events remain hypothetical.

<a id="ast-004"></a>
### AST-004 · M1 · draft · Resolve contradictions on instruction

Explain each conflict using [alignment checks](review.md#rev-017). When instructed, automatically repair one or more unambiguous conflicts in a separate draft. Explain each substitution, show the diff, affected clauses and recheck results. Ask when a commercial decision or legal applicability is uncertain.

**Acceptance.** Given an agreed 14-day term, repair inconsistent references to that payment but preserve separate deposit dates. Never invent an agreed term. Stop on base revision changes. Allow undo and preserve approved snapshots.

<a id="ast-005"></a>
### AST-005 · M1 · draft · Resume or start scoped chat sessions

Provide a persistent default conversation per document and multiple independent, named sessions. Allow users to start a session from a selected passage with its exact revision and range. Offer project and organisation conversations for broader questions about activity, outstanding work and agreements. Show the active scope, selected material and permitted sources used for each answer. A project or organisation scope describes eligible sources. Proposed default — conversations are private to the initiating user unless explicitly shared with authorised colleagues.

Offer a visible chat entry point and identify the active assistant as local rules or a configured model. Let the author dock the same conversation on either side of the document. Hide and reopen it independently of the opposite panel. Preserve unsent text, the selected source and reading position across moves. Show a revision change and require an explicit refresh before using new wording. Proposed behaviour for a missing provider is to explain the limitation without sending any data.

Open document conversations from the editor's right-hand tools. Keep the current message and its selected clause or references while the user inspects a passage. Use a single tool surface on narrower screens. Returning restores the same session, its visible messages and the unsent text. When the contract changes, show the selected saved revision before sending. Private conversations only become available through a configured [processing path](operations.md#ops-008).

Store the default and named document sessions under the authenticated account and the exact organisation, project and contract. Record completed local turns once per request with the selected saved revision. Recheck the actor's current access before opening a session and before saving a turn. In the local structural assistant, answer supported questions from the displayed saved clause, its outgoing references or the saved integrity checks. Explain the available questions when the text cannot be handled locally. Resolve a numbered clause in the saved revision selected for the turn. Show when the number is absent and link to the original passage when an excerpt has been shortened. Close the private panel and discard its in-memory state when the editor confirms that project access has been removed. Keep user messages, responses and evidence references inside the installation.

**Acceptance.** Resume a document conversation after reopening. Start a second session about the same clause without importing the first transcript. Show any applicable [saved preferences](#ast-003) separately. Ask what changed across a project and follow an answer to a permitted revision. An organisation-wide answer excludes restricted projects, including their counts. Recheck access before restoring history or using earlier messages.

<a id="ast-006"></a>
### AST-006 · M1 · draft · Mention sources with @

Typing @ opens a keyboard-accessible picker for permitted clauses, documents, revisions, schedules, clients, templates, policies and legal sources. Distinguish similar names by type, project and version. Resolve each selection to a stable reference and show the exact version used when sending. Preview and remove references before sending. Link the answer to supporting passages. A mention grants no access and never silently broadens the [session scope](#ast-005).

**Acceptance.** Compare clause 4.2 with a previous agreement and a payment policy in one message. After renumbering, the historical answer opens its original clause. On a follow-up, disclose newer versions and offer to refresh. If access lapses before submission, remove restricted details and request a replacement or explicit removal rather than silently answering with incomplete context.

<a id="ast-007"></a>
### AST-007 · M1 · draft · Inspect and reverse AI actions

Provide an AI Actions History view over the [shared activity log](integrations.md#api-009). Filter by document, actor, date, model and outcome. For each action show initiator, timestamp, source application, base and resulting revisions, before-and-after wording, concise rationale, accessible evidence, provider, model version, [cost and usage](models.md#mdl-004) and the identity and time of acceptance or rejection. Distinguish proposals, applied edits, rejected changes, failures and reversals. Show a user-facing explanation without exposing private conversations or internal model reasoning.

**Acceptance.** Trace an MCP suggestion through editor acceptance and a later [selective reversal](drafting.md#doc-017). Keep the original action, decision and inverse linked. A rejected proposal or read-only analysis offers no content rollback. Reversing text never reverses charges. Hide restricted evidence and cost data when permissions change.
