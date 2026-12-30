[Home](../../README.md) / [Requirements](README.md)

# Checks and review

Analyse a [snapshot](drafting.md#doc-004) with explicitly selected schedules. See [LAW](evidence.md) for legal evidence.

## Example finding

**Payment · possible discrepancy · clarification required.** Clause 4.2 allows 30 calendar days from invoice receipt. Schedule A clause 2 allows 14 from the same event. If both concern one payment the difference is 16 days. Check precedence and schedule scope. Choose one period or state the exception. The evidence comes from the transaction text.

<a id="rev-001"></a>
### REV-001 · M0 · verified · Run checks

Editors choose snapshot, schedules and checks. Show queue, progress, cancellation and retry of failed parts. Record rule, parameter and executor versions. Distinguish completed, inapplicable with reason, missing data, failed and cancelled checks.

Queue a structural check of a named snapshot with selected clause and starter checks. Record the requester, immutable revision, rule version, selected checks and run status. A self-hosted worker claims runs from PostgreSQL, checks project access again before reading the draft and discards results if a cancellation or a newer lease wins. Recover an interrupted run within a bounded number of attempts. Show the run and its covered checks in the authorised workspace. Editors can explicitly retry a failed run of a supported rule and executor version. Retain the failed run and show the next attempt against the same snapshot with the same checks. Repeated retry requests reuse that attempt.

From the working editor, an editor can run the structural check on the last confirmed revision without naming a snapshot. Show its revision, rule version, coverage and exact links to affected clauses. A newer save leaves the displayed results intact and prompts the editor to run again. Label pending edits and preserve the result while the editor inspects a reference. Use the selected interface language for the inline check controls, coverage, finding types and links. Keep saved clause headings, dates, governing-law names, rule versions and destinations as recorded.

On a saved structural run, show the recorded rules, parameter and executor versions and the outcome for each check group. The parameter version identifies how the selected check flags and fixed schedule links are stored. Version 1 covers the existing format, including older runs with no schedule selection. Preserve the parameter version in historical runs and retries. The application cannot edit it. Distinguish checks that were not selected, checks waiting or in progress, failed or cancelled runs, and completed checks. When the starter check was selected, distinguish a draft with no bundled starter from a recorded starter version that cannot be loaded. Earlier runs with an unavailable starter result retain that outcome without inferring the cause. Successful clause checks remain visible when starter coverage is missing.

In the saved structural check form, let editors select up to ten schedules directly linked to the exact agreement snapshot. Show each available schedule's named snapshot and saved revision. A schedule-only run is allowed. Check each selected schedule against the recorded structural rules in its own saved revision. Freeze the selected associations when submitting the run, and reject a selection whose link was already removed. Later changes to the register or to a working draft leave the stored inputs unchanged. Show separate outcome, coverage and exact revision links for each schedule. Count every finding and keep up to twenty-five finding links per schedule in the run. A schedule that is unavailable or fails leaves other successful results visible. Recheck the requester's project access while reading inputs and before publishing the run. A retry preserves the recorded scope, including schedules removed from the current register. Keep results from these runs separate from the agreement's review and approval findings.

While a saved check report is visible and contains queued or running work, refresh the displayed stages automatically. Check only the listed runs of the selected snapshot, with current session and project access. Load the report again when a stage changes and preserve its filters, scroll position and check selections for the same run list. Pause in hidden tabs and stop after the displayed runs finish. Keep manual refresh available. Show a temporary connection failure separately from the worker's recorded result.

New runs use the current rule and executor versions for the agreement and every selected schedule. The current worker can complete and retry version 2 agreement and schedule runs with their original checks, links and executor. Older workers can still claim the jobs for their executor.

When a completed run contains failed schedule checks, an editor can retry those checks from the report. Use the same agreement snapshot, rules and executor and the original associations for exactly the failed schedules, including associations removed since submission. Keep completed checks, unavailable schedules and agreement findings in the original run. Show the retry separately with a link to that run. Repeated retry requests reuse one attempt. Recheck edit access and reject a retry with a different schedule selection.

**Acceptance.** Edits during analysis leave inputs fixed. An open report shows the move from waiting to running and the saved outcome without a manual refresh. Report the same parameter version for the source and retry. A cancelled run or a requester whose project access was revoked cannot publish a result. Show partial failure alongside successes. Retries do not duplicate findings. Retry a failed schedule alongside a completed one. The new attempt runs only the failed schedule against its original saved revision.

**Evidence.** [Saved run scope, schedule revisions, independent outcomes, cancellation and retry](../../tests/requirements/REV-001/queue.test.mjs), [checks of the last confirmed draft](../../tests/requirements/REV-001/saved-draft-check.test.mjs) and [PostgreSQL lease recovery and scoped access](../../tests/requirements/ORG-004/postgres-access.test.mjs).

<a id="rev-002"></a>
### REV-002 · M0 · verified · Check integrity

Without a model detect broken references, blank fields, repeated numbers and missing sections required by the template. Report coverage by section and schedule.

An editor can open an integrity report for a named snapshot. Show its saved revision, the rule version and the number of clauses covered. List empty bodies separately from unresolved internal references. Count repeated references to the same absent target once per clause. Link each finding to the affected clause in the saved revision. Identify the coverage of the available rules in the report.

From rules version 4, check a numeric clause label typed at the start of a heading against both generated clause numbers and labels typed into other headings in the same revision. Recognise explicit clause prefixes, numbers followed by heading punctuation and dotted subclause labels. Ignore numbers in body text and a label that only repeats its own generated number. Report each repeated label once at the first heading that uses it for a different clause, and link to the other headings in the same saved revision. Run the same check in the editor, saved structural runs and selected schedules. Keep the finding and its links in the internal Markdown report. Retain the findings and decisions recorded under versions 2 and 3.

For a named snapshot, list structural coverage by its top-level sections in saved order. Count each section heading and its nested clauses once. Show the total checked and the number of clause findings for each section, including sections with no findings. Link each heading to the same saved revision. Keep starter omissions and linked schedule coverage in their dedicated lists. Use the same section counts and links in the internal Markdown report. Finding filters and later edits leave the saved section coverage unchanged.

When a snapshot records a bundled starter version, compare its sections with the headings provided by that version. A renamed section retains its original starter heading and still counts as present. List omitted starter sections separately, with the starter and its version as the basis. Mark this coverage unavailable for standalone drafts or unavailable starter versions. Keep the same findings and coverage in the report and Markdown export.

In a named snapshot’s structural report, identify any directly linked schedules outside the scope of the checks. Read the current [schedule register](connections.md#lnk-002) for that exact named snapshot and show each linked schedule’s name and fixed revision. Provide the same scope and links in the internal Markdown report. State separately when there are no linked schedules or the register is unavailable. Changes to schedule links affect the coverage list on reopening. They leave the source revision, its structural findings and recorded decisions unchanged.

For a snapshot created from a project template, show its template version's required drafting inputs in the integrity coverage. Use the brief at the snapshot's exact revision and label each configured field Open, Recorded or Not applicable. Make the statuses available only to people who can edit that contract's brief. Include the same statuses in their internal Markdown report. Exclude the answers themselves and keep the checklist separate from findings on contractual text. Withdrawing the template from new use leaves this historical coverage available. A template with no required fields reports that state explicitly.

For a named snapshot created from a project template with required headings, list each required heading as Present or Missing alongside its original number, title and template version. Check the original clause anchor in the selected saved revision. Renaming or moving the clause keeps it present. A newly created clause with the same heading does not stand in for a removed anchor. Link present entries to that revision and identify a changed heading. Show the same list in the internal Markdown report. A withdrawn or subsequently edited template leaves the original checklist available. Keep the checklist separate from the private drafting brief and available under the report's existing access rules.

Detect an explicit unfilled drafting field written as `[[Price]]` in the body of a saved clause. A label starts with a letter or digit and may contain spaces and ordinary label punctuation. Match across formatting changes within one paragraph, including table cells and lists. Group repeating labels in that clause into one finding and identify the labels and saved clause. Ordinary brackets and empty signing lines remain outside this check. Show the finding in the editor, saved structural runs and the snapshot report, including its Markdown copy. Require the editor to fill or remove the marker before internal approval. In a version 3 schedule result, identify the unfilled labels and the exact schedule revision. Preserve version 2 results and their recorded coverage.

**Acceptance.** Show a missing price and reference to absent clause 9 separately. Flag an omitted schedule as a coverage gap. Count nested clause findings under their saved section and open that section from the report and its Markdown copy. Find a pasted heading number that collides with a generated number and another pasted heading. Open both matching headings in the same revision. Correct the copied labels and verify the outcome changes only for the new revision.

**Evidence.** [Section coverage, repeated numbers, fixed clause links and linked schedule gaps](../../tests/requirements/REV-002/integrity.test.mjs), [unfilled drafting fields, report history and queued rules compatibility](../../tests/requirements/REV-002/drafting-fields.test.mjs) and [required outline sections across saved revisions](../../tests/requirements/REV-002/required-outline.test.mjs).

<a id="rev-003"></a>
### REV-003 · M0 · verified · Triage findings

For each structural finding, show its basis, clause, excerpt where one exists, possible consequence, reasoned severity, certainty, next action and assignee. Filter by type, severity, decision status and responsibility. Reviewers confirm, dismiss, accept the risk or refer the finding for review, always with a reason. Structural checks do not identify the affected party or suggest contract wording. Findings about [obligations](#rev-004) add both.

On a saved structural report, combine filters for type, severity and the latest decision on that revision. The Open filter includes findings with no decision and reopened findings. An earlier decision on unchanged evidence leaves the current finding open. An unresolved reference requires action because the reader cannot reach its destination. An empty body or missing starter section needs review because the intended wording or omission requires an editor’s decision. Show the structural basis, possible consequence and next action for each finding. Keep its saved revision link and include the same details in the complete Markdown report. Filters affect only the visible list and distinguish no matching findings from a clean check.

For each structural finding, explain which saved evidence the rule checked and what the result establishes. Keep the certainty statement limited to the structural observation. Indicate where the intended wording, scope or contractual effect requires reviewer judgement. Include the same explanation in the findings list and the Markdown report.

For an unresolved reference, show the first referring passage for each distinct missing destination in the saved clause. Mark the reference within a bounded excerpt. Keep its saved custom wording where present and identify that the destination is missing. Open that occurrence in the exact saved revision from the findings list and the complete Markdown report. Derive and highlight the matching reference from the saved wording in the workspace, scroll it into view and explain that its destination is missing. Apply the report's access rule to that highlight. A colleague with access only to the revision can still read the clause. Keep repeated references to the same destination in one finding and omit references that resolve in that revision. Client copies contain the saved text without report annotations.

For an unfilled drafting field, show the literal marker from the first occurrence of each distinct field in its saved clause. Link each excerpt in the findings list and the Markdown report to that revision and clause. In the workspace, highlight only the linked marker, including when nested in a list or split by formatting, and identify the reason in text. Derive the range from the authorised saved clause when the link is opened. People who can read the revision but lack report access can still read the clause without the review highlight. Preserve the wording and prior revisions.

From a saved structural report, owners and authorised reviewers can confirm, dismiss, accept the risk, refer or reopen a finding with a reason. Keep the decision history, author and time with that exact revision and rule version, including when a second snapshot names the same revision. Competing decisions preserve the first accepted event and ask the other reviewer to reopen the report. Eligible editors can read the decisions, and archived projects retain their history without accepting new decisions. Include the same history in the internal Markdown report.

An owner or authorised reviewer can assign, reassign or clear responsibility for a finding in an active project. Offer only active owners, editors and reviewers with access to that project, including the acting reviewer. Pin the assignment to the finding, saved revision and rule version so another snapshot of the same revision shows the same assignment when opened under that rule version. Keep each change with the actor, assignee and UTC time. Reject competing changes against a stale assignment and treat an exact retry as the original event. Project colleagues who can read the report can see the assignment and its history, including in an archived project. Preserve the recorded name if the assignee loses access, and let an authorised reviewer choose a replacement. Include the same attribution in the internal Markdown report.

In the saved report, filter findings by current responsibility. Offer all findings, assigned to me, any assignment and unassigned. Combine responsibility with type, severity and decision status. Use the latest recorded assignment for the exact revision and rules version. An explicitly cleared assignment and a finding that was never assigned both count as unassigned. Keep the selection when refreshing the report and apply the existing report permissions, including in archived projects. The complete Markdown report still includes all findings.

For a current clause finding without a decision, show a closed decision from the immediately preceding saved revision only when the rule version, finding, clause and explicit clause dependencies still match. Require the same governing law, review dates and saved drafting brief. Leave earlier decisions out when either revision has linked schedules or scope cannot be checked. Identify the previous revision, author and reason. Keep the current decision open until an authorised reviewer explicitly records a new one. Include the same earlier decision and source in the internal Markdown report.

**Acceptance.** From an unfilled field in the summary, open the exact marker in the saved revision. From a reference excerpt, highlight only the first reference to that missing destination and verify that the Markdown link opens the same occurrence. A later correction in the working draft leaves both forms of evidence intact. The annotation is omitted for a reader who follows the shared revision link. Closure preserves history. Combine the current user’s assignments with open findings. After another reviewer reassigns or clears a finding, refresh and check that it appears under the current responsibility. Refer a finding for review and find it with that status in the filter and the Markdown report. Show an earlier closed decision only after verifying that grounds and dependencies remain unchanged. Changing a clause it refers to, the governing law, the review dates or the drafting brief leaves it out. A snapshot without findings reports a clean check and offers no filters.

**Evidence.** [Assignments, unchanged grounds and attributed decisions](../../tests/requirements/REV-003/finding-decisions.test.mjs), [referrals, changed review settings and a clean check](../../tests/requirements/REV-003/finding-referral.test.mjs) and [finding filters and saved marker evidence in the workspace and Markdown](../../tests/requirements/REV-003/finding-filters.test.mjs).

<a id="rev-004"></a>
### REV-004 · M1 · draft · Compare obligations

Extract party, action, subject, trigger, time limit, unit, currency, conditions and exceptions with supporting text. Compare within the agreement, across schedules and against agreed terms. Check precedence, scope and calendar versus business days. Name the party each finding affects, let reviewers filter [findings](#rev-003) by party and offer a proposed edit as a [change proposal](drafting.md#doc-018).

**Whole agreement review in chat.** On request an editor can compare the clauses of the current saved agreement in one private review. Require in-depth review and whole saved document permission. Use the approved [review route and cost preview](models.md#mdl-002). Send the question and the complete numbered wording with headings, rendered references, their target numbers and recorded relationships, variable values and footnotes. Omit history, private notes, the brief, other documents and external research. Never truncate to fit. Refuse an incomplete input, fewer than two clauses with wording or a stale confirmation before charging. This is a textual comparison, separate from [statutory research](evidence.md#law-005).

Show the checked revision, number of clauses supplied and a concise summary. Distinguish a direct contradiction from a related risk, such as an obligation that depends on an undefined approval period. For each finding identify the affected party, severity, practical consequence and any question that must be answered. Include at least two distinct numbered clauses, exact supporting words and a way to inspect each clause at the checked revision. Keep different triggers, exceptions and payment types distinct. State the limitations of the review even when no conflict is reported. Do not imply that a model has certified the agreement or found every risk.

Keep up to six findings per reply. Where drafting is also permitted allow [coordinated corrections](assistant.md#ast-004). Check all evidence, references and changes on the server against the exact input. Reject an invalid reply as a whole after settling usage. A failed review cannot create a finding or an edit. Keep the original findings and decisions with the author's conversation, isolated from subsequent model history and client exports. Revisiting the review makes no further model call.

**Acceptance.** Show both passages from the example. Separate 14 days for deposits and 30 for balances do not constitute a direct conflict. Filter to one party and find only the findings that affect it. Ask about unclear precedence.

<a id="rev-005"></a>
### REV-005 · M1 · draft · Assess completeness

Mark topics found, partial, missing, inapplicable or unknown. For services start with scope, acceptance, payment, changes, IP rights, data, confidentiality, liability, termination and disputes. Give reasons, applicability and sample wording for recommendations.

**Acceptance.** Find an assignment in a schedule even without an IP heading. An inaccessible schedule yields uncertainty. Historical statistics include sample size and filters.

<a id="rev-006"></a>
### REV-006 · M1 · draft · Review independently

Run isolated parallel reviews of one snapshot from author and generic counterparty perspectives. Optionally select individual clients, one run per profile version. Provide only role-authorised facts. Withhold other findings and private author deliberations until completion.

**Acceptance.** For unilateral termination show effects on both parties, objection, response and compromise. Generic clients lack private goals. Profiles never exchange facts. Disclose use of a single model.

<a id="rev-007"></a>
### REV-007 · M1 · draft · Summarise the agreement

Summarise section readiness, critical questions, disputed interpretations, allocation of obligations, breach scenarios, missing evidence and questions for counsel. Retain reviewer disagreement. Separate gaps, legal risks, commercial concessions and style.

**Acceptance.** A failed reviewer leaves coverage visibly incomplete. Neither consensus nor an empty findings list guarantees legality or predicts court outcomes.

<a id="rev-008"></a>
### REV-008 · M1 · draft · Edit language

On request suggest natural British English for a selection or entire document. Show clause-level diffs. Check definitions, modality, negatives, parties, references, amounts, deadlines and exceptions. Apply only explicitly accepted edits to the matching version.

**Acceptance.** Changing may to must or 30 to 14 blocks routine style acceptance. Review substantive edits separately and rerun checks. Rejection preserves wording. Make no detector-evasion promises.

<a id="rev-009"></a>
### REV-009 · M1 · draft · Compare company policy and deal terms

Owners define preferred terms, acceptable alternatives and deviations requiring approval by transaction and role. Editors independently select template, policy and agreed-term versions. Compare clauses against each basis and flag omissions and deviations. Refer conflicting sources to a [reviewer](#rev-003) without replacing text automatically.

**Acceptance.** A 30-day draft matches a 30-day template and a 45-day policy maximum but conflicts with a 14-day agreement. Updating policy leaves the report unchanged.

<a id="rev-010"></a>
### REV-010 · M0 · verified · Ask proactive drafting questions

Keep the draft’s template prompts matched to its private brief, recorded decisions and clause headings. Update them when a working draft opens, when a clause is added, renamed or removed and when an editor saves the brief or a decision. List the open and deferred questions for the selected revision again before approval. Normally show the highest-priority unresolved question in the Questions tab of the right panel with its rationale and consequence, and a link when one clause matches. List the rest. Silent runs on request, Essential surfaces material issues, Balanced adds suggestions, Thorough shows the whole ordinary set and Deep Review adds related schedules and post-delivery support. Muting or closing the panel never removes questions from the approval review.

Never interrupt typing or take focus when the questions change. A panel closed by the editor stays closed while the draft remains open. Offer a guided interview for one clause or the whole draft. It works through the open questions of the current set, including the Deep Review questions when that level is selected, and allows a return to the list. Questions beyond the template set, drawn from the wording itself, belong to [contextual clarification](#rev-013).

From the Questions tab, explicitly start a guided interview for the entire draft or the selected clause. Keep the selected clause fixed while the editor visits other passages. Show one unresolved question with its consequence and source links, a count of questions left and the upcoming topics. Use the existing eligible questions and decisions to choose the next question after a saved answer, deferral or inapplicability decision. Keep deferred decisions available in the internal history and review queue. Show the end of the selected scope and allow a return to the ordinary question list without changing its guidance level. Interviews are available on request in Silent mode. Opening, closing or progressing through an interview does not edit the draft or move the document caret.

Show the preparation questions from a working draft's starter version in the Questions tab of the right panel. Start with an initial question and prioritise a question for the active clause when one is available. Give its drafting consequence and a direct link to its clause when that clause exists. The other questions remain available in the same section without leaving the document. Keep the order while an answer is unfinished. Use this local guidance without calling a model or changing the contract. When a working draft has no starter reference, start with general questions about the agreed scope, evidence of completion and handling missed deadlines. Use the same guidance levels and internal decision history. Count the unanswered general questions in the authorised open-question list. Keep the starter-specific questions for a recognised starter version.

Match a question’s recognised headings against the current and recorded original clause headings, ignoring differences in case or spacing. Recognise common English and Russian headings for scope, acceptance, delay, change control and termination. Count a clause once when both headings match. Link to the fixed clause identifier and show its current heading only when a single clause matches. If several clauses match, leave the question visible without a link. Use the same match for the editor and each saved revision’s question evidence.

Offer Silent, Essential, Balanced and Thorough settings for local drafting questions. Essential shows open questions designated material in the draft’s question set and gives priority to the active clause among those questions. Indicate when no essential questions remain and keep all recorded decisions accessible. Balanced highlights the first open question and leaves the rest expandable. Thorough displays every open question in that set. Silent suppresses open prompts until the editor requests them. Store the setting for that editor and contract in the current browser session. Keep recorded decisions accessible at every level.

After an answer, deferral or inapplicability decision, keep the next eligible open question for the active clause ahead of questions about other clauses. Follow the starter and conditional question order within that clause.

Offer Deep Review as an explicit guidance level. In addition to ordinary questions, ask who handles post-delivery support and what to do if the agreement and a schedule give different instructions. Show the applicable clause if its heading matches unambiguously. For the schedule question, show the distinct, currently accessible named schedules linked to snapshots of the last confirmed agreement revision. Open their fixed revisions. If the editor has since confirmed a new agreement revision, refresh the evidence before showing links. Leave the schedule question available when no schedules have been saved so authors can decide what to do before adding any. Opening the mode changes no wording and makes no external request.

Keep unrecorded Deep Review prompts out of the other guidance levels, the ordinary workspace question count and snapshot review. Once an editor reopens a recorded Deep Review question, include it in the authorised open-question directory and its counts. A deferred Deep Review question stays in decision history and snapshot review. A new answer or inapplicability decision removes a reopened question from the directory. Retain all recorded decisions when changing levels. A saved snapshot review includes a Deep Review question if it was explicitly deferred or reopened at or before that revision. In the schedule question, use the links of the selected snapshot. Keep the prompts and decisions in the workspace.

When a question matches one clause, offer the explicit resolved references from that clause for inspection. Open the linked passage in the same inspector and return to the question, its unfinished answer and the document selection when closing it. Omit links to removed clauses and links back to the same clause. A link identifies a passage to consider. An editor decides whether it answers the question.

Let the editor record payment timing in the private drafting brief. When the saved brief explicitly makes payment dependent on acceptance, ask how long the client has to inspect and explain that the window affects when payment becomes due. Offer a follow-up about the event and evidence that start the window. Link to a unique matching acceptance clause and its linked passages where available. With full prepayment or another timing, omit the payment-dependency questions from the open list and from new snapshot reviews. Keep their earlier recorded decisions accessible in the editor. An unset timing leaves the dependency unclassified.

For the inspection-period question, show values stored as a text variable named Inspection period in directly linked schedules. Match the field name case-insensitively. In the editor use schedules linked to a named snapshot of the last confirmed agreement revision. In the snapshot report consider links of that specific snapshot. Show each distinct source once, with its saved schedule name, revision, value and a link to the clause containing it. Take the value from the linked revision. If different values are available, ask the editor to confirm which applies. Recheck edit access and the active links when loading the evidence. Leave the question open until an editor records a decision. Keep this guidance in the workspace.

When the saved drafting brief records full prepayment, ask how the parties would account for that payment if the agreement ended before delivery. Ask what completed work would be charged for and how the remaining balance would be handled. Treat this as a material question. Where a single matching exit or termination clause exists, link to it. Keep recorded answers available when the timing changes and show the question in current drafting queues and saved review scope only while full prepayment applies.

When the private drafting brief explicitly identifies our party as the customer or the supplier, ask a material question about changes to the agreed scope or price. Ask the customer who must authorise an increase before work starts. Ask the supplier how changes to price and timetable are approved and recorded before extra work begins. Recognise common role labels in English and Russian without inferring a role from a party name, the clause text or an ambiguous brief. Link the question to the change-control clause when it can be identified unambiguously. Use the role at the working revision for the editor and open-question list, and at the selected revision for snapshot review. A change of role or an unrecognised value removes an inapplicable prompt from the current queue. Preserve earlier decisions in the internal history and keep the guidance out of client copies.

When the private drafting brief records payment timing and either a payment amount or basis or a currency, ask about the other field if it is still open. Ask for the agreed amount or calculation basis when only the currency is recorded. Ask which currency the parties will use when only the amount or basis is recorded. Treat both as material questions. Link to a unique matching fees or payment clause where available. Use the working brief in the editor and organisation queue and the saved brief in snapshot review. A recorded value or an explicit Not applicable marker removes the prompt from the current queue. Keep any earlier answer or deferral in the internal history, and leave the brief and contract wording unchanged until an editor saves a separate edit.

For each open field required by the [project template version](templates.md#tpl-001) used to create a contract, ask one material question about the whole draft. Link directly to that field in the private drafting brief. Keep the question out of interviews for a single clause, even if the clause heading matches the field. Prefer the template question when a payment preparation prompt would ask for the same field. Use the same set of questions in the editor, authorised question directory and review of the selected saved revision. Later publication or withdrawal of the template does not change the original questions.

Saving a decision moves the question out of the open list without filling in the brief or changing contract wording. After an editor records a value or marks a supported field Not applicable, omit the question from the current set and preserve earlier decisions in history. When the open editor follows a saved brief change from another tab, update its questions without reloading the document or sending the private brief over the shared event stream. Apply the same rule when the editor skips intermediate revisions or reconciles a concurrent edit. Preserve the agreed wording and any pending local changes. Leave the questions and answers out of read-only views and client copies.

**Acceptance.** Where payment follows acceptance ask how long the client has to inspect, explaining the effect on payment. If a linked schedule field answers it, show that source. In detailed mode ask what starts the period and how to prove it when unknown. Preserve answers across modes. Remove the dependency question after changing to full prepayment. Ask how to account for prepaid amounts if the agreement ends early and retain the recorded decision after switching payment timing. In Deep Review, inspect the saved schedule before deferring the question about conflicting instructions. Switch to Balanced and find the decision in its history and the selected snapshot’s review. For a customer, ask who authorises a change. For a supplier, ask how to record approval. Change the role and preserve the earlier question in its snapshot and the earlier decision in history. Rename an untemplated clause to a recognised heading and find the link in the editor and the next saved snapshot. Leave the question unlinked when a second clause matches. Record a fee basis and payment timing without a currency and find the currency question in the editor, queue and saved revision. After recording the currency, keep the earlier deferral and its snapshot evidence. If only currency and timing are recorded, ask for the amount or basis. Mark that field Not applicable to remove it from the current queue. Choose Silent, close the panel and submit the revision for review. The approval controls still list its open questions. Rename a clause to a recognised heading while the panel is closed and find it still closed, with the new link inside. Another contract keeps its own guidance level. Interview the whole draft in Deep Review and find the support question among the upcoming topics.

Start from a template requiring language, payment currency and commercial dates. Find one question per open field, including just one about currency. Answer the language question and check that its field is still open. Fill in the brief and mark the dates Not applicable. Verify the earlier revision, question history and reviewer restrictions after replacing and withdrawing the template.

**Evidence.** [Guided interviews, quiet guidance, Deep Review, payment timing and linked schedule evidence in the editor and saved review](../../tests/requirements/REV-010/questions.test.mjs), [local guidance, role changes, payment preparation and private decisions in blank drafts](../../tests/requirements/REV-010/blank-questions.test.mjs) and [required template inputs across the editor, queue and saved review](../../tests/requirements/REV-010/template-questions.test.mjs).

<a id="rev-011"></a>
### REV-011 · M0 · verified · Turn answers into decisions

“I don’t know yet” leaves an open question with options to [assign a task](drafting.md#doc-013) or defer until before signing. Authors answer, link a clause, defer or mark inapplicable with reasons. Record author, version and dependencies within the project. Allow follow-ups. Separate decisions still absent from the draft. Require editor preview and confirmation for insertion. List unresolved and deferred items before approval.

An editor can record an answer, defer a starter or general question, mark it inapplicable with a reason or reopen it for further drafting. Keep these records with the working contract, attributed to the author and the saved revision. Link to the matched clause in that revision when there is one. Show the latest decision beside the original question and preserve earlier decisions when colleagues update it. Keep the saved answers in the internal question pane and leave their use in contract wording to the editor.

In the integrity view for a named snapshot, owners and active project editors can see unresolved, reopened and deferred drafting questions for the selected revision. Use the latest recorded decision at or before that revision. Link questions to a matching clause in the snapshot when one exists. Keep answer and reason text in the internal drafting pane. Before deciding a pending review from version history, an owner can expand the same list beside the approval controls and open the snapshot’s question section for context. Show an empty or unavailable state explicitly. Keep the section, its count and any question details private from reviewer-only accounts. Leave structural findings and approval decisions independent of this list.

When the private drafting brief makes payment dependent on acceptance, ask what the parties want to happen if the client gives no response before the stated inspection period ends. Offer this as the next material suggestion after an editor records the period in that question set. Give examples of choices to discuss and a link to the matching acceptance clause when available. Keep the answer separate from the contract through the same decision mechanism. Changing the payment timing hides this prompt and retains its prior decisions under the [drafting question rules](#rev-010).

When the recorded inspection period changes, return the decision about silence to the open questions and say which input changed. Keep the prior decision visible with its author and source revision. Let an editor confirm or update it. Repeating the same period leaves the decision in place. Apply the same rule to the organisation queue and snapshot integrity view using the decisions available for the selected revision. Omit the question when payment timing makes it inapplicable.

For a current answer with one matched clause, offer an editable wording preview showing that clause and explaining that confirmed text will appear in the client copy. After explicit confirmation, append the reviewed wording as ordinary paragraphs to that clause in one undoable edit. Preserve the recorded internal answer and its attribution. Cancelling leaves the draft unchanged. If the target clause or the answer changes while the preview is open, have the editor reopen it before inserting.

From an open, deferred or reopened drafting question matched to a clause, editors can open an internal flag form in another browser tab. Check the current saved draft when opening the form to confirm the question still applies to that clause. Prefill the question as an editable note with Investigate selected. The flag links to the revision used to prepare the form. Creating it leaves the question's decision and the contract unchanged. Colleagues assign and resolve it through the existing clause discussion. Keep answers and other private drafting context out of the flag unless the editor enters them. When the saved question and clause no longer match, ask the editor to reopen the question before creating its flag.

From a recorded question, open its private decision history in a separate tab and leave the editing session in place. From version history, open the combined history for that contract. Show every recorded answer, deferral, inapplicability and reopening in reverse recording order. Include the authored answer or reason, author, UTC time and a link to the exact saved revision and recorded clause when present. Keep prior decisions visible when a question stops applying. Page through older events within the current question filter. Recheck the organisation’s session policy and current project editor grant whenever opening the history or requesting an older page. Owners and authorised editors can read the history of an archived project. Reviewers, readers and revoked accounts cannot open it. Distinguish an empty history from an unavailable load. Keep the timeline out of client copies.

An answer that calls for different wording can become a [change proposal](drafting.md#doc-018) for the matched clause instead of a direct insertion. When an answer settles the wording of a clause, offer to record it in that clause’s [rationale](drafting.md#doc-019) with the answer as the reason.

In the editor, mark each current answer that is still absent from the draft beside the saved decision, and show the number of such answers without opening the list. Keep unfinished input and an open wording preview when the mark changes. Treat an answer as absent while the wording of its recorded clause is the same as in the revision it was recorded against. Inserting wording, accepting a proposal or any other edit to that clause removes the mark, and undoing the edit restores it. An answer recorded in the clause’s rationale is settled and carries no mark. Leave answers without a single matching clause unmarked. The mark reports whether the clause changed. The editor decides whether the wording reflects the answer.

From a current answer with one matched clause, an editor can propose replacement wording for words selected in that clause of the saved draft. Open the proposal form in a new tab for the exact selection and revision, with the answer as the editable reason. If the answer does not fit, show it in full beside an empty reason field. Explain before saving that colleagues who can read proposals, including reviewers, will see the reason. If nothing in the clause is selected or the draft has unsaved edits, say what to do first. Recheck edit access, the answer and its clause when opening the form and when saving. If the answer was replaced or needs review, ask the editor to reopen it. Saving creates an ordinary proposal and leaves the draft and the decision unchanged. Keep the answer’s identifiers out of the saved proposal.

From a recorded answer with a matched clause, an editor of an active project can open the rationale form for the exact saved clause and revision attached to that answer. Offer the form in decision history and in a new tab from an answer that remains current in the editor. Prefill the editable reason with the answer. If it does not fit, show the full answer alongside an empty reason field so the editor can summarise it. Explain who can read the saved reason before confirmation. Confirming records a rationale entry under the acting editor’s name and retains a reference to the original decision, including through corrections. Only owners and authorised project editors can follow the reference to the private answer. The saved reason follows the existing rationale permissions. Opening or cancelling the form preserves the draft and decision. Recheck the grant, answer, clause and revision when saving. A reference to another revision, clause or contract cannot create an entry.

**Acceptance.** After “five business days”, ask about silence after expiry. Avoid repeating answered questions unless relevant inputs change. Explain why a changed trigger requires reconsideration. Declining insertion preserves answer and original. Deferred items stay listed without repeated pop-ups. Submit a revision with a deferred question and later submit a revision where it is settled. Before deciding either request, the owner sees the questions applicable to that revision. The reviewer can decide the request without seeing the private list. Record an answer and find it marked as absent from the draft. Insert its wording and the mark goes. Undo the insertion and it returns. Select words in the clause, propose a replacement from the answer and find the new proposal with the draft and the answer unchanged. A reviewer reads the proposal and cannot open the form from the answer. Save an edited reason from a recorded answer after a later draft save. The reason appears beside the original clause wording, and a project editor can return to the exact answer. A reviewer sees the confirmed reason through the rationale and cannot open the private answer.

**Evidence.** [Private drafting decisions, pending approval, follow-up flags, attributed history and linked rationale](../../tests/requirements/REV-011/decisions.test.mjs), [reconsideration after a changed inspection period](../../tests/requirements/REV-011/payment-period-change.test.mjs), [confirmation, stale wording and undo](../../tests/requirements/REV-011/answer-wording.test.mjs) and [answers absent from the draft and proposals made from an answer](../../tests/requirements/REV-011/answer-proposal.test.mjs).

<a id="rev-012"></a>
### REV-012 · M1 · draft · Attack My Contract

Editors select a clause or package, protected party and generic or specific opponent under [independent review rules](#rev-006). Choose whose position to test, who challenges it (including our side), the objective, context and rationale. Explain profiles before launch.

Profile | Focus
--- | ---
Difficult client | Extra demands and scope boundaries
Non-paying client | Delay or challenge payment
Aggressive negotiator | Concessions and weak positions
Opposing counsel | Competing readings and evidence
Compliance reviewer | Applicability of verified rules
Neutral reviewer | Reciprocity and balance
Future dispute | Long-term effects

Allow extra profiles independently of plugin format. Model adverse events including acceptance delays, scope disputes, unilateral price changes, termination before payment and inability to prove notice. Include linked definitions, exceptions and schedule precedence even for one clause.

Record event, opponent objective, sequence, strongest cited argument, author response, missing evidence and consequences for both sides. Separate assumptions from facts. Show the decisive question, minimum edit and compromise with cost to the author. Create a [finding](#rev-003). Cite existing protection or disclose insufficient evidence.

**Attack in document chat.** An editor opens Attack My Contract from a saved agreement. Pick a profile, name two distinct contractual roles and choose the whole agreement or the active clause as the focus. Allow swapping the roles. Enter the opponent's objective, context or a hypothetical event in the question. Explain the selected strategy and that even a focused attack sends all clauses so that the model can check alternative protections. Use the [whole agreement permissions, current revision, size limit and cost preview](#rev-004), including the minimum of two populated clauses. Send the profile, role labels and optional displayed focus number as part of the approved input. Do not infer an adversary's intent from a real client or include their private records.

Use a [single simulated exchange](scenarios.md#sim-001) per finding. Present up to three prioritised challenges. Each needs at least one exact, uniquely matched passage from the reviewed revision, including the focus when selected. Keep the profile, roles and arguments in the author's private review. An unsupported scenario may return no findings with a reason. Reject an invalid response as a whole. A previous attack must not enter subsequent model history automatically. Keep unsent scenarios separate from ordinary chat drafts. Reuse scenario refills the roles, profile, question and optional focus in the current revision. If the focused clause is no longer active, require the editor to return to it or clear the focus. Always require a fresh preview and confirmation.

With drafting permission offer the minimum protective changes as one [reviewable set](assistant.md#ast-004) per challenge. Keep fallback positions, the private scenario and debate out of the shared proposal. Reject edits that repeat a full private request or exchange field verbatim as a public field, including complete phrases of three or more words embedded in longer text. Review the displayed proposal before sharing as this check cannot recognise paraphrases. Apply changes only after confirmation. Reuse the saved decision and stale revision checks. Without drafting permission show the analysis and conceptual trade-offs only.

**Acceptance.** Switch side and profile on one clause and verify distinct arguments, goals and perspectives. For written acceptance before payment, model silence and possible payment-date uncertainty. Check alternative acceptance in schedules. Never claim inevitable delay or attribute intent to a real client.

<a id="rev-013"></a>
### REV-013 · M1 · draft · Clarify contextual risks and replay scenarios

Extend [template prompts](#rev-010) to free text, schedules and permitted deal facts. Search all accessible material first. Link clear answers, show conflicting passages and ask what parties intended, or request missing material. Merge prompts about one decision. Extend the guided interview to ordinary performance, exceptions, missed deadlines, evidence and consequences for each party, and adapt the next question to the answers. Respect [processing limits](operations.md#ops-008).

After edits apply [rerun settings](scenarios.md#sim-006) to offer or execute the same scenario on a new snapshot with identical assumptions. Compare resolved, remaining, newly introduced and unverified risks.

**Replay after scenario strengthening.** After accepting a [coordinated scenario set](scenarios.md#sim-003), immediately rerun the local check for the same scenario, side and assumptions on the saved revision. Show the before and after signals as provisional. Keep a free acceptance path. Separately offer acceptance with one automatic, read-only semantic recheck. Obtain explicit approval first with the projected clauses, exact input, destination, model, retention and maximum cost. Use the same role, rule, answers, language, model and depth. Send only after a successful commit and only for the matching attributed revision and approved payload. Use the same disclosure, budget, replay and revocation controls as the first review. Do not send the earlier verdict or initiate another repair. Never charge twice on a retry.

Compare the original and new findings by safeguard with linked evidence, residual risks and follow-up questions. Indicate apparent gains, remaining or new exposure and inconclusive results without claiming a legal resolution. Label both revisions, distinguish later changes and preserve the previous interpretation in the open review. If the recheck cannot run or validation fails, show the saved outcome and mark semantic coverage unconfirmed. Neither undo accepted wording nor automatically retry a paid call.

**Acceptance.** Repair the linked approval and invoicing passages together and show the remaining exception on replay. Reject a modified set or newer base without recording part of it. Rejecting or accepting locally incurs no further charge. Cite a deadline found only in schedule prose without asking again. Adding a deadline without consequences for silence leaves risk open. An interview about late delivery asks what each party must do and what evidence it keeps. Model failure preserves template questions and marks contextual checks skipped.

<a id="rev-014"></a>
### REV-014 · M1 · draft · Ask What If

Editors ask in everyday language from a document, selection or [prompt](#rev-010). One sentence suffices without naming a case, choosing an opponent, completing a form or saving a scenario. Identify revision and schedules. A selection narrows focus without excluding linked terms.

Lead with what happens next, who acts and when under the text. Expand cited passages, exceptions and gaps. Separate hypothetical conditions from confirmed facts. Show alternatives and ask the single most consequential clarification when needed. Never invent deadlines. Apply [citation rules](evidence.md#law-005) to legal conclusions.

**Acceptance.** For mid-project cancellation distinguish notice from payment for completed work. If only notice is covered, flag the gap. If rates are inaccessible, disclose that calculation is unverified. Leave the agreement and library unchanged.

<a id="rev-015"></a>
### REV-015 · M1 · draft · Change one assumption in conversation

Interpret short follow-ups in context. Offer specific variations behind “What about the opposite?” and “What else changes the answer?”. Preserve the original for comparison. Identify changed assumptions, unchanged consequences and decisive clauses. Reset for a new topic or send a variant to an [attack](#rev-012).

**Acceptance.** “What if stage one was already paid?” retains parties and cancellation timing. Never infer refundability without terms. On revision change mark the answer stale and offer [comparison](#rev-013). Hypothetical payments never update the profile or follow into unrelated topics.

<a id="rev-016"></a>
### REV-016 · M1 · draft · Map scenario coverage

Editors optionally save a question and selected assumptions from chat or an attack to the project. Preview data and edit the suggested title. Show subquestions, clauses and reasons with statuses Covered, Partial, Not found, Conflict or Insufficient information. Navigate both ways. Identify affected interests. Coverage alone establishes neither favourable terms nor complete protection.

A saved scenario can be cited as a risk-scenario source by a [proposal](drafting.md#doc-018) or [rationale entry](drafting.md#doc-019) under the [source rules](evidence.md#law-012). When its results become stale, flag the proposals and entries that cite it.

**Acceptance.** Where clause 8 covers cancellation notice and payment covers only completed stages, explain partial coverage of unfinished work. Mark affected results stale after editing clause 8 and offer batch rechecks. Preserve previous results. Enforce [source access](workspace.md#org-004) and avoid overall protection percentages based on selected examples. A proposal citing the scenario shows it as stale after the clause 8 edit.

<a id="rev-017"></a>
### REV-017 · M1 · draft · Check alignment with earlier agreements

On creation or import suggest related client agreements, schedules and earlier arrangements within scope. Confirm selection, versions, applicability, precedence and purpose. Distinguish historical examples from active obligations. Separate internal conflicts, differences between documents, [policy](#rev-009) deviations and [legal grounds](evidence.md#law-005). Show excerpts together, reasons, impact, unknowns and a route to [correction](assistant.md#ast-004).

**Acceptance.** For 30 days in a master agreement and 14 in a work order, identify explicit exceptions or ask about unknown precedence. A 60-day term in an unrelated deal is no breach. Source updates invalidate comparisons.

<a id="rev-018"></a>
### REV-018 · M1 · draft · Assess balance and compare alternatives

Select our side on new or imported documents. Explain beneficiary, burdens and risks by clause and topic. Classify as favouring us, favouring the counterparty, balanced, mixed or uncertain. Warn about excessive asymmetry, negotiation risks and objections even when we benefit. Discuss possible court challenges conditionally with [verifiable authority](evidence.md#law-005). Weigh exceptions and reciprocal concessions. On request compare alternatives favouring either side, balanced wording and a negotiation compromise with consequences and diffs.

**Acceptance.** Switching sides changes perspective. Flag possible objections to favourable unilateral termination without predicting judgment. Neutral clauses cannot mask a material risk. Balance never substitutes for legal review. Selecting an alternative alone leaves the draft unchanged.

<a id="rev-019"></a>
### REV-019 · M1 · draft · Inspect a revision in Contract Overview

Provide a dedicated page accessible from the document and project. Show the selected revision, included schedules, governing law, our role and last analysis time. Use [review results](#rev-007) and local document data to populate the page. Opening the page does not trigger a paid run.

| Area | Measures and destinations |
| --- | --- |
| Structure | Clause and definition counts, [topic completeness](#rev-005), unchecked sections and missing schedules |
| Obligations | Duties by party, financial amounts, currency, due dates or triggers and contingent payments |
| Attention | Contradictions, open questions, material risks and unresolved decisions |
| Perspectives | [Balance of interests](#rev-018) and [scenario coverage](#rev-016) with explanations |
| Review history | Latest run, coverage, status and [permitted cost breakdown](models.md#mdl-004) |

Each indicator opens its filtered supporting list and relevant passages, or the check record for operational measures. Identify missing clauses by the topic or rule that expected them. Keep unavailable, unchecked, stale and zero results distinct. Do not combine different currencies or treat contingent liabilities as payments due.

**Acceptance.** Open an unreviewed revision and see structure counts without a false zero-risk result. After review, select an obligation, jump to its exact clause and return with the same filters. Editing a dependency marks affected results stale. Previously authorised costs or restricted findings must disappear after revocation. A failed check remains visible as a coverage gap.

<a id="rev-020"></a>

### REV-020 · M1 · draft · Track open questions with triggers

Editors and the assistant can record an open question against a clause, contract or project. Record who must answer it: the team, the client, the counterparty or a specialist with a named jurisdiction. Add an optional trigger: reaching a section in a review, opening a related document, a project fact such as a first client in a new jurisdiction, or a date. When the trigger applies, show the question in the Clause panel and in the project's open list. A deferred [drafting question](#rev-011) can carry a trigger instead of a fixed point before signing, and then appears in the open list with the other triggered questions.

A change in one document can create a follow-up for a matching clause in another, for example an obligation that must be mirrored in a subcontractor agreement. Link the follow-up to the originating change and show it when that document is opened. An answer links to a [rationale entry](drafting.md#doc-019) or [proposal](drafting.md#doc-018). List open and deferred questions before [approval](drafting.md#doc-005), alongside [drafting decisions](#rev-011).

**Acceptance.** Changing where testers may work in one set of terms creates a follow-up in the subcontractor agreement and shows it there. A question deferred to section 15 appears when the review reaches that section. A drafting question deferred until a client in a new jurisdiction appears returns when that fact is recorded. Questions for a lawyer export as one list without chat history or internal reasoning.
