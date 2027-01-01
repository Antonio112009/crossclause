[Home](../README.md) / [Requirements](requirements/README.md)

# End-to-end acceptance

These scenarios are planned tests. No application results are available. All data is fictional. For each run record application version, snapshot, role, rule set, model where used and observed result.

<a id="a"></a>
## A. From draft to restoration

[DOC-004](requirements/drafting.md#doc-004) · [LNK-002](requirements/connections.md#lnk-002) · [OPS-004](requirements/operations.md#ops-004)

Create North Ltd and South Ltd with a Pilot project each. In North draft a services contract defining Invoice with payment terms and a broken clause 9 reference. Save V1. Add the target, link the definition and move it. Save V2. Verify history, repair and navigation by new number. Have a reviewer approve V2. Export DOCX, PDF and the report, then restore a backup. Compare IDs, text, attachments, decisions and denial of North access from South. Compare both client files under [DOC-006](requirements/drafting.md#doc-006).

<a id="b"></a>
## B. One invoice, two periods

[REV-004](requirements/review.md#rev-004) · [LAW-001](requirements/evidence.md#law-001)

Set clause 4.2 to “The Customer must pay each invoice within 30 calendar days of receipt.” Schedule A allows 14 from receipt for the same payment. First omit precedence, then add a specific advance-payment exception. Compare results. Repeat with unsupported governing law. Textual differences remain visible without legal conclusions.

For [coordinated corrections](requirements/assistant.md#ast-004), give the same final invoice deadlines of 30 and 21 days. A deposit is due seven days after signing. Allow termination for late approval without specifying when approval is due. Ask for a 14-day final invoice period. Verify the two quotes and distinguish the missing approval deadline from the contradiction. Accept both invoice changes in one revision. The deposit and approval wording must stay unchanged. Repeat with a manual edit before acceptance and confirm neither correction is applied.

<a id="c"></a>
## C. Missing heading and false citation

[REV-005](requirements/review.md#rev-005) · [LAW-005](requirements/evidence.md#law-005)

Put IP assignment in a schedule without a topic heading. Remove the schedule from scope. Distinguish a located term from unknown coverage. Substitute a false quotation in model output and later mark the source stale. Neither run may confirm an unsupported conclusion.

<a id="d"></a>
## D. Client objections and language editing

[REV-006](requirements/review.md#rev-006) · [REV-008](requirements/review.md#rev-008)

Only the supplier can terminate without notice. Client A depends on continuity and B requires predictable prices. Compare generic review and two isolated profiles. Check segregation, supplier arguments and compromise. Introduce a change from permission to obligation during style editing. Block batch acceptance.

<a id="e"></a>
## E. Parallel search and revocation

[ORG-004](requirements/workspace.md#org-004) · [API-005](requirements/integrations.md#api-005)

Place a unique phrase only in South. With North permissions inspect UI, API, MCP, graph, exports, suggestions, counts and audit. Start a North search, delay one source and revoke project access before completion. Check subsequent responses and caches for leakage. Repeat without revocation and check timeout labelling.

<a id="f"></a>
## F. Pre-pilot quality assessment

[REV-007](requirements/review.md#rev-007) · [OPS-008](requirements/operations.md#ops-008)

Proposed minimum is 30 synthetic packages, ten each with known conflicts, valid exceptions and incomplete evidence. Keep acceptance examples separate from prompt tuning. Two reviewers independently label expected passages, severity and evidence. A specialist resolves disagreements.

Report true findings, false positives, misses, precision, recall and abstentions per class. Mark zero denominators unavailable. Repeat model checks three times, report variation and compare with a model-free baseline. Inspect network transfers.

Proposed gates on this sample are zero leaks, accepted fabricated citations, missed benchmark critical conflicts or silent substantive changes. Each failure requires a fix and regression test. Agree other thresholds with reviewers before running. Passing a sample cannot guarantee performance on other agreements.

<a id="g"></a>
## G. From proactive prompt to replay

[REV-010](requirements/review.md#rev-010) · [REV-011](requirements/review.md#rev-011) · [REV-012](requirements/review.md#rev-012) · [REV-013](requirements/review.md#rev-013)

Payment depends on written acceptance of delivered work. Leave the review period for later agreement. Wait for a prompt without manually running review. Answer “five business days”, defer the silence question and verify unchanged text. Insert only the deadline and attack as the customer. Confirm the potential delay remains visible.

Add a schedule providing acceptance after expiry absent reasoned objections. Replay the scenario. Identify the clause changing the conclusion and ask how delivery date is evidenced if unclear. Check DOCX and PDF exclude private answers and arguments.

<a id="h"></a>
## H. One question, two possibilities

[REV-014](requirements/review.md#rev-014) · [REV-015](requirements/review.md#rev-015) · [REV-016](requirements/review.md#rev-016)

In the fixture, clause 8 permits cancellation on ten days’ notice and clause 4 prices only completed stages. Ask about cancellation halfway through stage one, then about an advance already paid. Notice stays the same and refund remains open. Save only the second variant. Navigate from clause 8 and verify no separate entry for the first.

Add a refund term for unused advances without a method of pricing completed work. The calculation question must remain. Keep assumed payment and conversation out of client exports.

<a id="i"></a>
## I. One owner, two organisations

[ORG-006](requirements/workspace.md#org-006) · [LNK-008](requirements/connections.md#lnk-008) · [AST-003](requirements/assistant.md#ast-003) · [API-008](requirements/integrations.md#api-008)

Enable sharing at both ends. Search across companies, link a template from the first into the personal library and use a permitted example in the second. An invited colleague in the second cannot see the first company’s source documents. Isolate the first during another request. Check combined results, autocomplete, memory, library link, active MCP and background responses. Repeat in reverse. Preserve the independent local client record.

<a id="j"></a>
## J. From interview to correction

[AST-002](requirements/assistant.md#ast-002) · [TPL-005](requirements/templates.md#tpl-005) · [LAW-008](requirements/evidence.md#law-008) · [REV-017](requirements/review.md#rev-017) · [API-009](requirements/integrations.md#api-009)

Start an interview, provide a price, choose three instalments and defer support. Change prompt intensity and revisit the flag with a colleague. Verify recalculation and question persistence. Initiate master agreement comparison via MCP and open the same result in the editor. Compare alternatives for both parties, request a correction and undo it. Verify the log and unchanged snapshot.

Open Deal Consistency on a saved contract. Upload a fictional proposal for £9,500, paste an email asking for two training sessions, select one delivery clause from an earlier agreement and include a confirmed 21-day payment term. Use a synthetic model. Check the proposed fee against £12,000, the possible gap in training, unresolved delivery dates and the 45-day wording in the draft. Check each quotation and link. Filter the report to possible omissions. Keep the email unconfirmed. A historical example must never imply breach.

Withhold the deal evidence permission while allowing conversation and negotiation history. Check that comparison cannot be sent. Grant the field, inspect the exact input and verify that a note, client identity from the round, original file and unselected clauses from the earlier agreement stay out. Edit a passage after preview and confirm a fresh request. Change the source during a call. Verify the withheld result, cost and unchanged draft. Revoke access and confirm that refreshing the comparison hides the saved content.

For [Deal Resolution](requirements/assistant.md#ast-004), confirm that the delivery schedule and payment agreement take priority. Allow drafting. Choose those two conflicts. Exclude the unconfirmed price and training request. Check the proposed date and 21-day payment deadline, reasons, practical effects and both request previews. Accept with recheck. Confirm one attributed revision, one follow-up request against the same four sources and a comparison with the actual new clauses. Reverse the order of findings and omit one match. Check that a missing answer remains open. Repeat with a rejected set, a failed recheck, free acceptance, concurrent retries and a changed negotiation round.

<a id="k"></a>
## K. Dispute and rerun budget

[SIM-001](requirements/scenarios.md#sim-001) · [SIM-006](requirements/scenarios.md#sim-006) · [MDL-003](requirements/models.md#mdl-003)

With a synthetic provider, run the same two independent checks in [Guided and delegated review](requirements/assistant.md#ast-001). Inspect [Auto's choice](requirements/models.md#mdl-002) and decline the second call in Guided mode. Delegate both approved checks, then stop after the first dispatch. Verify the [cost display](requirements/models.md#mdl-004) counts the first charge once and releases the unsent reservation. Revoke the grant between steps on a separate run.

Repeat with a warning threshold and an uncapped run. Trigger one warning and confirm the monthly hard limit still blocks further spending. Lift both ceilings explicitly as owner. Confirm a priced request can proceed, an unpriced one cannot and a new data source still requires approval. Restore the original policy and reconcile all charges.

For the chat exchange, require written acceptance before payment and make public use count as acceptance in a schedule. Choose the supplier as the protected party. Ask how the client could contest payment after launching a campaign without signing off the work. Check what the client argues, what the supplier can rely on, the reply and the evidence still needed. Inspect the concession and the cost of offering it. Apply only the proposed change to the payment trigger. Reopen the discussion and reuse the scenario. Confirm a second charge requires another explicit decision to send.

In Dispute Simulation take the same refusal through two rounds. Check both opening requests for the absence of the other side's submission. Interrupt after one response fails validation. Reopen the case and preview only the missing submission. Both second-round agents receive the same two released openings. The arbiter receives all four statements and no private chat history. Verify separate charges and the pinned text after editing the live agreement. Repeat as each party, writing the human submissions yourself. Confirm no request impersonates the human. With funds for only the first of two requests, verify neither is sent.

In [Scenario checks](requirements/scenarios.md#sim-003), with model access off, search for the expected protection against use before payment. Compare two saved revisions as the supplier. Replace “The Client must not use the work before payment.” with “The Client may use the work before payment.” Check the provisional result, confirm applicability and inspect the new risk, highlighted words and both revision links. Reverse the change and inspect the prior report before rerunning. Enable automatic checks and save another edit. Require one fresh report on the pinned basis and no model usage. Confirm that an archived project, a reader and a former editor cannot load a reference through this control.

With [semantic review](requirements/scenarios.md#sim-003) enabled and a synthetic provider, give silence the effect of approval, link billing to approval and require written sign-off for hosted services elsewhere. Review the supplier's position. Inspect the exact input and charge limit. Change sides and confirm the old preview has gone. Run a fresh review, follow each linked passage and check the residual risk and practical question. Repeat in Russian with an active company rule. Verify that local findings and wording are unchanged. Reject invented quotes. Change the saved revision during a call and check that the answer is withheld and usage accounted for.

Grant drafting and request [related edits](requirements/review.md#rev-013) for the same example. Inspect both changed clauses, the reason and effect of each edit and the details that will be shared. Decline with a reason and verify that the revision stays unchanged. On a fresh review apply both together. Expect one revision and a free local comparison. Repeat on a separate copy with the recheck confirmed. Verify the exact preview against the single outgoing request after saving. Open both versions of the revised clauses and check that the unsigned hosting exception remains visible. Simulate a failed recheck, a concurrent decision and a changed rule. Expect no lost changes, partial set or repeated charge.

In [Company experience](requirements/scenarios.md#sim-004), describe an unpaid rework incident with a fictional client name and fee. Verify that the note stays in the form. As an editor propose a separate charge and written approval. As owner activate these checks for the organisation. Open a new draft in another project and confirm the missing safeguards. Add both conditions to the revision clause and inspect the matching passage. Check the earlier result, pause the rule and verify a save without a run. Resume for relevant contracts only, withdraw and check that past results remain available. Repeat in a second organisation and verify isolation.

With the generator switched on, allow only questions as input and use a synthetic model. In **Generate with AI**, describe a dispute about returning customer data. Confirm that the private catalogue note is absent. Inspect the payload, cost and retention before dispatch. Change the example and check that the old approval expires. Check the proposed evidence requirement against the saved agreement and inspect any warning about its own wording. Amend the text, confirm sharing and activate it. In a second project without AI access, verify the missing signed receipt and add the safeguard. Reopen the old result and confirm that there is still just one charged request.

Extend an invoice payment term from 14 days to 30 days under the same trigger. Check weaker supplier protection and the opposite effect on client payment time. Then shorten the term and change a linked definition of invoice. Require a path to the definition and a request to review the combined effect. Remove an unrelated clause and check the warning about edits outside coverage.

Run two rounds about refusal of acceptance using test models. Save an anonymised scenario. Change a negative in a linked exception. Verify zero manual-mode calls before confirmation. In automatic mode batch several edits without replaying the dispute. Simulate concurrent runs with funds for only one. Reconcile reservation, per-model charges and previous report availability.

<a id="l"></a>
## L. Source change without a model

[LAW-009](requirements/evidence.md#law-009) · [LAW-010](requirements/evidence.md#law-010) · [ORG-010](requirements/workspace.md#org-010)

Change one fictional source section. With models off, check alerts link to affected clauses without guessing consequences. Revoke a project grant and verify restricted results disappear. Use a test model to assess another project. Leave the rule proposal unconfirmed. Preserve the existing version and flag the need for review. A namesake in results cannot automatically enter a client profile.

<a id="m"></a>
## M. Negotiation and revision history

[NEG-001](requirements/negotiation.md#neg-001) · [NEG-002](requirements/negotiation.md#neg-002) · [NEG-003](requirements/negotiation.md#neg-003) · [NEG-004](requirements/negotiation.md#neg-004) · [NEG-005](requirements/negotiation.md#neg-005) · [DOC-016](requirements/drafting.md#doc-016)

Give the assistant a text PDF with a single proposed paragraph. Select the sent payment clause and check that the other clauses are untouched. With a synthetic model, upload a tracked Word return changing payment from 14 to 45 days and omitting the liability cap. Select the sent revision, then inspect the current draft's later change to the cap. Check both sides of each risk. Request a 21-day counter and clarification of the missing cap in an English reply from the Russian interface. The team should see only an explicitly recorded proposal. Confirm that no private assessment, round label or later internal wording enters the reply. Change the position and check that the old reply cannot be copied with the copy button. Check that a withdrawn grant prevents further analysis.

Use the [minimum fee example](requirements/negotiation.md#neg-005) to compare three offers for a print job. Change only the discount schedule. Verify that the [comparison](requirements/review.md#rev-018) flags a breach even in an otherwise favourable offer. Assign the decision to a manager. Check that opening the notification leaves it unresolved. Confirm a [one-order exception](requirements/review.md#rev-009), then start a second order and verify the limit still applies.

Set a 30-day maximum as owner. Record 21 days as agreed with a concession. Reopen the history as a second editor. Check the author, revisions and exact agreement. An open 35-day counter to a 45-day request should flag two separate risks. Change the letter to 28 days. Check that the limit warning clears while the earlier agreement still triggers a warning. Confirm that a follow-up clears both marks and that an unchanged sent clause can be explicitly confirmed. Try an identical retry, concurrent append, withdrawn grant, archived project and purge.

With only conversation history enabled, check that the model cannot receive negotiation details. Grant negotiation history separately. Preview a synthetic strategy assessment. Exclude the prior letter, editor identity and unrelated clauses. Change a company limit and try to use the former confirmation. Start a fresh request, record a competing round during dispatch and ensure that usage is counted while the result is withheld. Keep internal guidance out of the letter and proposal.

After sending V2 edit the price locally. Import a reply to V2 with Word revisions and a competing price edit. Compare with V3, partly agree and explain a rejection. Exclude private notes and verify nothing was sent. Mark the agreed snapshot signed without a file. Apply three amendments on different dates. Verify attribution, lineage and historical integrity in the consolidated view.

<a id="n"></a>
## N. Interface and agent permissions

[UX-002](requirements/interface.md#ux-002) · [LNK-009](requirements/connections.md#lnk-009) · [API-011](requirements/integrations.md#api-011)

On tablet with a dark Russian interface open two English revisions. Find a term, request a translation and compare the original. Propose an edit through one MCP connection and change the draft through another. Revoke the tool and repeat. Check history, no duplicate write and unchanged print colours. Exclude translation and comments from client files.

<a id="o"></a>
## O. Home to a linked clause

[UX-005](requirements/interface.md#ux-005) · [UX-006](requirements/interface.md#ux-006) · [UX-007](requirements/interface.md#ux-007) · [UX-008](requirements/interface.md#ux-008) · [UX-009](requirements/interface.md#ux-009)

Sign in with two workspaces including an isolated one. Verify activity, review counts and scope before opening a document. Try each creation route and cancel once. Navigate by thumbnail and outline. Start a chat message, open a suggestion and follow two links. Resize to tablet, go back and verify the unsent message, selection and scroll position. Confirm review decorations never enter print preview.

<a id="p"></a>
## P. From project folders to a sourced comparison

[ORG-011](requirements/workspace.md#org-011) · [ORG-012](requirements/workspace.md#org-012) · [UX-010](requirements/interface.md#ux-010) · [UX-011](requirements/interface.md#ux-011) · [AST-005](requirements/assistant.md#ast-005) · [AST-006](requirements/assistant.md#ast-006) · [REV-019](requirements/review.md#rev-019)

As an editor, favourite and pin a contract, then drag it into a nested folder. Switch to cards. A colleague sees the pin but not the personal favourite. On desktop and tablet, open Contract Overview, filter obligations by party and follow a payment term. Start a separate chat from the selection and mention a policy and a previous agreement. Check revision citations, return navigation and the unchanged original session. Revoke access to the earlier agreement and repeat from history. Verify that cached excerpts, autocomplete and derived answers do not reveal it.

**M1 walkthrough with synthetic agreements.** Use the [printing example](workspace.md#one-question) and a test provider that records requests and charges. Start alone on a blank draft. Repeat from a project template with a second editor. Leave automation off initially.

1. **Set the scope.** Dictate a deadline, correct it and confirm only the project fact. Check the client record and source template are unchanged. Highlight the delivery date and ask “Can we promise this?” Expect a clarification and no transfer of the selection. Deliberately attach the delivery, approval and artwork passages. Pin the last two. Check the three excerpts, revision links and price before sending. Only the two pins remain for the follow-up. Open another chat and find neither.
2. **Test intent.** Return to the original chat, reattach delivery and ask for five calendar days to print after both inputs arrive. Check the cited mismatch. Delivery on day 10 precedes approval on day 12. If artwork arrives on day 15, production runs to day 20. Decline a dispute, compare options and inspect proposed changes to delivery and approval. The draft stays intact. See [AST-009](requirements/assistant.md#ast-009) and [REV-018](requirements/review.md#rev-018).
3. **Return as a team.** Save two private questions and share just one under [REV-020](requirements/review.md#rev-020). The colleague can see only that question, reply on artwork and change the approval date. Reopen Overview twice. Both events remain new. Mark one clause as seen, then the rest. Check that the old pin flags the changed wording and the earlier proposal applies neither edit.
4. **Decide and recheck.** Inspect the affected checks and their cost. Confirm a current pair of edits twice and find one attributed revision. Open the stale [project summary](requirements/connections.md#lnk-005) without a new charge. Accept a possible delay with a reason and dismiss a separate false alarm. Correct an unrelated spelling mistake, then extend the linked artwork deadline. Only the latter reopens the delay with its earlier reason. Completing review leaves readiness for the author to decide.
5. **Reuse safely.** In [client review](requirements/review.md#rev-006), flag the delivery date and its whole sentence for different reasons. Inspect both at the date. Check the client copy for internal notes, alternatives and overlays. Ask for a reusable template in chat. Check the rendered fields, destination and audience. Cancel once, then save and reopen the new version. Check that private exchanges and remembered facts stayed out. Repeat after removing the editor’s publishing rights between preview and confirmation. Expect no new version. See [AST-008](requirements/assistant.md#ast-008) and [TPL-001](requirements/templates.md#tpl-001).
6. **Check delegation.** As an authorised editor, verify that saves so far triggered no automatic requests. Enable [project checks](requirements/assistant.md#ast-001) with an allowance for one run. Save two changes within a minute and close the browser. Check one charge against the latest revision and one private alert for a simulated high-risk finding. Save again and verify that the exhausted allowance prevents another call.

<a id="q"></a>
## Q. Co-edit, discuss and undo

[COL-001](requirements/collaboration.md#col-001) · [COL-002](requirements/collaboration.md#col-002) · [COL-003](requirements/collaboration.md#col-003) · [COL-004](requirements/collaboration.md#col-004) · [COL-005](requirements/collaboration.md#col-005) · [DOC-017](requirements/drafting.md#doc-017)

Open one draft from an internal link in two editor accounts and one reader account. Confirm presence, independent changes and reader restrictions. Disconnect one editor, move a commented clause while the other edits its text, then reconnect and verify convergence and thread anchoring. Replace the same price concurrently and resolve the conflict. Undo one earlier independent change and check the remaining work, attribution and revision history. Mention a reviewer, assign the thread, react and verify a single internal notification. Revoke access while connected and test the original link, live updates and unread count.

<a id="r"></a>
## R. From a starter to a branded client document

[TPL-007](requirements/templates.md#tpl-007) · [TPL-008](requirements/templates.md#tpl-008) · [UX-012](requirements/interface.md#ux-012)

Inspect the starter catalogue, create a statement of work, configure a cover page, contents, numbering and a watermark, and insert a clause, cross-reference and printable signature block using slash commands. Compare both exports with preview after adding a page. Check the original template remains unchanged and that no signature workflow or external delivery starts.

<a id="s"></a>
## S. Find a term and trace an AI edit

[UX-013](requirements/interface.md#ux-013) · [AST-007](requirements/assistant.md#ast-007)

Search in Russian and English for payment periods longer than 30 days. Include fixtures with 30 days, 45 days, ambiguous units and an inaccessible schedule. Check evidence and incomplete coverage. Accept an AI change, let a colleague edit another clause and reverse the AI action. Verify the colleague’s edit, original cost, model, decision and attribution persist. Repeat with an overlapping edit and check that reversal requires reconciliation.
