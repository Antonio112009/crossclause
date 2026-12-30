[Home](../../README.md) / [Requirements](README.md)

# Law and sources

[Courts and Tribunals Judiciary](https://www.judiciary.uk/about-the-judiciary/our-justice-system/jud-acc-ind/justice-sys-and-constitution/) describes three legal systems in the UK. The initial product code for England and Wales is EW. Evaluate specific terms as at a stated date.

## Research for the first pack

| Source | Question for the rule author |
| --- | --- |
| [Unfair Contract Terms Act 1977, s.3](https://www.legislation.gov.uk/ukpga/1977/50/section/3) and [s.11](https://www.legislation.gov.uk/ukpga/1977/50/section/11) | Whose written standard terms apply? What restriction and circumstances at formation are relevant? Check scope and exceptions. |
| [ICO guidance on controller and processor contracts](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/contracts-and-liabilities-between-controllers-and-processors-multi/what-needs-to-be-included-in-the-contract/) | Is one party processing on another’s behalf? Compare roles and terms with the applicable version of [Article 28](https://www.legislation.gov.uk/eur/2016/679/article/28). |
| [Legislation service guidance](https://www.legislation.gov.uk/help) | Which amendments are incorporated and which remain outstanding? |

These references require expert assessment of applicability, versions and exceptions before use in a published legal pack.

<a id="law-001"></a>
### LAW-001 · M0 · verified · Set the scope of analysis

Show governing law, region and pack version in editor and report independently of language. Allow future US packs to distinguish states and applicable federal rules, and support other countries. Separate governing law, intended execution date, assessment date and transaction facts. For missing law, conflicting clauses or unavailable packs, show available textual checks and explain skipped legal analysis.

At draft creation let the author explicitly select England and Wales, Scotland, Northern Ireland or another named legal system. The author can leave the selection open. Preserve the chosen governing law in the saved revision and retain it when reopening or restoring that revision. Show the selected law in the editor separately from its document text.

An owner or editor can change or clear governing law from the current contract. Show the previous selection and save against the displayed revision. A different selection creates one attributed revision with the same clause text and references. An identical selection leaves the revision unchanged. Retry an accepted request without creating another revision. If another editor saved first, ask the user to reopen the settings and review the current revision. Applied law on saved revisions, exports and checks still follows the selected snapshot. Readers and archived projects cannot change this setting.

For the local integrity check, show the snapshot's governing law, the structural review performed and the availability of a legal pack in the workspace and report. Prompt for the intended execution date and assessment date before a legal review. Ask for the governing law when it was left open. Editors can record or clear the two dates independently in contract settings. Saving a different selection creates an attributed revision with unchanged clause content. Reopened and restored revisions keep their dates. A copy starts with its dates open for the new agreement. The local report lists recorded dates and asks for each missing value.

After an editor checks the saved draft, offer the governing law, execution date, assessment date and legal pack availability alongside that result. Use the same scope and missing-input messages in the editor and named snapshot report. Keep a result tied to the revision that was checked until the editor requests a new check.

**Acceptance.** Selecting Scotland cannot run EW. Ask for missing dates rather than assuming today.

**Evidence.** [Current permissions and versioned governing law](../../tests/requirements/LAW-001/governing-law.test.mjs), and [explicit jurisdiction options, saved dates and disclosure when legal analysis is unavailable](../../tests/requirements/LAW-001/scope.test.mjs).

<a id="law-002"></a>
### LAW-002 · M1 · draft · Register a source

Owners add a URL, file or excerpt. Record type, publisher, precise section link, territory, effective and retrieval dates, storage and reuse rights, version checksum and reviewer. Distinguish legislation, judgments, guidance, internal policy, deal terms and samples. Include accessible sources in [workspace search](connections.md#lnk-009).

**Personal links from chat.** An editor with document chat can bookmark an HTTPS address on legislation.gov.uk or caselaw.nationalarchives.gov.uk, with a short title and an optional private note. Treat these as unverified references. Show the publisher's domain and distinguish legislation from judgments. Do not fetch the link, retrieve a page preview, or send the address or note to a model. Bookmarks belong to the author and contract across conversations. Allow removal, deduplicate addresses, enforce current project and organisation access on every operation, deny writes in archives and purge with the project. They never enter the agreement, team history or export. Registering a reviewed source remains a separate owner action.

**Acceptance.** Store only metadata where copying is unauthorised. Deduplicate identical versions. Find a source by its publisher in workspace search. Unknown effective periods block automatic legal conclusions.

<a id="law-003"></a>
### LAW-003 · M1 · draft · Validate and publish a rule

A lawyer or other locally appointed reviewer defines ID, version, transaction type, required facts, exceptions, condition, authority, review date and expected examples. Test positive, negative and uncertain outcomes before publication. Record author and reviewer.

**Acceptance.** If use of standard terms is unknown, the s.3 rule asks. A cap alone cannot establish invalidity. Unpublished rules are limited to testing and clearly labelled [preliminary analysis](#law-011).

<a id="law-004"></a>
### LAW-004 · M1 · draft · Refresh the collection

Manual and scheduled updates from permitted sources produce candidates with diffs. Changes, withdrawal, overdue checks or uncertain currency flag dependent rules and reports in a review queue.

**Acceptance.** Retrieval failures preserve snapshots. Unconfirmed applicability marks analysis incomplete. Old reports retain original evidence and a visible warning.

<a id="law-005"></a>
### LAW-005 · M1 · draft · Provide verifiable citations

Tie every legal claim to a precise passage of the applicable source version and a clause or search area for omissions. Verify references and quoted wording. Open context, dates and limitations.

**Preliminary clause research in chat.** An editor can ask for risks to each party, missing facts and alternative wording for one saved England and Wales clause. Require both review dates and a current assessment date or an earlier one. Keep this exploratory work separate from a published legal pack. The [lookup](#law-007) returns dated statutory sections with the publisher's wording and links, plus a separate shortlist of possible cases. Display only server-sourced citations. Show what the service retrieved, when and for which assessment date. Distinguish a text match from an assessment of legal effect. Require human checks of relevance, extent, commencement, exceptions and outstanding changes.

Require a reference to a retrieved section for the preliminary risk explanation and for each proposed edit. Reject unknown citation IDs and model-supplied links. Show the supporting text alongside the result. Keep search results and evidence in the author's private [conversation](assistant.md#ast-005) with the checked revision, outside subsequent model history. Reopening must not repeat the search. Apply the normal [individual review](interface.md#ux-009) to changes. On a decision, share only the cited public statutory references for that edit alongside its usual proposal details. Never add research to the agreement text or export automatically.

**Acceptance.** Reject invented quotations. A sample alone supports only a labelled practice suggestion. Show conflicting authorities together and refer to an expert.

<a id="law-006"></a>
### LAW-006 · M2 · draft · Add a jurisdiction

Each pack specifies sources, territory, language, rules and control cases. Require separate subject review before publication.

**Acceptance.** Running two packs produces separately labelled results. Never fall back to a rule from another pack.

<a id="law-007"></a>
### LAW-007 · M1 · draft · Configure sources independently

Owners independently enable local collections, official lookups, user-initiated web searches, scheduled updates and model analysis. Configure allowed sources, projects, schedules and alerts. Display origin, date and retrieval method. Draft from verified company details and selected material.

**External search links in chat.** When the installation enables online research, offer separate links for legislation by title and court decisions by keyword in [personal links](#law-002). Only follow a link on an explicit action. Show the exact destination and let the author enter independent search terms. Never prefill from a document or conversation. Open the public results in a separate tab without a referrer or access to the editor. Keep bookmarks available with online search turned off. A search result is not a legal finding.

**Assisted lookup.** A separate installation switch enables server lookups alongside online search and model chat. Require an approved drafting route, question and clause access, current editor permissions and a private conversation. Suggest a supported business topic locally from English or Russian wording. Let the editor change it before an explicit search. Show both publishers and disclose the use of the assessment date. Request only fixed statutory paths by date from legislation.gov.uk and one public topic query from Find Case Law. Never send private wording, names, identifiers, history or free-form search terms to publishers. Restrict destinations, time, response size and XML structure. Refuse redirects. Keep court results to links, citation metadata and dates for human reading. Do not process judgment text or send court results to a model.

Show absent or unavailable case results separately. Fail closed if the required statute text is missing, invalid or outside scope. Allow retry. Bind the retrieved snapshot to a short-lived [model preview](operations.md#ops-008). Include the exact statutory input in the preview and budget. Search alone incurs no model charge. Recheck permissions, revision and settings at confirmation. A changed snapshot or stale confirmation cannot trigger a charge. Show a clear error if a paid answer fails validation. Disabling online access leaves earlier evidence readable without active links.

**Acceptance.** Local mode makes no network requests. Synchronisation without AI queues versions without model calls. Failure never broadens allowed sources.

<a id="law-008"></a>
### LAW-008 · M1 · draft · Collect transaction evidence

Editors attach files or paste text with type, author, date, access and agreement status. Support legislation, judgments, legal commentary, earlier contracts, templates, policies, lawyers’ letters, client correspondence, proposals, technical specifications and minutes. Separate project attachments from [source registration](#law-002). Extract attributed terms from selected passages for [comparison](review.md#rev-017). Include accessible attachments in [workspace search](connections.md#lnk-009).

**Private material for [Deal Consistency](review.md#rev-017).** Allow a one-off comparison without publishing a project attachment. Support pasted material and local extraction from DOCX, searchable PDF or UTF-8 text. Show extraction limits and allow corrections. Require a source reference, distinguish proposals, correspondence, prior contracts and records of agreement and show optional author and date locally. Send only the selected wording and comparison settings after explicit review. Keep files, filenames and attribution out of the model request. No mailbox connection or persistent upload is implied.

**Acceptance.** Compare the initial proposal, later correspondence and agreement on price, scope and deadlines. Show changes and outstanding terms. The latest email is not automatically accepted. Keep private legal letters out of client replies. Find an attachment by a phrase from its text. A colleague without access finds neither the match nor its count.

<a id="law-009"></a>
### LAW-009 · M1 · draft · Notify users of potential legal changes

Without an LLM compare monitored section versions and content. Trace dependencies through rules and previous checks to accessible revisions and clauses. Notifications show change, known effective date, affected documents, coverage gaps and reasoned urgency. Distinguish dependencies from confirmed legal effects. Deduplicate alerts.

**Acceptance.** Show both contracts and clauses to a user authorised for both. Flag missing links and report source outages separately. Make no model calls.

<a id="law-010"></a>
### LAW-010 · M1 · draft · Assess implications and prepare updates

On request let a specialist or model compare old and new provisions, dates, transitional terms and transaction facts. Explain potential rights and risks per party, confidence and need for legal review. Offer monitoring, template review, draft edits or discussion of an [amendment](drafting.md#doc-016). Keep proposed rules separate.

**Acceptance.** Unknown dates or applicability cannot establish a need to sign again. Preserve rules, contracts and earlier reports pending confirmation. After confirmation show differences and a recheck queue.

<a id="law-011"></a>
### LAW-011 · M1 · draft · Collect lawyer and user feedback

Accept feedback on specific rule or finding versions with correction, reasoning and reference. Store locally by default. External publication requires separate preview and confirmation of anonymised text. Distinguish community proposals, local specialist assessments and [validated publication](#law-003). Without a reviewer allow clearly labelled preliminary hypotheses only.

**Acceptance.** Votes or model responses cannot publish rules. Default community messages exclude contracts, organisations, clients and private links. Show authors the outcome and reasons.

<a id="law-012"></a>

### LAW-012 · M1 · draft · Record how each source was checked

Each source cited by a [rationale entry](drafting.md#doc-019), [proposal](drafting.md#doc-018) or assistant answer records its type and the passage relied on. Types are a statutory provision, a judgment with its neutral citation, a bill with its parliamentary stage, regulator guidance, market practice, vendor documentation, an internal position, counterparty or colleague input and a risk scenario. Record who or what checked it, when, against which primary source, and the result: in force, partly in force, prospective, repealed, at a stated bill stage or unverified. Label a statement without a source as judgement. Show a claim the team has referred to a specialist as needing review, with the jurisdiction.

Set a recheck date or event, such as Royal Assent or commencement. When it arrives, list the entries and clauses that rely on the source, alongside [legal change alerts](#law-009). Correcting a source record keeps the earlier record and flags the entries that relied on it.

**Acceptance.** Cite a bill at report stage. After enactment it appears with its dependent clauses. A market-practice note displays as practice, not law. An unverified quotation cannot be shown as verified. Correcting a misstated bill stage flags each entry that relied on it.
