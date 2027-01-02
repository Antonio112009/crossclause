[Home](../../README.md) / [Operational requirements](../requirements/operations.md)

# Single-server hosting

The Compose stack in `compose.yaml` runs the private workspace and saves project drafts to PostgreSQL. Follow the [M0 walkthrough](../acceptance.md#a) for the pilot checks.

## Preparation

1. Prepare Linux with Docker Engine and Compose, persistent encrypted storage and an independent backup destination. Encrypt the disk that holds Docker's volumes, because the application stores the database there unencrypted. Use the [pilot workload](../requirements/operations.md#ops-007) for sizing. Estimate local inference resources separately.
2. Configure DNS and TLS at the reverse proxy. Expose HTTPS to users and restrict administration. Keep the database, worker and storage internal. For private installations use internal DNS and a VPN.
3. Use a reviewed checkout for the identity trial. The Compose files and SQL migrations must come from the same source revision as the web image.

<a id="published-release"></a>
## Use a published release

For [v0.1.0-alpha.1](https://github.com/Antonio112009/crossclause/releases/tag/v0.1.0-alpha.1), check out the matching tag. The published image supports `linux/amd64`.

```sh
git clone --branch v0.1.0-alpha.1 --depth 1 https://github.com/Antonio112009/crossclause.git
cd crossclause
```

Create `.env` as described below, then set the image by digest. Docker can pull this image without a GitHub login.

```dotenv
CROSSCLAUSE_IMAGE=ghcr.io/antonio112009/crossclause@sha256:e412205b204706e7191ca983a9b29a454ddce525d5bcbd8a4dcfc3de484f2d79
```

Use the release page for the source archive and requirement evidence. To check a Docker image's digest and software bill of materials, follow the [release guide](../../RELEASING.md).

## Configure the stack

Create a private copy of `.env.example`.

```sh
install -m 600 .env.example .env
```

Set `CROSSCLAUSE_ORIGIN` to the exact public HTTPS origin and generate a different value for each of the five blank secrets with `openssl rand -hex 32`. Loopback HTTP is supported for a local trial. Keep the environment file outside version control and back it up separately. Check the resulting configuration with `docker compose config --quiet`.

For a source trial, keep the example value `crossclause:local` and build that image.

```sh
docker build --tag crossclause:local .
```

The web port is bound to the host loopback address. Point a host HTTPS reverse proxy at `127.0.0.1:3000` or the configured port, and retain the original request host. PostgreSQL uses an internal Docker network and a named volume.

Limit `POST` requests to `/api/auth/` per client address at the reverse proxy. Crossclause counts [sign-in attempts per account](../requirements/operations.md#ops-002) and does not read client address headers, so it cannot slow down one client that tries many different email addresses.

Forward the working draft's event stream on the same origin. Disable response buffering for contract paths ending in `/events` and set a proxy idle timeout above the stream heartbeat. Enable HTTP/2 between the browser and the proxy so multiple open drafts can keep their event streams active. Check two browser sessions on the deployed HTTPS origin after configuring the proxy. See the [Next.js self-hosting guide](https://nextjs.org/docs/app/guides/self-hosting#streaming-and-suspense).

The Compose web process keeps the list of connected collaborators in memory. Keep a single web instance for a shared presence list. Draft revisions are stored in PostgreSQL.

## First launch

Start the stack after configuring the image and secrets. Compose waits for PostgreSQL, runs the database role setup and migrations, then starts the web process.

```sh
docker compose up -d --wait
docker compose ps --all
```

The Compose stack starts `integrity-worker` after the database migrations. It polls PostgreSQL for saved structural check runs, using only the application database credential on the internal network. A stopped worker leaves pending runs in the database. Restart it with `docker compose restart integrity-worker` and inspect activity using `docker compose logs integrity-worker`. An interrupted run becomes eligible again when its two-minute lease expires, up to three execution attempts.

Run the one-time owner command from Bash and enter the password through standard input. The command displays the new organisation ID and refuses subsequent runs.

```bash
read -r -s -p "First owner password: " owner_password
printf '\n'
printf '%s' "$owner_password" | docker compose run --rm -T --no-deps owner provision-owner owner@example.test "First Owner" "Example Organisation"
unset owner_password
```

Sign in at `/sign-in`. To open the organisation created during provisioning, enrol a time-based authenticator and save the recovery codes offline. To try the app first, choose **Set up later**, open **New organisation** on Home and choose **Create trial organisation**. After enrolling an authenticator, an owner can set the organisation requirement under **Security**. Home only lists organisations the current session may open.

The content-free `/api/ready` endpoint returns HTTP 204 when both database logins can read their required schema objects. Test the HTTPS proxy separately from the local readiness probe.

Open a project as its organisation owner and choose **Manage access**. Copy the invitation link and share it privately with the nominated recipient. The link opens the invitation on the configured Crossclause origin. The recipient can accept while signed in or create an account with the invited address. The project follows its organisation’s two-factor requirement. Remove a colleague's access from the same page. This also cancels their pending invitations to that project.

## Find the cause of a failure

When a page reports that a service is unavailable, read the web service log.

```sh
docker compose logs web | grep internal_failure
```

Each line names the affected area, the error type and code, the code location and any missing database object. For example, code `42P01` means that a table is missing, `42501` that a database role lacks a permission and `ECONNREFUSED` that PostgreSQL cannot be reached. An identical failure is recorded [at most once a minute](../requirements/operations.md#ops-002). The records leave out error messages, account details and contract text. Read `docker compose logs db` for PostgreSQL’s own message. Treat that log as confidential, because PostgreSQL can quote saved values in it.

## Optional Companies House lookup

Create a REST API key for the public Companies House data service and place it in the private `.env` file as `CROSSCLAUSE_COMPANIES_HOUSE_API_KEY`. The Compose override mounts it for the web service. Apply the same override whenever you recreate that service with registry lookup enabled. [Companies House authentication](https://developer.company-information.service.gov.uk/authentication/).

```sh
docker compose -f compose.yaml -f compose.companies-house.yaml up -d --wait
```

Outside Compose, set `CROSSCLAUSE_COMPANIES_HOUSE_API_KEY` in the protected web configuration. Owners can then look up a public registration number from Company profile and choose which preview to apply before saving. Keep the optional key unset for a local-only installation.

## PDF downloads

The optional renderer creates a PDF from the saved client print document. It has no network or application credentials. The web service and renderer share a private Unix socket. Use a Linux host that supports Chromium’s user namespace sandbox. The Compose overlay allows the renderer to create that sandbox with the checked-in Playwright seccomp profile and `SYS_CHROOT` capability. Keep the profile tied to the pinned Playwright version.

Build the renderer from the same checkout as the web image and include the overlay whenever you recreate the stack.

```sh
docker build -f Dockerfile.pdf --tag crossclause-pdf:local .
docker compose -f compose.yaml -f compose.pdf.yaml up -d
```

Set `CROSSCLAUSE_PDF_IMAGE` in your private Compose environment to use a separately built renderer image. Keep the web and renderer volumes scoped to this Compose project. The socket volume contains no export files. The renderer holds one job at a time and the web process waits up to 30 seconds. When the renderer is unavailable or busy, retry from the same preview or use browser printing. The default stack offers browser printing without the overlay. A rollback to a Word-only web image keeps its earlier export operations and history available. PDF audit records remain in the database for the newer image.

<a id="enable-local-document-chat"></a>
## Enable local document chat

Set `CROSSCLAUSE_LOCAL_CHAT=1` in the Compose environment to enable private document chat for editors. This mode handles questions about saved clauses, internal references and the saved structural checks inside the installation. It makes no requests to a model provider. Recreate the web service after changing this setting.

Ask “Check clauses 2 and 5.3” or attach whole clauses and ask “Check these clauses”. Follow the links to the checked wording even if there are no findings. For the full saved revision, clear attachments and choose **Show the integrity checks**. [Scoped checks](../requirements/assistant.md#ast-005) cover structure. Confirm delivery capacity and other practical constraints with the people responsible.

Ask “What changed in this project?” without attachments, or select **Organisation activity** in the chat tools to see recent saves across active projects you can edit. Open a revision in a new tab or refresh to check for newer saves. Returning to chat restores your draft. The activity list stays out of the conversation history.

Ask “Which questions are still open in this project?” or choose **Open drafting questions** in the chat tools. Switch to **Organisation** to include other active projects you can edit. Filter the list by agreement or wording, open a question to record a decision, then refresh the list in the original tab.

Ask “Where else did we agree this?” or choose **Project search** in chat. Enter words such as `five days` or put them in double quotes for adjacent words. Review the scope and press **Search clauses**. Open a heading to read the cited revision, or select two results and compare their full wording. The lookup stays on this installation.

To compare a single match with your draft, choose **Compare with this agreement** below the result. Find your clause by number, heading or words. Select it to see both saved passages in a new tab. Press Escape in the picker to return to the same results.

In local chat, open **+** or type **@**, then choose **Company rules**. Select an active rule to inspect the check recorded for the latest saved revision. Follow a clause link or inspect its wording before attaching it. A rule added or revised since the last save will have no result until the next save.

Choose **Schedules** in the same picker to check which price list or other appendix belongs to the selected agreement revision. Choose an earlier revision first if needed. Open the linked version, or select a schedule clause and compare it with an agreement clause in a new tab. The picker shows plain text. Use the saved source to check formatting and deletions. These steps leave the question and attachments unchanged.

Ask “Show clause 2” directly, or go to a clause and choose **Attach** beside the revision in the composer. Select its label to read the saved text. Moving around the document leaves that choice intact. Use the cross to remove it. Each local conversation keeps its own unsent choice. A successful send clears a one-off attachment. After another save, choose the current clause or keep the earlier wording for one question. See [revised attachments](../requirements/assistant.md#ast-006).

For several related questions, choose **Pin in this chat** beside a saved clause. **Omit once** skips the clause until a question succeeds. Choose **Include now** to undo the omission. **Unpin clause** keeps an included clause for the current message only. Pins belong to the open editor and clear on reload. Local questions and model questions have separate pins. In a model question, omitting the clause also excludes history. Preview the input and cost again for each send. If you change provider, remove the clause and attach it again to use it with the new provider.

If the model composer asks what you mean by “this”, describe the commitment in the question or attach its wording. Highlighting a deadline alone leaves it out of the request. **Include history** can supply context only when the server finds eligible exchanges. Check the included messages and price before sending.

To revisit a source, choose **Search this conversation** and enter its saved heading, **§ 3**, **Quote 2** or **Revision 4**. Press Enter to focus the next matching link or Shift+Enter for the previous one. Press Enter on the link to open its saved wording. Escape returns to the search box and a second Escape closes search. See [conversation search](../requirements/assistant.md#ast-005).

To discuss several whole clauses, choose **+** or type **@** again. Find each clause and choose **Attach whole clause**. For example, attach payment, delivery and acceptance, pin delivery and acceptance, then ask “Compare these clauses”. The next question starts with just the two pins. See [selection limits](../requirements/assistant.md#ast-006) and [processing permissions](../requirements/operations.md#ops-008).

To ask about deleted or changed wording, open **+** and choose a saved revision above the results. For older entries choose **Another revision…**, enter the number and select **Load**. Search by the original wording, open the source to check it and attach the clause or a paragraph. Add any other references from that revision, then choose whether to keep the old wording for this question or update it. To switch revisions, remove all attachments, including omitted pins.

Attaching the only clause sends the entire agreement. To use a model for this, the owner must allow both saved clauses and the whole document. Use the latest saved revision. To share less, remove the clause and quote just the words you need in an ordinary question. You can also ask a local question without sending anything to a provider.

Check the quotes together. If they include all the wording, even across several overlapping fragments, the same permissions apply. Omit or remove a quote to narrow the selection. After a save, choose **Update all quotes** to use the latest wording. The preview shows the individual quotes in your chosen order.

To compare passages locally, start without a whole clause attached. Select words in the saved document and choose **Quote selection** in chat. Repeat for each passage, including separate phrases in one clause. Check the words, pin any you need for follow-ups and ask “Compare these quotes”. The local reply compares the wording. Select a numbered quote to open the highlighted text in its original revision in another tab. See [quotation limits](../requirements/assistant.md#ast-006).

After a save, check the new clause numbers in chat. If the quoted clauses are unchanged, choose **Update all quotes**. For each marked passage, select the right words in the saved document and choose **Use selection** on that quote. Check the replacements before updating the set. Pins and omissions stay in place. To discuss the original wording instead, choose the earlier revision for this question.

For interpretation by a model, enable saved clause access and attach the passages separately in an ordinary model question. Preview the exact request and price before sending. Earlier exchanges and local attachments stay out of the request.

If permission changes, chat can clear attached sources while keeping your question. Check the warning. If the provider received the request, check the recorded cost before trying again. Attach the permitted wording again or choose **Continue without attachments** for a question on its own. Review a fresh preview before sending. Clause edits and legal research still need a source.

Open **On this server** below the message box to see the installation address and the proposed transfer. The first figure measures the trimmed question in UTF-8. The second includes the question and identifiers in the JSON body, excluding HTTP headers and cookies. Both are zero until there is a question to send. The server reads the saved revision from its own database. External providers receive zero bytes.

To keep a question separate, select saved words on the sheet and choose **New conversation with selection**. Check the quote and revision, enter a name and choose **Start conversation**. The new local question includes just that quote. Send it to save the exchange. Unsent quotes only stay in the open editor. Use the conversation list to return to the earlier draft.

The contract's `/chat` endpoint accepts same-origin JSON POST requests. Each action accepts only the fields below.

| Action | Additional fields |
| --- | --- |
| `open` | None |
| `start` | `id`, `name` |
| `citation` | `id` of the original request, `conversation`, zero-based passage `index`, `quoteHead` |
| `send` | `id`, `conversation`, `text`, `revision` and at most one reference form. Use `clause` with optional `quoteHead`, or `clauses` or `quotes` with required `quoteHead`. |

For local references, `revision` identifies the source and `quoteHead` is the latest saved revision known to the editor. The editor supplies both. A stale `quoteHead` prevents submission. Use `clauses` for an ordered array of two to eight distinct clause identifiers. Use `clause` when only one is included. Existing local clients that omit `quoteHead` for a single clause still address the source revision directly. Each entry in `quotes` carries only `clause`, `from` and `to` in the order shown. The positions are relative to the clause in that source revision. Omit `quoteHead` when there is no reference.

Use the paperclip beside an answer source to attach it to another question. The `citation` lookup checks the current saved revision (`quoteHead`) and returns the original clause number, heading and clause count or the exact cited words and range. It returns `400` for malformed input, `404` for stale or inaccessible sources and `503` on a service failure. Reopen the saved agreement after a revision change.

When chat is off the endpoint returns `404`. With chat enabled, an editor receives `400` for query parameters or unexpected fields, including provider and destination overrides. See [processing controls](../requirements/operations.md#ops-008).

### Plan checks from a private conversation

Back up the database and run the normal Compose migration through `0147` before switching web images. Migration `0138` groups completed steps under the existing private conversation policies. Migration `0139` allows up to eight checks in a group. To roll back, stop active plans and restore the previous web image. Leave the wider constraint in place. Older versions may not display specialist results correctly. Restoring a database backup would lose later work.

1. In **Chat**, type a goal such as “Review the agreement and attack my contract”. Choose **Plan review** beside the composer or in **Tools**. **Suggest locally** uses the words in the goal and incurs no model charge. Structure and scenario checks work even with model access off.
2. To use **Ask AI to plan**, enable review for the project and allow the question and document fields. Inspect the separate maximum charge, instructions and request before approving. The planner receives the goal and descriptions of eligible tools. Anything pasted into the goal goes with it. Planning does not send the saved document or run any checks.
3. Choose the party to protect, check the opponent and model settings and adjust the order or selection. Choose **Preview plan and cost**. Review and attack each use the goal and complete saved agreement, independently of prior chat or each other. Expand **Exact request** to inspect the data. A local check costs £0. The estimate for the checks excludes any planning charge.

   - **Company memory** checks one to eight selected private company facts locally. It shows shared terms and outdated test links. Read the clauses to confirm relevance. Other steps receive none of the selected facts.
   - **Legal research** needs both [research switches](#legal-links), the relevant drafting and clause permissions and an England and Wales revision with assessment and intended execution dates. Choose the saved clause and topic. Preview contacts public publishers using the selected topic. Inspect the sources and exact model request before running the step. Dispatch uses that same snapshot.
   - **Dispute simulation** needs `CROSSCLAUSE_DISPUTE_SIMULATION=1` and permission to review the document, question and history. The chosen side opens the dispute. Both agents see the whole saved agreement and the issue. The plan includes an upper bound for five requests. Even in automatic mode, approve the exact inputs and charges for each of two rounds and the separate assessment. Reopen an interrupted case in **Dispute simulation**.
   - **Negotiation** needs `CROSSCLAUSE_NEGOTIATION=1`, review and drafting permissions. Confirm that the saved revision is the one sent, choose a clause and paste the proposed replacement. Use the dedicated assistant for files or earlier revisions. No round is created and no reply is sent.
4. Choose **Run next check** to pause between steps or **Run approved plan** to continue through the quoted list. Approval expires after five minutes. For these foreground options, stop or leave the panel to prevent later calls. A dispatched call can still incur a charge. If the revision, access, pricing or plan changes, review a new preview before continuing. Check **AI permissions → AI usage** as owner before retrying an uncertain call.
5. Reopen the same conversation for the combined answer. Expand each check to inspect evidence and decide on proposed edits separately. The summary uses the saved results on this installation and adds no synthesis charge. The memory receipt omits fact wording. The negotiation receipt omits the replacement, analysis, counterproposal and draft reply. Read these in the current view before leaving. Unfinished steps have no saved result in the plan. Scenario indicators are provisional.

### Revise a review after a finding

1. Start with a consistency review. If two clauses specify different payment periods, the local assistant can suggest challenging the term from the other side. The explanation identifies the completed check and the issue to investigate. For a longer run, tick **Pause for new recommendations** before choosing **Run approved plan**. Otherwise the approved checks continue and suggestions appear in the combined answer. **Dismiss suggestions** leaves the approved work unchanged.
2. Where available, choose **Estimate cost** to see the maximum for a single extra check. This preview makes no model call. Choose **Add to plan** to carry forward pending checks and add the suggestion, or **Revise plan** to choose the remaining checks yourself. Re-enter any private inputs that are no longer in the panel. Research still requires an explicit public lookup. The combined quotation compares the old and new remaining estimates and includes the charges for completed checks in the overall maximum.
3. Optionally choose **Ask AI to reassess**. The project needs review access and permission for the question, document and conversation history. Inspect the exact request and separate price. The model receives the goal, eligible tools, pending steps and a summary of completed checks with counts where available. It receives no earlier answers, clause wording or negotiation material unless you enter that information in the goal. Approving the planning request only returns editable advice.
4. Review the revised quotation and approve the next check or sequence. Each completed check keeps its original result. A review can contain up to eight different checks across its versions. If another tab has already advanced the review, reopen the conversation before doing anything further. Start a separate review to repeat a check or change the protected party.

Migration `0140` reserves each completed step for one successor plan in the same private conversation. This prevents competing reviews from ignoring an unfinished charge. If interrupted, check the conversation, any dispute rounds and AI usage before starting a separate review. Keep the new table on rollback. No extra feature flags are required. An older web image may display separate summaries for linked plans. Stop active reviews before reverting the image and request fresh quotations after an upgrade.

### Resolve conflicts and recheck the agreement

Use **Resolve conflicts** in a new chat or under **Tools**. Typing “Fix conflicting invoice deadlines” also offers this action. The editor needs access to edit and discuss the agreement. Allow review and drafting for the project and enable the question and document fields. The existing model and chat settings apply. No additional service or migration is required.

1. Give the agent a goal and any confirmed terms. Preview the request, model and maximum price. Starting the task sends the instructions and current saved agreement for one private review. If the agent asks a question, choose **Give instructions** and supply the decision. The next request does not automatically include the previous conversation.
2. Compare the quoted evidence, proposed replacements and effects for each finding. **Review edits and recheck cost** shows one set together and checks its links. Inspect the sharing notice before making a decision. You can still decline the set or accept it without a recheck.
3. Choose **Preview recheck and cost**. The server prepares the wording that would be saved and prices a fresh check with the original model settings. Confirm **Apply and recheck** to save that set as one attributed revision and then review the whole saved agreement. If the revision, permissions or price change, obtain a new preview.
4. Compare the linked results in this conversation. A finding that cites a previous clause can be a different problem. If the check fails after the save, the revision remains. Check usage and the latest revision before choosing **Recheck saved revision**. This action previews a separate charge and cannot apply the edits again.

### Agent Task Centre

With document chat enabled, open **Agent Task Centre** from the organisation menu or use the clipboard in chat. The centre shows your saved AI tasks across agreements you can still edit. It opens a selected decision or result in a separate tab. Confirm any change or paid follow-up there. Returning to the centre refreshes progress. A partial result alone does not indicate active work. Look for a queue or running status.

The two spending figures cover your visible agreements before filters. The ledger records estimated charges and unresolved reservations separately. The last forecast for an unfinished plan can expire. Request an up-to-date quote in chat. A call without a linked result may be from a separate tool or a withheld reply. Do not infer success from its price. The owner’s organisation spending report remains separate.

Migration `0141` adds a private receipt lookup and index. The lookup checks the author, current project access and agreement creation time. No prompts are copied into the ledger. To roll back, restore the preceding web image and leave the additive migration in place. Keep existing decisions, conversations and cost records.

### Reuse a review plan with Agent Playbooks

Apply migration `0144` and enable document chat. The library uses the same database and server secret as background work. Saving a playbook and checking phrases require no external model.

1. Open **Review plan** in a saved agreement’s chat. Set the steps in order, the protected party and the opponent profile. Choose **Playbooks → Save current plan as new**. Give it a reusable goal. Remove references to the first deal from the goal if you plan to reuse it elsewhere.
2. Choose the whole organisation or a client linked to the project. Only you can access the playbook. A matching contract type helps find it again. A client filter uses a directory link, so two companies with the same name stay separate.
3. Add up to ten wording rules. For example, require “evidence of insurance” and flag “unlimited liability”. Each check looks within a single clause, ignores case and repeated spaces and treats punctuation literally. A match can occur in a denial or an exception. Read the whole clause. Put questions about meaning or commercial impact in the review goal.
4. Choose when to pause. **On any issue** also stops for an ungraded response requiring judgement. **On high-severity findings** uses explicit severity from the review or negotiation. A local count alone cannot establish high severity.
5. In another agreement choose **Playbooks** in the chat tools, find the playbook and choose **Use in this plan**. Review matches on the latest saved revision. Supply any fresh facts, source clauses, client wording or dispute details. Check the current model, exact requests and price before approving. A playbook with phrase checks or pauses runs interactively. An ordinary plan without these controls can be scheduled separately.

Updating a playbook replaces its current version. It leaves existing copies and chat results intact. Deleting one clears the encrypted content and client association. A version marker prevents delayed requests recreating it. Playbooks belong to the organisation and author, so removing a project does not delete them. Unlinking a client removes access through that project. Back up the server secret securely before changing it. Playbooks encrypted with an unavailable key cannot be listed. To roll back, revert the web image and leave the additive migration in place.

### Draft, select and check playbooks with AI

Use **Chat → Tools → Playbooks** on a saved agreement. Enable a review model and permission to send questions in the project. Comparing or assessing playbooks also requires permission to send the document. Use the review plan’s model and reasoning settings to change the route. The library stays available for local checks with models off.

1. Choose **Describe a playbook**. For example, write “We supply services. Our customers must pay within 14 days of receipt. We do not accept unlimited liability.” Review any unsent text prefilled from the composer. Check the exact request and maximum charge, then choose **Generate draft**. The model receives the description and permitted tools. Inspect the proposed requirements, edit the steps or parties, select an optional directory client and save explicitly.
2. Open the library on a different agreement. Local hints favour matching types and linked clients. Use search to narrow the selection and choose **Find a playbook with AI**. Inspect the list of up to twelve candidates and the agreement before approving the comparison. Follow a quotation to the original clause or inspect a recommended plan. The back arrow returns to the same shortlist without another charge.
3. In the saved playbook choose **Check requirements with AI**. Approve this request separately. Check each finding against its quotations and suggested next step. “No evidence found” means the review did not establish an answer. A playbook without separate requirements uses its review goal. The result also appears in **Company playbooks**. Recheck after changing the agreement or playbook.

Each operation uses the normal project permissions and spending limits. The cost of running the ordered plan is separate. Approving a check does not authorise drafting changes, background work or scheduling. If a response cannot be verified, check usage before starting again.

The encrypted playbook format from migration `0144` can hold up to six requirements. On rollback, previous images can still use older playbooks but cannot list ones carrying the new field. Keep the database and server secret. Reinstall a compatible image to recover access.

### Compare agreements in Company playbooks

With document chat enabled, an owner or editor can open **Company playbooks** in the organisation menu or choose **Dashboard** in the chat library. Each author sees only their own assessments. The list covers editable agreements in active projects. A client playbook is restricted to projects linked to that client.

1. Select a playbook and expand the requirements to check the protected party and scope. Search by agreement or project. The counters refer to the entire scope of the selected playbook. Filters can overlap. **Needs attention** includes conflicting terms, unclear wording and missing evidence. **Weaker protection** identifies a requirement that lost support or increased in severity between two assessed revisions. An old check does not describe the current wording.
2. Select up to ten agreements and choose **Preview requests and cost**. Check the revision, destination, retention, exact input and price for each. The maximum total must fit both the run limit and remaining monthly allowance. Only owners see the exact balance. No model call is made at this stage.
3. Confirm within five minutes and keep the page open. Checks run in sequence with the configured review model. Each call must still pass the normal permissions and budget checks. If one fails, subsequent calls stop. Return to the list for completed results. Check usage before trying again if a response was lost.
4. Choose **Review** to inspect evidence in the cited revision, including the earlier assessment when available. Select unmet requirements to price a coordinated proposal. **Pending edits** reopens a current proposal without generating it again. Decisions apply to one agreement at a time. Review shared explanations before accepting or rejecting.

**Upgrade and recovery.** Back up the database and server secret, stop old web instances and apply migration `0146` before serving requests. It creates private records and extends the existing withdrawal and revision triggers. Only successful checks from this version onwards populate the dashboard. Previous manual checks were temporary. Existing monitor results remain available through chat until replaced or withdrawn.

The database holds encrypted results for the latest two distinct checked revisions of each agreement and playbook per author. A repeat of one revision refreshes that slot. A superseding proposal, decision or new revision clears the pending offer. Expired proposals become unusable after 30 minutes. Their encrypted data can remain until replaced or cleared. Changing the playbook or AI policy, withdrawing access or removing an applicable client link clears affected records. The restore script clears pending offers and disables monitors. For rollback, drain pending work and stop the new instances. Leave the migration in place and allow outstanding proposal tickets to expire before restarting older code that does not enforce the new pending-offer check.

### Automate checks across a project

Enable document chat and allow review of questions and saved document text in the project's AI settings. Open **Company playbooks**, select a playbook and choose **Automation**. The author controls a separate allowance for each project and playbook. Client-specific playbooks are available only in linked projects. Other users' saves can trigger checks, but only the author sees the results and alerts.

1. Choose a project, including an empty one. For a price example select a saved agreement with wording. It can come from another eligible project in this organisation. Review the protected party and requirements.
2. Set 1, 5, 10, 25 or 50 checks across all agreements in that project. Enter the ceiling per check in pence. Zero permits only free inference. **Preview request and cost** shows the exact example, destination, retention and the maximum total. An empty agreement cannot serve as an example. Nothing is sent or reserved at setup.
3. Confirm within five minutes. New agreements and edits saved from then on enter the queue. The worker waits 60 seconds from the last save of each agreement and skips empty drafts. An individual monitor of the same playbook or a separately approved immediate repair recheck takes precedence. To check existing agreements immediately, use the dashboard selection.
4. Each call includes all saved clauses, the protected role and the requirements. A playbook without separate requirements uses its goal. The model checks the wording. Phrase rules run on this installation and stay out of the model request. Other steps of the interactive plan do not run. Check each finding against its quotations. Literal flags appear separately with up to twenty links per rule.
5. Open the **Notification Centre** and filter for high playbook risks. An alert links to the agreement's assessment. Marking it read leaves the assessment unchanged. A new revision removes its previous alert immediately. Use **Refresh** under **Automation** to inspect the queue, last attempt, remaining checks and confirmed spend for this allowance.

The per-check ceiling and ordinary organisation limits apply on every dispatch. Spending is reserved through the same ledger as manual reviews. An unaffordable call, an invalid response or an interrupted attempt stops the rule. Check usage before authorising more work. **Stop checks** clears queued work. A dispatched request can still be billed. Wait for settlement before replacing the rule. A lost worker lease expires after five minutes without an automatic retry.

**Upgrade and recovery.** Back up the database and secret, drain old web instances and apply migration `0147` before starting the new ones. Use the same secret and model configuration on every instance. The web worker processes these rules with document chat enabled. A change of playbook, model credentials, tariff, AI policy or access can stop the rule. Losing access to the project used for the example or its required client association also stops it. Restoring through the supplied script clears the queue and risk notices and disables automation. Obtain fresh approval to restart. Before rolling back, stop the rules and drain in-flight calls. Keep the additive migration. Older images cannot display the new alerts or operate project rules.

### Monitor a playbook after edits

Back up the database and the server secret, then run the normal Compose migration through `0147`. Use the same secret and model configuration on all web instances. The existing background worker runs these checks when document chat is enabled. Each author can enable one private monitor per agreement.

1. In **Chat → Tools → Playbooks**, open the saved playbook and choose **Check after edits**. Set a maximum of 1, 3, 5 or 10 checks and a ceiling in pence per check. Zero allows free calls only. Review the total limit, the protected party and the sample request for the current wording. Previewing and enabling make no model calls.
2. **Allow automatic checks** grants permission for that model to read those requirements and all future saved clauses, including colleagues’ edits, within the limits. A new grant replaces the previous monitor and its stored result. A save starts a 60-second wait. Further saves restart it. The worker prices the latest revision again and checks the project permissions, playbook version, client link, model settings and budget before sending anything.
3. Return to the chat or playbook library to see the status, remaining allowance, last charge and latest result. **View findings** reopens a current result without a call. **Stop checks** prevents further dispatch. A request already sent may still be billed. A changed policy, playbook or loss of access can invalidate the grant. Inspect usage before enabling again after an uncertain outcome. An interrupted worker claim expires after five minutes and stops the monitor without a retry.

Keep the secret available to decrypt private settings and results. Restoring with the supplied script disables active monitors. Review them individually before enabling again. Before rolling back, stop checks and drain in-flight work. Restore the previous web image and leave the additive migration in place. An older image cannot process pending checks.

### Review a coordinated repair

With review and drafting allowed, select the findings to address in a current playbook check. Inspect the exact request and price before **Propose changes**. The model receives all saved clauses, the protected role and the selected requirements. If it needs a business decision, clarify the requirement before requesting another proposal.

Review every affected passage, its replacement, reason and expected effect. Check for private details before recording either decision. A rejection with a reason records the set without changing the agreement. **Apply all changes** saves one attributed revision. Both decisions share the proposed changes and explanations with the project. The playbook and assessment stay private.

Select **Recheck all requirements after saving** to inspect and approve a separate call against the projected wording. The proposal is valid for 30 minutes and the recheck price for five minutes. The server verifies the actual saved revision before dispatch. The result compares every requirement with its previous assessment. If the price has expired, clear the recheck option to save alone. A failure after the save leaves the new revision intact. This choice suppresses a second automatic check by your monitor for this playbook and revision. Other monitors and schedules remain independent.

### Run approved checks in the background

1. Preview a review plan, a conflict search or a recheck of an already saved revision in chat. Inspect the exact inputs, price ceiling and expiry. Choose **Run in background** for that sequence. For a guided plan, turn off pausing for new recommendations first. Dispute rounds, negotiation material and applying edits require your presence. Legal research reuses the approved source snapshot.
2. Wait for **Task queued**. **Track task** opens that job in the Agent Task Centre. You can close the browser. Use **Pause**, **Resume** or **Cancel task** in the centre. A paused task can resume only within the original five minutes from quotation. Pausing or cancelling cannot recall a request already sent. Its result and cost can still arrive. Cancellation is final.
3. Look for an alert on the bell in the editor or project and open **Notifications** for decisions, interruptions and completed work. Follow **Open agent task** to the saved result. Review any wording changes separately in the private conversation. If a task stops, check previous results and charges before previewing new work.

**Deployment.** Migration `0142` adds a private PostgreSQL queue and receipt fields. With `CROSSCLAUSE_LOCAL_CHAT=1`, each long-running Next.js web process polls for one approved step at a time. Keep a web process available even when no browser is connected. A host that suspends idle servers cannot provide continuous execution. No extra worker credentials or provider permissions are required. All instances must use the same application secret, clock, model configuration and policy. The server encrypts pending inputs under a key derived from the application secret. Terminal tasks discard these inputs. The normal project deletion process removes task records.

**Recovery.** A server may replace an abandoned ticket before admission after 45 seconds. A dispatch still outstanding after three minutes is marked interrupted and is never automatically resubmitted. The recovery script stops pending work in restored archives to avoid duplicate spending. Drain or cancel work before rotating the secret, disabling chat or rolling back the web image. Leave the additive schema in place. When chat is disabled workers stop polling and outstanding approvals expire on their original schedule. On restart the worker clears expired inputs before claiming work.

### Schedule recurring checks

Apply migration `0143` before deploying the new web image. Scheduling shares the background worker and requires no separate scheduler. Each agreement starts with no active rule.

1. Open **Review plan** in the agreement’s chat. Select any combination of structure, scenario coverage, consistency and opponent checks. Estimate the cost and choose **Schedule checks**. Review the conversation, wording, goal and each destination. Model checks can send future saved revisions in full, including colleagues’ changes.
2. Choose a delay after the last save, a daily or weekly time in UTC, or both. A timer waits for a burst of edits to finish. A missed interval produces one check when the worker returns. Saving the schedule does not start a check.
3. Set GBP limits for a run and a UTC calendar month. For example, with £1 per run, £10 per month and a £0.20 threshold, a £0.20 estimate can start automatically, £0.21 needs approval and £1.01 is blocked. A pending reservation counts at its ceiling until settled. Replacing the rule preserves earlier spending. Organisation limits still apply. Leave **Ask before every run** selected for manual approval, or explicitly authorise unattended runs.
4. Open **Agent Task Centre → Schedules** to inspect, change or turn off a rule. A notification opens the relevant rule. Review the exact current request and approve once or skip it. An unanswered prompt holds subsequent times. Saving a new revision retires obsolete prompts. A changed model configuration, tariff or policy may require a new plan. Find previous results in the task list and the original conversation.

Turn off schedules before changing secrets, disabling chat or rolling back. Stopping a web process alone leaves grants in the database. Archiving a project, revoking access and restoring a database backup withdraw grants. After a key change, replace any unreadable schedules from chat. Previous charges still count. A request already admitted can still finish and incur a charge.

<a id="legal-links"></a>
## Legal links beside the conversation

With document chat enabled, choose **Sources** to save a private link, title and optional note for the current agreement. The same editor can find it across conversations in that agreement. These are unverified bookmarks. The installation stores metadata in PostgreSQL and does not download the page, include the bookmark in a model request or publish it to the team. Protect backups as you would for conversation history.

External searches are off by default. To offer them, set `CROSSCLAUSE_ONLINE_RESEARCH=1` alongside `CROSSCLAUSE_LOCAL_CHAT=1` and recreate the web service. The browser can then open a new tab for a title search on [legislation.gov.uk](https://www.legislation.gov.uk/) or a keyword search on [Find Case Law](https://caselaw.nationalarchives.gov.uk/). Only enter public search terms. Opening a search sends them to that site and may leave them in browser history. No contract or conversation text is added. Copy a result's official HTTPS address into **Add bookmark** to keep it. Disabling searches leaves saved addresses available as plain text.

### Research a saved clause

The web operator controls the experimental [research assistant](../requirements/evidence.md#law-005). It is off by default. Apply migration `0124` using the usual upgrade procedure. Enable [model requests](#optional-openai-requests) for an approved project with **Drafting and editing**, the question and **Saved clause**. Set these three values in the private Compose environment and recreate the web service with your usual overlays.

```dotenv
CROSSCLAUSE_LOCAL_CHAT=1
CROSSCLAUSE_ONLINE_RESEARCH=1
CROSSCLAUSE_LEGAL_RESEARCH=1
```

1. Use a synthetic business agreement governed by England and Wales. Set the intended execution and assessment dates in the agreement settings. Pick an assessment date no later than today (UTC). Open **Chat → Tools → Research**. Navigate to the saved clause and choose **Attach** beside the revision.
2. Ask, for instance, “What could go wrong with this liability cap, and what would you change?” Check the suggested topic. The first catalogue covers negligence, contractual liability limits, late payment, services, goods and third-party rights. Each topic selects two sections. Coverage is deliberately limited.
3. Choose **Look up sources**. Allow outbound HTTPS from the web service to `www.legislation.gov.uk` and `caselaw.nationalarchives.gov.uk`. The section requests and the court search disclose the topic, assessment date and installation's network address. The publishers do not receive your question or clause. The application reads [dated statutory XML](https://www.legislation.gov.uk/developer/formats/xml) and a single [Find Case Law search feed](https://nationalarchives.github.io/ds-find-caselaw-docs/public). It lists up to three matching case links for human review. No judgment text is downloaded or analysed. Review the [National Archives guidance](https://caselaw.nationalarchives.gov.uk/when-you-need-permission) before enabling this feature for your intended use.
4. Inspect the statutory text, model input and maximum charge. The model receives the question, saved clause and public section extracts only on confirmation. It cannot browse. A missing statute stops the request. A failed court search is shown separately. If a paid answer has invalid references or edits, the charge still appears in AI usage. Inspect that record before retrying.
5. Open a cited section to check its wording. Check amendments, territorial extent, exceptions and applicability with a qualified reviewer. Citation matching does not verify the model's interpretation. Open any case separately to check its facts and reasoning. Review each proposed change before accepting or declining it. Both decisions record the edit's cited public section links in the team proposal. The rest of the research stays in the private conversation.

**Rollback.** Set `CROSSCLAUSE_LEGAL_RESEARCH=0` and recreate the web service to stop new assisted lookups. Keep the additive column for existing evidence. Set `CROSSCLAUSE_ONLINE_RESEARCH=0` as well to disable external links. Installation backups retain these settings. Review flags and source permissions before restoring network access. The web operator should reassess the separate pilot switch against [LAW-007](../requirements/evidence.md#law-007) at the M1 source controls review.

<a id="optional-openai-requests"></a>
## Optional OpenAI requests

An installation can run without a model key. The optional connection uses the [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create/) at `https://api.openai.com/v1`. Only the web service needs outbound HTTPS access. One server key serves all organisations on this installation. Each organisation has separate approvals and accounting. Use separate installations if you need separate provider credentials or invoices.

1. Keep the key outside source control. Set `CROSSCLAUSE_OPENAI_API_KEY` in the private installation environment. The Compose overlay mounts this as a web-only secret. Outside Compose supply it directly to the web process or mount `/run/secrets/CROSSCLAUSE_OPENAI_API_KEY`.
2. Set `CROSSCLAUSE_LOCAL_CHAT=1` and `CROSSCLAUSE_OPENAI_PENCE_PER_USD` to your approved accounting rate in whole pence per US dollar (1–999). Check this rate, tariffs and the provider's own spending controls before use. An absent or invalid rate disables paid requests.
3. Recreate the web service with the overlay. Retain any other overlays you already use.

```sh
docker compose -f compose.yaml -f compose.openai.yaml up -d --wait
```

4. As an owner, open **AI permissions** in the organisation menu. **Check model access** makes two [model lookups](https://developers.openai.com/api/reference/resources/models/methods/retrieve/) without document content. Availability by ID does not guarantee a successful generation. Choose OpenAI, select specific projects, tasks and fields, set a size limit, retention allowance and positive GBP limits, then save. Choose default model and reasoning settings, then override either for any task. To allow switching models in chat, tick the alternatives under **Additional models in chat**. Existing permissions keep their original model assignments.
5. Reopen an approved draft as an editor. Choose **Chat → Ask OpenAI** or **Ask a model**. Select the task, provider and model, reasoning depth and context. To share one clause, choose **Attach** or select **Question and selected clause** in **What to include**. Local attachments stay in the local conversation. Check the saved number and heading. Navigation preserves the attached clause. Use the cross to remove it before attaching a different one. A new save invalidates approval. For an ordinary question you can deliberately keep the earlier revision and preview it again. Agent edits and research require a current attachment. Automatic depth omits the reasoning parameter. The other choices request low, medium or high effort. A compatible connection with fixed reasoning only allows automatic depth. Preview a synthetic question and check the destination, exact text and reservation before sending. The next request returns to the task preset.
6. Open **AI permissions → AI usage** as the owner. Select a UTC month and filter by project, contract, model, task or settlement. Expand a call for its receipt and conversion rate. Cached tokens are part of the input count. Older calls may have no model or token data. Reservations remain visible separately. This report contains no conversation text.

**[Preview the effect of accepting wording](../requirements/connections.md#lnk-011).** Review **If you accept** before confirming a proposal. Expand a location to compare the proposed wording. **What to recheck** lists other clauses that rely on these terms. Open a reference path to inspect the saved passages and the checks suggested by the link types. For example, if a delivery deadline changes, check any penalty clause that relies on it. Only the listed substitutions are applied.

The automatic preview reads current, accessible agreements locally and makes no model request. It follows recorded references and confirmed dependencies, including those in other active projects. Up to 100 agreements and 300 clause locations are inspected. A warning identifies a partial result. Use the revision links to read longer extracts in full. Refresh after a colleague edits a related agreement.

**Upgrade for saved dependencies.** Back up the database and run the normal Compose migrations through `0137` before switching the web and worker images. Migration `0136` stores link decisions separately from contract text. Migration `0137` lets contract tests record the exact links they followed. No extra switch is required to read saved links. To roll back to an earlier version, restore the matching pre-upgrade backup and images together. Older versions cannot reproduce checks that used the new links.

**Try a clause before editing.** Select a clause on the link map and choose **Try new wording**. Choose which party you represent and edit the private copy. The map follows references and confirmed dependencies in both directions. Local checks can flag changes to simple obligations, deadlines and liability limits. They run as you type and can miss risks. Close the preview to discard the alternative. No contract version or link changes.

**Compare two or three alternatives.** Edit the first copy, then choose **Add alternative**. Each new option starts with the original. For example, try delivery within 10 and 18 days instead of 20. Choose **Compare** to review the differences, the effect on each party and the other clauses to check. Choose **On map** to inspect an option, then **Compare** to return. The letters distinguish the options within the current comparison. Removing an option relabels the remaining columns.

For a joint assessment, review the options and the price together before sending one request. Editing an option or switching sides clears the previous comparison and requires a new quote. A broken reference can prevent a complete review even when it is outside the visible chain. The panel identifies the affected clause. Close the preview when finished. The alternative wording is temporary.

For an optional model review, use the settings below. Save any outstanding edits first. Review requires permission to edit and discuss the contributing contracts, plus review access to the question and document in each project. Inspect the exact text and maximum charge before sending. The request includes the selected saved agreement and connected passages from other agreements on the map. Treat suggested wording as a starting point for review. This feature needs no database migration. Redeploy the previous web image to roll it back.

**Check for hidden dependencies.** Enable `CROSSCLAUSE_LOCAL_CHAT=1` and `CROSSCLAUSE_SEMANTIC_REVIEW=1`. Configure a review model and grant **In-depth review**, the question and **Whole saved document** for each project in the proposed changes.

1. Under **If you accept → Hidden dependencies · AI**, choose **Preview AI request and cost**. Review the proposed substitutions, agreements, clause count, destination, retention and maximum charge. Expand the request to see the exact text. It includes every saved clause in the agreements being edited. Private explanations, chat history and other agreements stay local.
2. Choose **Send to AI** within five minutes for one review attributed to the first edited agreement. Oversized requests stop before dispatch. A change to the proposal, saved versions, permissions or tariff requires another preview.
3. Compare each possible effect with its quoted passage. The model can highlight up to eight other clauses, including obligations expressed in different terms. It can miss connections. Follow the revision links to check context. Check **AI usage** if a response was withheld or a charge is uncertain.
4. Within 30 minutes, choose **Confirm link** or **Reject for me** for each finding. Confirmation shares the dependency with readers of both clauses. The explanation stays private. Rejection applies only to your proposal on the reviewed versions. Closing discards undecided suggestions. Neither choice accepts the wording, creates a revision or sends another request. Changed versions or permissions require a new review.
5. Choose **Open on the map**. Follow the dashed arrow from the dependent clause towards the one it relies on. Check the warning if either clause has changed. Later proposals and contract tests follow saved links automatically. To withdraw a link, open its details and confirm **Remove dependency**. Editors need access to both contracts. Written references and the history of earlier checks remain intact.

**Compare clauses across an agreement.** Apply migration `0125` before upgrading the web service. With document chat and a model connection enabled, allow **In-depth review**, the question and **Whole saved document** for the project. Also allow **Drafting and editing** if you want proposed changes. No online research setting is required.

1. Wait for the agreement to save. Choose **Chat → Tools → Review agreement** and adjust the question. Include any commercial decision the model should use, such as the agreed payment period. Check the revision, clause count, destination, exact text and maximum charge before sending. The request includes all numbered clauses with headings, references, field values and footnotes. It excludes chat history, notes, the brief and other agreements. Fewer than two populated clauses or a request above the size limit stops the review before sending. The application never shortens the document to fit.
2. Read the [findings](../requirements/review.md#rev-004) and open each quoted passage in the reviewed revision. Filter by affected party. One reply covers up to six priority issues. A review can miss conflicts and does not check legislation. Check AI usage before repeating a failed request, as a response with invalid quotations may still incur a charge.
3. Compare the wording, reason and likely effect for every [linked edit](../requirements/assistant.md#ast-004). Up to eight edits can be proposed across all findings. Accept a finding's changes together in one revision or decline them with a reason. The team sees the recorded proposals and decisions. The rest of the conversation stays private. Reopen the conversation without a new charge. Run a fresh review if the wording has changed.

To stop new reviews, remove the project's review or whole document permission. When rolling back the web service, retain the additive column and use revision history to recover earlier wording.

**Attack My Contract.** Use the same project permissions and installation settings as for an agreement review. This feature uses the existing private review storage from migration `0125`. No new migration or model key is required.

1. In **Chat → Tools → Attack My Contract**, choose an opponent profile and check which side you are protecting. Enter the roles as they appear in the agreement. Use the swap control to test the other side. Describe a hypothetical event in the request, for example “The client uses our work in a campaign but never signs the acceptance letter. When could they challenge payment?”
2. Choose **Focus on active clause** to test a particular provision. The whole saved agreement still goes to the selected provider, including any schedules written into the document. The active clause number directs the analysis. Separately stored files, client records, notes and previous exchanges are excluded. Inspect the exact text, model, recipient and maximum charge before sending.
3. One model plays both sides in [a single simulated exchange](../requirements/scenarios.md#sim-001). Review up to three challenges, compare the arguments with the quoted terms and check the missing evidence. Assumed events do not describe a real client's conduct. The exercise cannot establish legal compliance or predict a ruling.
4. Compare the proposed protection with the suggested compromise. Check all wording and explanations for sensitive details before confirming a team proposal. The service rejects direct copies of private statements under the [attack rules](../requirements/review.md#rev-012), but cannot identify every paraphrase. A rejected model reply may still incur a charge. Check **AI usage** before retrying.
5. Choose **Reuse scenario** for a fresh preview after a change. Check the parties, focus and current revision again. Opening a previous exchange or refilling the form does not contact the provider.

**Local scenario checks.** Editors can open **Checks → Scenario checks** in a live agreement. This feature uses the existing saved revisions and needs no model key, chat service or new database migration. The server checks current editing access and the latest revision before returning the reference text to the editor. The browser compares the wording locally. This action never starts an AI request or a dispute.

1. Choose **Supplier** or **Client** and a reference revision. The default is the previous saved revision, where available. Choose **Pin current** before editing to follow a negotiation across several saves.
2. Search the IT services library by event or protection. For each relevant case answer the applicability question. **No** excludes it. **Not sure** leaves the result conditional. Run a single check, your selection or all applicable scenarios.
3. Inspect **Changes** and follow the links for the exact wording in each revision. Check the changed words, linked definitions and any clauses outside coverage. The starter rules recognise a limited set of English phrases. A missed phrase can reflect other wording. A positive match does not establish that a term applies or is enforceable.
4. By default the editor marks results for review on a newer save. **Recheck after saving** batches changes after a short pause while this agreement stays open. **Previous checks** restores the settings and result of a recent check in manual mode. The last ten checks stay in this editor session only. Reloading clears them. Saved contract revisions remain available for a fresh comparison.

To roll back, restore the previous web image. There is no scenario data migration or separate worker to reverse.

**Semantic scenario review.** This optional [SIM-003](../requirements/scenarios.md#sim-003) feature compares one scenario with all clauses of the current saved agreement. It has a separate installation switch, off by default. An operator can enable it independently of the scenario generator or dispute simulation. Reassess the switch at the M1 review gate.

Configure a model connection, set the following private installation values and recreate the web service with the usual overlays.

```dotenv
CROSSCLAUSE_LOCAL_CHAT=1
CROSSCLAUSE_SEMANTIC_REVIEW=1
```

1. In AI permissions the owner allows the project, review, questions and whole-document input. Choose a review model and set retention, request size and spending limits. Drafting and conversation history are unnecessary.
2. In **Checks → Scenario checks**, choose a situation and the party to protect. Answer the applicability question if known. Alternatively open **Company experience** and choose an active check in **Rule library** or its current revision result. Select **Review meaning with AI**.
3. Check the protected side, model and depth. Preview the destination, maximum charge and full instructions and input. **Send and review** transmits the scenario and the saved clauses, including values, inline references and footnotes. These may identify the parties. If disclosure is inappropriate, close the preview. If the whole agreement exceeds the limit the request stops.
4. Follow the quoted clauses through the scenario. Check the interpretation, remaining exposure and question for each safeguard. A valid quotation confirms its location only. Conclusions can be wrong. The private answer is discarded on closing the review or changing context. A confirmed request can still incur a charge if the answer is invalid, the review closes or access changes. Check usage before retrying. Ordinary saves and automatic local comparisons never invoke this review.

**Strengthening and [rechecking](../requirements/review.md#rev-013).** With the same switches, grant drafting in addition to review. Editors who can make proposals can select **Suggest coordinated edits to strengthen our position** before previewing the request. The initial review and any proposed replacements use one call. A question without edits is a valid outcome.

1. Check each cited passage, replacement, explanation and expected effect. The set expires after 30 minutes. Check for sensitive material, including details the model may have paraphrased. Both acceptance and rejection share the proposals, reasons, effects and attributed decision in team history. The private analysis is excluded. **Reject all** requires a reason and leaves the agreement unchanged. Close without deciding to discard a private proposal.
2. **Apply all** creates one revision and reruns the local check without another model charge. A conflicting edit or changed rule stops the entire set. Review the new wording again if the base has changed.
3. For a further model assessment choose **Preview a paid AI recheck** instead. Check the exact revised input, destination and cost, then **Apply all and send for recheck**. The recheck approval expires five minutes after preparation. The server sends the matching saved version once, with the same scenario, party, model and depth. Compare each safeguard and open both revisions from the quotations. Expiry, insufficient budget or model failure leaves accepted changes in place. Check the saved revision and usage before starting another review.
4. Remove the drafting grant to keep read-only reviews. Existing shared decisions and saved versions remain in history. Use the existing proposal history to undo accepted wording.

No new migration or worker is required on installations already running migration `0128`. The switch is included in installation backups. Set `CROSSCLAUSE_SEMANTIC_REVIEW=0` and recreate the service to stop new reviews. Local results, existing rules and usage records remain available.

**[Private contract tests](../requirements/review.md#rev-016).** Back up the database and apply migrations through `0133` before upgrading the web service. Editors can use **Checks → Contract tests** to save up to 20 tests per person per agreement. The private records contain statements about the parties, optional sources, revision references and review results. Treat installation backups as confidential. A project purge removes its tests and runs in other projects citing its contracts. Reverting the web image leaves the private tables in place. Keep the new purge routine. Earlier web images cannot manage memory links or history.

1. Select a clause, identify our role and describe the expected safeguard. Mark statements about the parties as confirmed, hypothetical or unknown. Keep names and personal details out of the text where possible.
2. Save a test before changing a linked schedule. The current reference keeps the chosen agreement and the linked versions saved at that point. With an older starting revision, the reference uses the latest linked versions saved by that time. Reopen or refresh the comparison after a colleague edits a linked document. A local comparison is free. Each side supports up to 100 reachable clauses and 100,000 characters of wording. A missing source or a limit stops the comparison.
3. To permit a model review, enable `CROSSCLAUSE_LOCAL_CHAT=1` and `CROSSCLAUSE_SEMANTIC_REVIEW=1`, configure an approved review model and grant **In-depth review**, **Question**, **Whole saved document** and **Deal evidence** for every participating project. The editor needs current editing access in each. Inspect the preview before confirming. Private source labels and unrelated passages are excluded. Only the selected facts, role, expectation and both chains with their wording, numbering and links accompany the instructions.
4. Follow the quoted passages to their saved revisions. A change to a test or linked revision requires a new preview. No model request runs on save or on reopening. Disabling semantic review leaves local comparisons available.

**[Company & client memory](../requirements/workspace.md#org-005).** Open the book in Contract tests to manage your company profile or a directory client linked to this project. Use **Choose from memory** while editing a test. Select only the facts needed for that test. Each profile holds up to 100 personal entries. Company facts are available across your editable projects in this organisation. A client fact follows the same directory record across linked projects. These separately saved profiles survive project deletion. Never promote a one-off concession to a standing fact without reviewing its scope.

**[Smart Memory Extraction](../requirements/assistant.md#ast-003).** Use the same database version. Enable `CROSSCLAUSE_LOCAL_CHAT=1` and `CROSSCLAUSE_SEMANTIC_REVIEW=1`, configure a review model and grant **In-depth review**, **Question** and **Deal evidence** for the project. Whole-document and conversation history permissions are unnecessary for this task.

1. Open **Chat → Memory** in a saved agreement. Type a private account here or start with the unsent question in the composer. For a trial, record that the company has no insurance, then describe newly obtained cover and a client's tentative request. Select the linked client if relevant. The original chat draft stays in place.
2. Tick the existing statements to compare. Omitting them limits what the model can identify as a change. Check the model, exact outgoing text, retention and price before sending. Remove any sensitive detail from the account itself. Directory names and source notes are never added automatically.
3. Check each quotation and the proposed party and status. Skip uncertain information or edit the statement and confirm the profile update. Verify an exceptional term applies beyond the deal before saving it. When replacing an entry, supply the new source if needed. The report is temporary. Only approved facts persist in the editor's profile.
4. Follow the suggested links to review up to five accessible agreements per statement. A linked test depends on the fact directly. Text matches and other contracts for a client are leads only. Open **Checks → Contract tests** to review stale inputs and decide whether to rerun. No model calls are scheduled.

Revoke **Deal evidence** or disable semantic review to stop extraction. These controls also affect other reviews. Rolling back the web image to the preceding memory build preserves saved facts and test history.

**[Memory Intelligence Dashboard](../requirements/workspace.md#org-005).** Back up PostgreSQL and apply migrations through `0135` before upgrading the web service. Open **Memory & rechecks** from the organisation menu or the dashboard icon in **Chat → Memory**. Owners and editors see only their own facts and tests across editable agreements. An archived project cannot confer access. Client profiles require a live directory link to an eligible project. Search by client, wording or private source.

1. Expand **Change history** to compare versions. History starts with the first correction after migration. Earlier versions cannot be inferred from old tests. Forgetting a fact removes its versions and conflict links. Saved test copies, previous runs and installation backups have independent lifetimes.
2. Inspect **Possible conflicts**. Keeping a conflicting suggestion separately in chat links the two saved versions. Local checks also flag opposite assertions and differing quantities in closely matching confirmed statements within one profile. These hints can miss paraphrases or reflect different contexts. Compare both sources before editing.
3. Follow the agreement count below a fact or open **Recheck agreements**. Compare outdated inputs with current facts and explicitly update individual tests. The original reference revision and previous runs are retained. Open **Checks** in the agreement to replace unavailable inputs or create missing tests.
4. Choose up to ten tests across agreements. Filters keep earlier selections. **Local** counts changes in the linked wording, excluding renumbering alone, and saves a comparison for £0. **AI review** uses the review preset and the same permissions as an individual contract test. Check each version, provider, request and maximum amount in pounds. The five-minute preview sends nothing to a provider and reserves no funds.
5. Confirm once. The server validates the entire selection again, then runs tests in order. Each AI request needs sufficient remaining budget at dispatch. Changed evidence or permissions may invalidate the preview. An error stops subsequent checks. Review saved results and **AI usage** before retrying, especially when the charge is uncertain.

Reverting the web image leaves both tables and the history trigger in place. Keep database backups private. To revert the schema, restore the pre-upgrade backup in isolation and reconcile later changes before switching traffic.

**[Memory Impact Analysis](../requirements/review.md#rev-016).** The dashboard uses the existing memory tables. No additional migration, service or key is needed. Enable `CROSSCLAUSE_LOCAL_CHAT=1` and `CROSSCLAUSE_SEMANTIC_REVIEW=1` for model analysis. Grant review, drafting, question, whole saved document and deal evidence for every project in the selection and its linked clauses. Editors must be able to edit and discuss each agreement. A client fact requires a current link to that directory client throughout.

1. Correct a fact in **Memory & rechecks**. The local scan runs on save. Choose **Impact analysis** to inspect the matches. For a change made in chat or the editor, open the same action on the fact. If no preceding version was recorded, the review covers only the current statement.
2. Inspect starting points from tests and the local wording search. Search uses literal terms and a small English and Russian vocabulary, so paraphrases may be missed. Use **Show all clauses** to add other starting points. Choose up to eight. The preview follows references across up to 100 distinct clauses, subject to the request limit. A broken or restricted chain cannot be silently shortened.
3. Review the saved versions, exact outgoing content and maximum charge before sending. This is one request under the review preset, attributed to the first selected agreement. The five-minute preview makes no provider call and reserves no budget. A failed answer may still incur a charge. Check **AI usage** before retrying.
4. Compare the citations and proposed wording. The private report lasts only in this view. Closing it leaves the agreements unchanged. To apply the set, check the proposed text, reasons and expected effects for private details, acknowledge sharing and accept within 30 minutes. The system rechecks the fact, grants and saved chains, then records all changes together. Each changed agreement receives one revision. If any part fails, none of the edits are applied. Review existing tests separately afterwards.

Disable semantic review to stop model analysis and acceptance of outstanding offers. Local discovery remains available. Reverting the web image leaves accepted edits in ordinary revision and proposal history.

**[Repeat checks](../requirements/scenarios.md#sim-006).** After a save, return to Checks to see which tests need attention. Return to the editor tab after changing a linked schedule elsewhere. The local scan requires no model or worker. Corrected facts require a decision in **Edit test**. Apply the new version, replace the fact or explicitly keep an independent copy. Forgetting a fact removes the reusable entry and leaves previous test copies intact.

**Run history.** Record a local check to keep the compared versions and facts. Confirmed AI reviews also save the validated assessment, model, cost and citations. Open **Run history** to inspect the last 20 successful runs, reopen an earlier comparison or clear the history. An inaccessible source hides its run. Clearing history does not remove the test or the usage ledger. Delete the test to remove its definition and all its runs. Delete reusable profile entries separately. Existing backups remain subject to the installation’s retention policy.

**Negotiation assistant.** Apply migration `0129` before upgrading the web service. Enable [private comparisons](../requirements/negotiation.md#neg-001) for editors with `CROSSCLAUSE_NEGOTIATION=1` and recreate the web service. This installation setting defaults to `0`. Local comparisons, round history and company limits work without a background service, model or external account. In a saved editable agreement open **Checks → Negotiation assistant**.

1. Choose the exact revision the other party received. Check it through the link. Add an optional label for the party, date and round. A later internal revision is shown separately. The comparison and reply stay in this tab until you explicitly share a proposal or record a round. Keep the original file separately.
2. Choose a DOCX, searchable PDF or UTF-8 TXT file, or paste the text. Processing stays in the browser. The limit is 10 MiB per file and 120,000 extracted characters. Word processing reads the main document part up to 4 MiB uncompressed and takes the final wording of tracked insertions and deletions. Verify authorship, comments, automatic numbering, fields, notes and table layout against the original. PDF extraction reads up to 200 pages with a 20-second limit. There is no OCR. Use pasted text if the extraction is incomplete.
3. Correct the extracted wording. Use **One clause** and select its number for an extract, or **Whole agreement** for a full return. Check possible omissions, moves and unmatched passages yourself. Comparison covers the wording. It does not establish who changed it or compare styles.
4. Optional AI assessment requires `CROSSCLAUSE_LOCAL_CHAT=1`, a configured review model, an approved project, review and drafting permissions and the question and document fields. Choose the party to protect, depth and language for the reply. Review up to three changes per confirmed call. Other changes can be selected in subsequent calls. The preview shows all sent clauses, including names and references, plus selected changes, destination, retention and maximum cost. Unmatched passages are excluded by default. Check usage before retrying a failed call. No legal sources are looked up.
5. Choose a response for each point you want to include. Edit the reasons, questions and proposed terms before preparing the reply. Verify the draft for confidential information and accuracy. The assistant never sends mail. Choosing a reply position leaves the agreement unchanged.
6. **Prepare team proposal** is available for an unambiguous replacement of an unchanged plain paragraph up to 500 characters, with incoming and proposed text up to 1,500 characters each. Check the original and alternative text, source and reason before sharing. Use the normal team proposal history to decide the change. Reconcile structural edits and conflicts manually.

**Round history and strategy.** Use synthetic terms to check [round history](../requirements/negotiation.md#neg-004) and [red lines](../requirements/negotiation.md#neg-005) after upgrading.

1. As an owner, open **Company red lines**. Set up to 12 limits, including one maximum payment period (1–3,650 days), wording to retain or avoid and instructions for human judgement. Save a new version. Editors across the organisation can see these limits. Keep confidential client details out of them.
2. Compare a return and choose your positions. Mark concessions separately. Only explicitly confirm wording that both sides have agreed. For an unchanged return, expand **Confirm unchanged clauses** under **Record round** and select the exact sent terms. With a single-clause extract, only that clause is available.
3. Use **Record round** to check the audience, enter a label, party and date and choose whether to include the full checked reply. **Save to project history** records the comparison, outward positions, concessions and agreements for current project editors. A round holds up to 128 points, 2,000 characters per confirmed term and 24,000 per included letter. The original file and internal AI analysis stay out of the record. The operation neither saves a contract revision nor sends a message.
4. Reopen **Round history** to inspect the newest entries first. Correct an entry in a new round. Verify the new concession and agreement marks each time. Refresh history and limits after a concurrent update. If the working revision changed, preserve your private draft separately and reopen the comparison.
5. Local warnings check payment periods, literal wording and changes to previously confirmed terms, including in an edited letter. For example, moving from 21 to 28 days can weaken an earlier deal even under a 30-day limit. Review ambiguous durations, references, unmatched additions and omitted terms manually. A lack of warnings cannot establish compliance.
6. For **AI strategy review**, grant **Negotiation history and red lines** in the organisation's AI permissions alongside the ordinary assessment permissions in step 4 above. This new field starts off for every installation. Recent conversation history is a separate field. Choose up to three changes and optionally include the entire reply. Check the exact request, provider and charge before confirming. The request includes current limits, selected sent and returned passages, response positions and relevant prior terms and concessions matched by stable clause identifiers. These passages or a reply may contain names or other confidential details. No other round labels, parties, previous letters or private assessments are added. A stale or invalid response may still incur a charge. Check usage before retrying.

Installation backups contain sensitive history and company rules. Archive suspends access until restoration. Purging a project removes its rounds and retains the organisation's limits. To stop new negotiation work, set `CROSSCLAUSE_NEGOTIATION=0` and recreate the web service. Existing records remain in PostgreSQL. Before reverting to a build that predates the new permission, remove it from active grants using the current build. Retain the forward migration and a tested pre-upgrade backup.

**Deal Consistency.** Apply migration `0130` before the web upgrade. The migration extends the list of permitted data fields and leaves existing grants unchanged. Enable `CROSSCLAUSE_DEAL_CONSISTENCY=1` and recreate the web service. The setting defaults to off and is included in installation backups. The editor can inspect and prepare a comparison without a model.

1. Open a saved agreement as a project editor and choose **Checks → Deal Consistency**. Inspect the saved revision. Add up to six [sources](../requirements/evidence.md#law-008). A comparison starts empty and stays in this tab. Closing or reloading the page discards the selection and report.
2. For proposals, correspondence, an earlier agreement or a record of a discussion, paste the relevant wording or choose DOCX, searchable PDF or UTF-8 TXT. The same local extraction limits as for the negotiation assistant apply. Check the extracted wording and remove irrelevant material. Manually supplied passages share a 120,000-character allowance. Enter a private reference and optional author and date. There is no mailbox connection or searchable attachment archive for this comparison.
3. To use a saved source, select an earlier revision of this agreement or a saved agreement in the same project. Inspect the full revision or choose one clause. To use agreed terms, also enable `CROSSCLAUSE_NEGOTIATION=1`. The picker shows the latest explicit agreement for each linked clause, excluding unconfirmed offers. Check the parties and relevance yourself. Mark each source's standing and expected priority. Leave precedence unresolved where appropriate.
4. For [AI comparison](../requirements/review.md#rev-017) enable `CROSSCLAUSE_LOCAL_CHAT=1` and configure an approved review model. As owner, allow the project, **In-depth review**, **Question**, **Whole saved document** and **Deal evidence**. Negotiation strategy or chat history permissions alone cannot authorise this disclosure. The new permission allows selected confirmed wording without a grant to share red lines.
5. Check the model, destination, retention, exact text and maximum cost. Each confirmed request includes the full saved contract wording, the selected passages, their type, standing and expected priority. The original files, private references, author fields, dates and internal negotiation commentary are excluded. Names and other sensitive information inside passages remain visible to the provider. Narrow the source selection if it exceeds the configured request size.
6. Inspect the paired quotations, possible omissions, competing terms and suggested next steps. Check the original documents before relying on a finding. A report covers up to 12 findings and cannot clear an agreement for signature. Use **Refresh versions** to check for changes. Revisit stale sources before repeating the review. A rejected or withheld answer may still incur a charge. Check usage before retrying. The comparison never edits, signs or sends the contract.

**Deal Resolution.** This uses the same installation switches, provider, permissions and migration as the comparison above. Also allow **Drafting and editing**. The editor needs permission to discuss the contract. No additional database migration is required.

1. Mark the relevant source **Agreed** and **Source prevails** only after confirming both facts. Run the comparison and select the related conflicts in **Deal Resolution**. The selection starts empty. Resolve unanswered questions and possible omissions manually.
2. Choose **Preview request for edits**. Inspect the saved wording, all comparison sources, selected conflicts and maximum cost before sending. The model may ask for clarification. For a proposed set inspect the wording, reasoning and consequences of every replacement. A set can contain up to eight changes.
3. Check for sensitive details, including paraphrases. Your decision shares the proposals, explanations, model attribution, your name and any rejection reason with authorised colleagues. The private report and uploaded materials stay out of the proposal history. A rejection records the reason without altering the draft. Leaving the page without deciding discards the offer.
4. **Apply all without recheck** saves one new revision without a further model charge. **Apply all and recheck** also authorises a single comparison after saving. Check the projected request, model, retention and maximum charge first. Request approvals expire after five minutes. The report selection and proposal each expire after thirty minutes. Refresh and start a new comparison if the contract or sources changed.
5. Open the saved revision and check the new quotations against the earlier wording and agreed terms. An unmatched finding needs manual review. If the recheck fails, the accepted revision still stands. Check the contract history and usage before starting another paid assessment.

To stop offering edits, withdraw **Drafting and editing** for the project. This also affects other drafting tools. To disable this workspace, turn off `CROSSCLAUSE_DEAL_CONSISTENCY` and recreate the web service. Reverting to the previous Deal Consistency build preserves the saved revisions and decisions. Before reverting to a build without deal evidence support, remove **Deal evidence** from active grants using the current build. Retain the forward migration and a tested pre-upgrade backup.

**Company experience.** Apply migration `0127` before starting the updated web service. [Company checks](../requirements/scenarios.md#sim-004) use PostgreSQL and local English wording checks. No model, credentials or background worker are needed. Each organisation starts with no rules enabled.

1. Open **Checks → Company experience → New check** in a live draft. Describe a past incident in English or Russian, then choose **Suggest check**. Alternatively, select an event directly. The original note stays in the open form. Verify the generic event, safeguards and scope in the preview.
2. Propose the check for the owner to review in **Rule library**. An owner can activate it directly after confirming the organisation and scope. Up to 32 proposed, active or paused rules can coexist. Choose **All contracts** to catch missing topics. Choosing **Contracts mentioning this event** can miss relevant cases when the wording is unfamiliar.
3. On creation and each subsequent save the web service scans the saved contract once for all active checks. Existing revisions are unchanged. Review the results by revision and follow the numbered links. Signals look for the event and safeguard in the same English sentence. A missing or conflicting signal calls for inspection. A possible match does not establish legal protection.
4. Pause or withdraw a rule to stop future checks. Withdrawal is permanent. Earlier results stay with their contract revisions. Project purging removes those results. The shared catalogue and attributed decisions remain with the organisation.

For rollback, stop writes and restore the previous web image. Leave the additive tables in place to retain earlier evidence. Revisions saved by an older image will have no company checks. On upgrade the next save uses the currently active rules.

**AI scenario generator.** Apply migration `0128` before updating any web instance, even if generation stays off. Drain older writers first. This adds reviewed, versioned custom checks to [Company experience](../requirements/scenarios.md#sim-004). The web operator controls the installation switch. It defaults to off and is included in installation backups. Review its removal at the M1 gate once provider and disclosure controls have been assessed.

To enable generation, configure an approved model connection and recreate the web service with your usual overlays and these private installation settings.

```dotenv
CROSSCLAUSE_LOCAL_CHAT=1
CROSSCLAUSE_EXPERIENCE_GENERATOR=1
```

1. In AI permissions the owner allows the project, review, drafting and the question field. Set retention, size and spend limits. The generator uses the review route and its default depth. Editors may choose permitted alternatives.
2. Open **Checks → Company experience → Generate with AI** on a saved draft. Type a separate anonymous example. Remove identifying circumstances, names, dates, numbers, amounts and contact details. The filter cannot guarantee anonymity. Previewing submits the example to your own server. Only confirmation sends the instructions and description to the chosen model. No agreement, history or catalogue note is included.
3. Inspect the generated exposure and protective wording. Edit the questions and detection phrases. The checks look for literal English alternatives, without interpreting legal meaning. A warning indicates when the draft wording itself would fail the check. **Test on saved revision** runs locally. Closing the form discards unshared work. A confirmed call may still incur a charge.
4. Confirm that all displayed scenario fields are suitable for organisation-wide sharing. A proposal shares them with other editors. Only the owner can activate the rule. Subsequent saves run locally, including in projects without AI permission. To stop a check, pause or withdraw it.

Set `CROSSCLAUSE_EXPERIENCE_GENERATOR=0` and recreate the web service to stop new requests. Existing rules, results and the catalogue keep working. Once any custom rule exists, use this switch for rollback. Earlier web images cannot interpret custom versions. For a full downgrade use a compatible pre-upgrade backup after reconciling later changes.

**Dispute Simulation.** Apply migration `0126` before upgrading the web service. It creates private proceedings linked to a saved revision and an editor's document conversation. The web operator controls this optional M1 feature under [SIM-001](../requirements/scenarios.md#sim-001). Keep its separate switch off until the installation is ready for multiple paid requests. With a configured model connection, set these values in the private installation environment and recreate the web service with your usual overlays.

```dotenv
CROSSCLAUSE_LOCAL_CHAT=1
CROSSCLAUSE_DISPUTE_SIMULATION=1
```

1. In **AI permissions** approve the project for **In-depth review**, the question, **Whole saved document** and **Conversation history**. Enable **Drafting and editing** for the arbiter to suggest wording. Use a synthetic case first.
2. Open **Chat → Tools → Dispute simulation**, or start from an attack finding. Name the claimant and respondent. Describe the issue, facts, assumptions and evidence they share. Only include information that both sides may see. A clause focus still sends the entire saved agreement. Neither party receives ordinary conversation history or notes.
3. Choose two to four rounds. Assign approved models to each side and the arbiter or take one party yourself. Each AI role has a separate context, even if you select the same model. Keep the participants at one approved destination. A two-round case with two agents and an assessment takes five requests. Taking one side reduces that to three. A retry may add charges.
4. Inspect the exact requests and maximum charge before each stage. Both sides submit independently in the opening round. Later rounds respond to the previous completed exchanges. When playing a side, enter your own statement before confirming the round. It is shared in subsequent stages. Each stage waits for confirmation. Closing the window preserves saved progress and cannot recall a dispatched request.
5. Review the [arbiter's assessment](../requirements/scenarios.md#sim-002) against the cited clauses. Check disputed facts, missing evidence and the trade-offs before editing. The assessment leaves the draft untouched. Reuse the case on a later revision to compare the positions again.
6. Failed responses may still incur costs. Inspect **AI usage** before retrying. Only missing roles are requested again. A request with unknown cost retains its reservation. After an interrupted dispatch, refresh after two minutes before attempting recovery. Check both the monthly balance and the cumulative case cost against the organisation's run limit.

To disable all proceedings set `CROSSCLAUSE_DISPUTE_SIMULATION=0` and recreate the web service. Review the saved switch when restoring a backup. Reverting the web image can leave the new table in place. Retain its project purge rule while the table exists. Review the separate switch at the M1 gate before removing it.

**Find a tool in the editor.** In Write view, choose **Contract and chat** beside the document tabs on desktop, or open **Chat** on a smaller screen. Use **Tools** (**Contract tools** for local chat) to search in English or Russian. Try typing “Show the link map and run contract tests” in the composer. Choose a suggestion to open its controls. A local question stays local unless you explicitly copy it into a model request and approve the preview. Use Ctrl+Enter or Command+Enter to send a local question. Open **Contract overview** to check the saved revision, structural warnings and outstanding questions. Full-page tools open in a new tab so you can return to an unfinished message.

**Review agent edits.** Allow **Drafting and editing** and either **Saved clause** or **Whole saved document** for the project. In Write view, wait for the draft to save. Open **Chat → Tools → Agent edits**. For a single clause, choose **Attach** beside the revision. Describe a change, inspect the selected text and estimated cost, then confirm the request. Each suggested replacement stays within one paragraph.

Choose **Contract and chat** on a desktop to hide the two left panels. Drag the divider or use the arrow keys to resize the chat. Double-click it or press Enter to reset the width. **Restore panels** brings back your usual layout. Select an underlined passage or use the arrows in the review to compare the original wording with one proposed replacement at a time. Search within the response by wording or explanation. Use **Collapse edits** to shorten the reply. The composer stays available for a follow-up. Include earlier messages only when needed. If the response cannot be matched safely, check the recorded spend before trying again. There is no automatic retry.

Confirm each choice separately. The team sees the confirmed proposal, its explanation and your decision, including any required rejection reason. Only acceptance creates a new revision. Use revision history for recovery. If someone changed the clause, review the new wording and request fresh suggestions. [Decision rules](../requirements/assistant.md#ast-001)

**Conversation privacy.** Completed exchanges stay in the editor's own conversation in PostgreSQL, including after model access is withdrawn. Protect server backups accordingly. Use the conversation selector to start a separate discussion and search within the current one. Unsent drafts survive a switch between conversations in the same open editor. To include earlier questions and answers, the owner must enable **Recent conversation history** and the editor must tick **Include history** for the individual request. Check the preview for up to six recent exchanges from the same conversation, task and destination. Compatible connections use separate histories per configured model. The text of the original agreement is only attached when selected separately. Answers can still quote it. Changed permissions exclude prior exchanges that relied on a withdrawn field.

**Draft or edit wording** and **Agent edits** keep separate follow-up histories within the same conversation. After an upgrade, older drafting replies that included earlier messages may have mixed the two tasks. You can still read those replies locally. They are excluded from new requests. If a follow-up needs more context, describe the issue or attach the relevant wording.

**Privacy.** The connection asks OpenAI not to store the response. Standard [data controls](https://developers.openai.com/api/docs/guides/your-data) allow abuse monitoring logs for up to 30 days, with exceptions. Crossclause requires an allowance of at least 30 days. Leave access disabled if the provider's exceptions are unacceptable. Review the exact text, including any personal or payment details already typed into a question or a clause. The connector does not fetch separate private notes or profiles.

**Budget calculation.** The initial [standard text tariff](https://developers.openai.com/api/docs/pricing) was checked on 29 December 2026. For a conservative estimate, each million input tokens is priced at the cache-write rate and each million output tokens at the standard output rate. The estimate uses $2.50 and $10 respectively for [GPT-6.2 Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) and $10 and $40 for [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra). The connector caps JSON at 128 KiB and reserves for one input token per byte plus 512 framing tokens and 2,048 output tokens. It rounds each charge up to a penny. Confirmation expires after five minutes.

On a successful response the ledger uses reported input and output token counts with the same conservative rates. A timeout, missing usage or unexpected model leaves the full reservation in place for that UTC month. Check the provider invoice before making another request. Rate changes, cache discounts and taxes can make the invoice differ from these internal estimates. Set separate controls with the provider. Review the rates in `src/server/model-catalogue.ts` when tariffs change.

### Additional compatible models

The web service can use trusted HTTPS Chat Completions servers with or without a direct OpenAI connection. Set `CROSSCLAUSE_LOCAL_CHAT=1`, the same `CROSSCLAUSE_OPENAI_PENCE_PER_USD` rate and `CROSSCLAUSE_CHAT_MODELS` on the web service. Supply the latter as a JSON array. The example values are illustrative. Replace the endpoint, model, verified retention and conservative price caps before use.

```json
[
  {
    "provider": "Office inference",
    "model": "example-instruct",
    "endpoint": "https://inference.example.test/v1/chat/completions",
    "keyRef": "CROSSCLAUSE_CHAT_KEY_OFFICE",
    "reasoning": true,
    "retentionDays": 7,
    "inputCents": 250,
    "outputCents": 1000
  }
]
```

Each key reference starts with `CROSSCLAUSE_CHAT_KEY_`. Supply the corresponding bearer token as a web-only environment variable or a file under `/run/secrets/`. For Compose, use a private override like this one and add it with `-f` when starting the stack. Keep the JSON and credentials outside the repository. The OpenAI overlay is optional for a compatible-only installation.

```yaml
services:
  web:
    environment:
      CROSSCLAUSE_CHAT_MODELS: ${CROSSCLAUSE_CHAT_MODELS:?Supply a model catalogue}
      CROSSCLAUSE_OPENAI_PENCE_PER_USD: ${CROSSCLAUSE_OPENAI_PENCE_PER_USD:?Set a rate}
    secrets: [CROSSCLAUSE_CHAT_KEY_OFFICE]
secrets:
  CROSSCLAUSE_CHAT_KEY_OFFICE:
    environment: CROSSCLAUSE_CHAT_KEY_OFFICE
```

Register up to 24 unique provider and model pairs. Prices are whole US cents per million tokens, from zero to 100,000. Use zero only for verified free units. Check that the endpoint accepts `store: false`, `max_completion_tokens`, system and user messages, and optionally `reasoning_effort`. It must return the requested model ID, a final text answer and prompt and completion counts. Confirm the server's data handling independently. An invalid catalogue disables all custom entries. Native APIs using other request formats require an adapter.

As the owner, select the compatible provider for exclusive use or OpenAI for a mixed list. Explicitly tick each compatible connection, including any task default. Confirm a fresh grant after changing the destination, price, capabilities, retention, model or key reference. Test with synthetic wording. **Check model access** only covers the two direct OpenAI models. The other provider names without an adapter record policy only.

**Withdrawal and recovery.** Use **Revoke access** to block subsequent requests from the organisation. For installation-wide shutdown remove all model overlays and recreate the web service without model credentials. The database retains approval history and accounting, including outstanding reservations. The backup does not provision the connection. Restore without the overlay first and review the restored grants before supplying the key again.

## Run outside Compose

Provision three database logins in a dedicated PostgreSQL database before running `psql -X -f db/migrate.sql` as `crossclause_migrator`. The web process uses `crossclause_auth_app` for authentication and `crossclause_app` for application data. Run operator actions with the migration credential in a separate process.

| Setting | Server use |
| --- | --- |
| CROSSCLAUSE_ORIGIN | Exact HTTPS origin. Loopback HTTP is supported for local tests. |
| CROSSCLAUSE_AUTH_SECRET | At least 32 bytes of cryptographically generated secret material. |
| CROSSCLAUSE_AUTH_DATABASE_URL | Connection for the authentication login. |
| CROSSCLAUSE_DATABASE_URL | Connection for the application login. |
| CROSSCLAUSE_MIGRATION_DATABASE_URL | Operator-only connection for the first-owner command. |

With the migration URL in a protected operator-only environment file, enter the owner's password through standard input. This Bash example assumes the shell is already in the repository.

```bash
read -r -s -p "First owner password: " owner_password
printf '\n'
printf '%s' "$owner_password" | node --env-file=.env.owner scripts/provision-owner.ts owner@example.test "First Owner" "Example Organisation"
unset owner_password
```

## Upgrade and recovery

### Installation backup

Run this command from the installation checkout against the existing single-server Compose project. Use a protected, mounted backup directory. The daily timer runs the same command.

```sh
bash scripts/backup-installation.sh /mnt/crossclause-backups
```

The completed directory contains the PostgreSQL archive and two companion files, `installation.env` and `installation-info.txt`. The companion environment file records the deployed image reference, public origin, loopback port, local chat setting and external research setting. The inventory identifies the web and database images and records enabled overlays. A deployed PDF renderer contributes its image reference and identifier. Drafts and stored assets such as letterhead logos are included in PostgreSQL. [Docker container inspection reference](https://docs.docker.com/reference/cli/docker/container/inspect/)

Verify `SHA256SUMS` and `INSTALLATION-SHA256SUMS` from within the completed directory. Preserve the authentication material and host reverse proxy configuration on the operator’s separately protected storage. Keep custom Compose overrides with that configuration. For a manually selected Compose project, append its existing `--env-file` and `--project-name` options. Rerun the backup after a deployment change so the database snapshot and recovery settings refer to the same deployment.

### Database backup

Run the backup command against a running Compose database. Pass an existing directory on encrypted backup storage that the operator controls. The database archive contains contracts and authentication records, including recovery data. Restrict its storage permissions and keep credentials and configuration in a separate protected location.

```sh
bash scripts/backup-database.sh /mnt/crossclause-backups
```

The command prints the completed archive directory. It contains `database.dump`, `backup-info.txt` and `SHA256SUMS`. Verify the files with `sha256sum --check SHA256SUMS` from that directory. To select a different local Compose project, append its global options, for example `--env-file .env.staging --project-name crossclause-staging`.

PostgreSQL captures a consistent database snapshot while the service runs. The archive retains object ownership and grants. Recreate the database roles with operator-supplied secrets before restoring to an empty, isolated PostgreSQL installation. See the [PostgreSQL database dump guide](https://www.postgresql.org/docs/19/backup-dump.html).

### Stage a database recovery

Use a trusted archive from the backup command, on protected storage. Export the four database passwords from your recovery installation's secret configuration into the operator shell. Use a recovery command that supports the retained journal format. Use the archive’s application version when reopening the staged volume. PostgreSQL restores the contents of the archive using the recovery database's administrator role. [PostgreSQL restore reference](https://www.postgresql.org/docs/19/app-pgrestore.html).

Choose the deletion handling explicitly when staging. Use the independent journal for installations with confirmed deletions. Use `--no-deletion-journal` only after confirming that the source installation has no deletion journal, including for changes after the archive was taken.

```sh
CROSSCLAUSE_RECOVERY_VOLUME=$(bash scripts/restore-database.sh /mnt/crossclause-backups/COMPLETED_ARCHIVE \
  --no-deletion-journal) &&
  export CROSSCLAUSE_RECOVERY_VOLUME
```

The command verifies both checksums and restores into a newly allocated local Docker volume in a temporary container with only loopback networking. It prints the volume name on standard output and reports the archive version and elapsed recovery time on standard error. Keep the staged volume on protected storage and save its name with the recovery record. [Docker's isolated network driver](https://docs.docker.com/engine/network/drivers/none/).

Use a separate Compose project and a private recovery environment file. For an installation backup, start the recovery environment from `installation.env` and use `installation-info.txt` to select the same application image and optional overlay files. Supply the four recovery database passwords and the original authentication secret from protected storage. For a database-only backup, assemble these settings from the separately saved configuration. Choose an unused loopback web port and the corresponding test origin. Use the supplied `compose.recovery.yaml` override to attach the staged volume. The volume is declared external to the Compose project. [Compose external volumes](https://docs.docker.com/reference/compose-file/volumes/#external).

```sh
docker compose --env-file .env.recovery --project-name crossclause-recovery \
  --file compose.yaml --file compose.recovery.yaml up -d
```

Verify accounts and project access, revisions, attachments and exports before any cutover. For a rehearsal, stop the recovery Compose project and remove the named recovery volume once you finish checking it.

### Replay confirmed deletions

When an older archive predates confirmed integrity-run deletions, provide the independently retained journal before exposing the recovered workspace. Keep it on protected storage separate from the archive. Its first line is `crossclause-retention-deletions-1`. Every following line is a tab-separated record with `integrity-run` followed by the organisation, project, contract and run UUIDs in that order. Include only completed deletion decisions for the installation being recovered.

```sh
CROSSCLAUSE_RECOVERY_VOLUME=$(bash scripts/restore-database.sh /mnt/crossclause-backups/COMPLETED_ARCHIVE \
  --replay-deletions /mnt/crossclause-retention/confirmed.tsv) &&
  export CROSSCLAUSE_RECOVERY_VOLUME
```

The command applies the journal inside the isolated recovery database and reports separate counts for integrity runs, discussions and projects removed. Replaying a journal after those records are gone is safe. An invalid journal or a replay failure prevents the command from returning a staged volume. The supplied journal must cover every completed operation already in the archive by its type and exact identifiers. The archive ledger establishes deletions recorded by the time the backup was taken. [PostgreSQL transaction handling in psql](https://www.postgresql.org/docs/19/app-psql.html#APP-PSQL-OPTION-SINGLE-TRANSACTION).

The same option accepts the installation’s protected journal directory. The directory marker `.format` contains `crossclause-retention-directory-1`. Each operation uses a regular file named `<operation-uuid>.tsv` with one tab-separated line containing its state, `integrity-run` and the four identifiers in the order above. Use lower-case UUIDs. Recovery replays `completed` records and skips `cancelled` records. A `pending` record requires reconciliation with the source database before staging can start. Keep one journal directory per installation on independent storage.

The `crossclause-retention-directory-2` marker also accepts `clause-discussion` records. The four identifiers are the organisation, project, contract and note UUIDs.

The `crossclause-retention-directory-3` marker also accepts `archived-project` records. After the state and type, the record contains the organisation UUID, project UUID and UTC project creation time with six fractional digits. Keep the records for all resource types in the same directory. Use matching or newer recovery tooling for the directory version.

The recovery command holds a `.lock` directory until staging finishes. The deletion operator must use the same lock. If a process stopped while holding it, establish that the process has terminated before removing an empty stale lock. Keep the original installation from making further changes during a recovery cut-over.

### Complete a confirmed integrity-run deletion

An organisation owner reviews each result and confirms the request in project settings. Give the Compose operator the request reference shown there and the organisation and project identifiers from the project address. On the Linux operator host, create a private directory on reliable independent storage. This command uses GNU Coreutils for durable journal writes and initialises an empty directory on first use.

```sh
bash scripts/purge-integrity-run.sh /mnt/crossclause-retention ORGANISATION_ID PROJECT_ID REQUEST_ID
```

The command returns `completed` or `cancelled`. It cancels a stale request if the run, confirming owner, retention policy or preservation hold changed. If the operation is interrupted, retry with the same identifiers, journal directory and source installation. The database outcome settles an uncertain commit. Keep the journal available for all archive recoveries. If a failed process left a stale lock, establish that it has terminated and clear its temporary files from `.lock` before removing the lock. Never discard an unresolved pending record to make recovery proceed.

### Complete a confirmed discussion deletion

Use the request reference shown in the discussion retention review. Use the same private journal directory as integrity-run deletion. The operator command upgrades a first-format directory under the journal lock before it records a discussion operation.

```sh
bash scripts/purge-discussion.sh /mnt/crossclause-retention ORGANISATION_ID PROJECT_ID REQUEST_ID
```

The command returns `completed` or `cancelled`. A new reply, changed reaction count, changed retention policy, preservation hold or loss of the confirming owner’s access can cancel the request. After an interrupted operation, repeat the command against the same source installation and journal directory. Use recovery tooling that reads the second journal format.

### Complete a confirmed archived-project deletion

An organisation owner reviews the dependencies and confirms the request after the archive retention period. Give the Compose operator the request reference and the organisation and project identifiers. Use the installation’s existing independent journal directory. The command upgrades it under the journal lock when required.

```sh
bash scripts/purge-project.sh /mnt/crossclause-retention ORGANISATION_ID PROJECT_ID REQUEST_ID
```

The command returns `completed` or `cancelled`. It rechecks the owner, preservation hold, retention period and the dependency counts. Schedule larger deletions during a maintenance window because PostgreSQL blocks writes to the inventory tables while it checks and removes the project. If interrupted, retry with the same identifiers, journal and source installation. Retain the journal when restoring any older copy. [PostgreSQL table locks](https://www.postgresql.org/docs/19/explicit-locking.html#LOCKING-TABLES).

### Check backup expiry after a deletion

Set `CROSSCLAUSE_BACKUP_RETENTION_DAYS` to a whole number from 1 to 36,500 for backups covered by your storage retention policy. The database and installation backup commands record the date at publication. For scheduled backups set the same value in the backup service’s environment file. Set a matching lifecycle on the backup storage.

```sh
CROSSCLAUSE_BACKUP_RETENTION_DAYS=30 bash scripts/backup-database.sh /mnt/crossclause-backups
bash scripts/report-integrity-backup-expiry.sh /mnt/crossclause-backups ORGANISATION_ID PROJECT_ID REQUEST_ID
bash scripts/report-discussion-backup-expiry.sh /mnt/crossclause-backups ORGANISATION_ID PROJECT_ID DISCUSSION_REQUEST_ID
bash scripts/report-project-backup-expiry.sh /mnt/crossclause-backups ORGANISATION_ID PROJECT_ID PROJECT_REQUEST_ID
```

Run the report against the installation where the deletion completed. It reads the selected local archive directory and reports the last scheduled expiry in UTC. `overdue` means the archive is still present after its date. `unknown` means the directory changed during the scan, an archive could not be inspected, or a matching archive has no valid recorded date. `none` means the selected directory holds no matching archive. Retain the independent deletion journal and account for copies on other storage separately.

Pass `--publish` immediately after the request identifier to share the aggregate result with the organisation owner. The completed deletion pages for checks and discussions show the inspection time and reported expiry. For a removed project, open **Completed project deletions** in the organisation workspace. The project report matches the exact project creation time, so it can include a copy taken before archiving. A newer inspection supersedes an older one. The report retains no storage paths or archive contents.

### Schedule a daily backup on Linux

Use the systemd user timer as the same operator who runs Compose. Set the installation directory to the directory containing `compose.yaml` and `.env`. Use separate encrypted backup storage and create the marker while it is mounted. A missing marker fails the job before the backup starts.

```sh
mkdir -p ~/.config/systemd/user ~/.config/crossclause
install -m 644 deploy/systemd/crossclause-backup.service deploy/systemd/crossclause-backup.timer \
  deploy/systemd/crossclause-backup-alert.service ~/.config/systemd/user/
install -m 700 deploy/systemd/backup-alert.sh ~/.config/crossclause/backup-alert.sh
touch /mnt/crossclause-backups/.crossclause-backup-target
```

Set only the paths in `~/.config/crossclause/backup.env`.

```dotenv
CROSSCLAUSE_INSTALL_DIRECTORY=/srv/crossclause
CROSSCLAUSE_BACKUP_DIRECTORY=/mnt/crossclause-backups
```

Start a manual run first and check the archive and journal before enabling the timer.

```sh
systemctl --user daemon-reload
systemctl --user start crossclause-backup.service
journalctl --user -u crossclause-backup.service -n 20
systemctl --user enable --now crossclause-backup.timer
systemctl --user list-timers crossclause-backup.timer
```

The timer runs at 02:15 UTC and catches up one missed backup when it resumes. Keep the operator's login manager active after logout if this host runs unattended. Take an additional manual installation backup before an upgrade and preserve proxy configuration and key material independently. [systemd timer reference](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)

### Receive backup failure alerts

A failed backup starts `crossclause-backup-alert.service`, including when the backup target marker is missing. The alert service logs an error and records the last failure on the operator’s host state storage. The alert creates a directory accessible only to the operator under the user’s XDG state directory. The host state path is independent of the backup destination. The record remains available after later successful backups.

```sh
journalctl --user -u crossclause-backup-alert.service -n 20
cat "${XDG_STATE_HOME:-$HOME/.local/state}/crossclause-backup/last-failure"
```

To connect the alert to host monitoring, install an executable local handler at `~/.config/crossclause/backup-alert-hook` with mode `0700`. It receives three lines on standard input containing the backup unit, UTC failure time and result category. Give the handler any additional configuration it needs using its own protected files. Its output stays outside the journal. If the handler fails, the alert service records a delivery error and keeps the failure record. The alert unit has a 30-second start timeout. [systemd failure dependencies](https://www.freedesktop.org/software/systemd/man/latest/systemd.unit.html#OnFailure=) · [systemd failure metadata](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html#%24MONITOR_SERVICE_RESULT)

### Upgrade rehearsal

Create a separate pre-upgrade directory on mounted, protected backup storage. Stop the web service and integrity worker, keeping PostgreSQL running. Use the same Compose project and environment as the deployed installation.

```sh
docker compose stop web integrity-worker
bash scripts/backup-installation.sh /mnt/crossclause-backups/pre-upgrade
```

Keep the host configuration and keys on their separate protected storage. Restore the archive to an isolated Compose project and compare the recovered image identifiers against `installation-info.txt`. Review schema changes and rehearse migrations on a copy before upgrading. Afterwards test permissions, saving, search and export.

On failure stop writes. Revert images if the old version supports the schema. Otherwise restore the entire pre-migration set to separate volumes, replay deletions, verify hashes and permissions, then switch the proxy. Retain original volumes until verified. Record recovery time and potential data loss window.
