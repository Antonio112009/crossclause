// SPDX-License-Identifier: AGPL-3.0-only
export type StarterQuestion = {
  id: string
  clause: string
  otherClauseTitles?: readonly string[]
  text: string
  reason: string
  material?: true
}

export type StarterTemplate = {
  id: string
  title: string
  version: number
  purpose: string
  parties: string
  assumption: string
  clauses: readonly string[]
  inputs: readonly string[]
  questions: readonly StarterQuestion[]
}
export type StarterReference = Pick<StarterTemplate, "id" | "version">

export const starterJurisdiction = { code: "EW", name: "England and Wales" } as const
export const starterReviewStatus = "Unreviewed structure"

export const starterTemplates: readonly StarterTemplate[] = [
  {
    id: "nda",
    title: "Non-Disclosure Agreement (NDA)",
    version: 1,
    purpose: "Plan the exchange of confidential information during a commercial discussion.",
    parties: "Disclosing party and receiving party",
    assumption: "The parties can identify the information and the purpose for sharing it.",
    clauses: ["Purpose", "Confidential information", "Permitted use and recipients", "Exclusions",
      "Required disclosures", "Return and retention", "Duration and notices"],
    inputs: ["Parties", "Permitted purpose", "Confidentiality period", "Notice contacts"],
    questions: [
      { id: "mutual-disclosure", clause: "Confidential information", material: true,
        text: "Will both parties disclose information?",
        reason: "This determines which party takes on the confidentiality duties for each disclosure." },
      { id: "permitted-access", clause: "Permitted use and recipients", material: true,
        text: "Who needs access to it?",
        reason: "Naming the recipients gives each party a clear basis for granting access." },
      { id: "retained-copies", clause: "Return and retention",
        text: "What should happen to retained copies?",
        reason: "Decide who can keep archival copies and how long the confidentiality duties continue." },
    ],
  },
  {
    id: "msa",
    title: "Master Services Agreement (MSA)",
    version: 1,
    purpose: "Plan the standing terms for a series of service orders.",
    parties: "Customer and service provider",
    assumption: "Individual orders will describe their own scope, fees and delivery dates.",
    clauses: ["Agreement and orders", "Responsibilities", "Fees and expenses", "Intellectual property",
      "Confidential information", "Liability", "Term and exit", "Notices and disputes"],
    inputs: ["Contracting entities", "Order process", "Payment terms", "Term", "Notice contacts"],
    questions: [
      { id: "order-precedence", clause: "Agreement and orders", material: true,
        text: "Which terms can an individual order vary?",
        reason: "This resolves which wording controls if an order and the agreement say different things." },
      { id: "change-authority", clause: "Responsibilities", material: true,
        text: "Who can approve a change?",
        reason: "Name the approvers so each party knows who can change scope, dates or fees." },
      { id: "open-orders", clause: "Term and exit",
        text: "How should open orders be handled on exit?",
        reason: "This determines which deliveries and payments continue when the agreement ends." },
    ],
  },
  {
    id: "sow",
    title: "Statement of Work (SOW)",
    version: 1,
    purpose: "Define a piece of work, how it will be accepted and what it will cost.",
    parties: "Project customer and delivery provider",
    assumption: "A named main agreement supplies the standing terms where one applies.",
    clauses: ["Engagement and main agreement", "Scope and deliverables", "Milestones", "Dependencies",
      "Acceptance", "Fees and payment", "Change control"],
    inputs: ["Main agreement reference", "Deliverables", "Milestone dates", "Fees", "Acceptance contacts"],
    questions: [
      { id: "scope-exclusions", clause: "Scope and deliverables", material: true,
        text: "What is outside scope?",
        reason: "Explicit exclusions give both parties a basis for deciding whether extra work needs a change request." },
      { id: "acceptance-evidence", clause: "Acceptance", material: true,
        text: "What evidence will confirm acceptance?",
        reason: "Acceptance evidence makes it easier to establish when the inspection period ends and any related payment becomes due." },
      { id: "change-authority", clause: "Change control",
        text: "Who decides on changes and extra work?",
        reason: "Name the approvers so an informal request can be distinguished from an agreed change to scope, time or fees." },
    ],
  },
  {
    id: "software-development",
    title: "Software Development Agreement",
    version: 1,
    purpose: "Plan software delivery, acceptance, rights and handover.",
    parties: "Customer and software developer",
    assumption: "The project can distinguish new deliverables from existing and third-party components.",
    clauses: ["Specification", "Delivery milestones", "Customer dependencies", "Testing and acceptance",
      "Fees and changes", "Source code and intellectual property", "Support and handover", "Exit"],
    inputs: ["Specification", "Milestones", "Acceptance tests", "Payment schedule", "Existing and third-party components"],
    questions: [
      { id: "testing-resources", clause: "Customer dependencies",
        text: "Who supplies hosting and test data?",
        reason: "Identify who provides the test environment and what happens if test access is late." },
      { id: "handover-rights", clause: "Source code and intellectual property", material: true,
        text: "Which rights should transfer at handover?",
        reason: "The answer determines what the customer can use, modify and pass to another supplier." },
      { id: "post-acceptance-support", clause: "Support and handover", material: true,
        text: "What maintenance is expected after acceptance?",
        reason: "Specify how defects and new requests are handled once ordinary delivery and acceptance are complete." },
    ],
  },
  {
    id: "consultancy",
    title: "Consultancy Agreement",
    version: 1,
    purpose: "Define a consulting engagement and its commercial boundaries.",
    parties: "Client and consultant",
    assumption: "The work, reporting relationship and practical arrangements can be described separately.",
    clauses: ["Engagement and scope", "Time and availability", "Client cooperation", "Fees and expenses",
      "Confidentiality and work product", "Conflicts and subcontracting", "Term and handover"],
    inputs: ["Scope", "Project dates", "Fee basis", "Expense process", "Client contact"],
    questions: [
      { id: "expected-outputs", clause: "Engagement and scope", material: true,
        text: "What outputs are expected?",
        reason: "Explicit outputs help both parties tell whether the agreed services have been delivered." },
      { id: "expense-authority", clause: "Fees and expenses",
        text: "Which expenses need prior approval?",
        reason: "Define who can approve an expense and the evidence required before reimbursement." },
      { id: "substitution", clause: "Conflicts and subcontracting", material: true,
        text: "Can a substitute or subcontractor assist?",
        reason: "This determines whether a substitute can work on the engagement and whose approval is needed." },
    ],
  },
  {
    id: "maintenance-support",
    title: "Maintenance and Support Agreement",
    version: 1,
    purpose: "Plan support for specified systems and agree how incidents are handled.",
    parties: "Customer and support provider",
    assumption: "Covered systems, support hours and service measurement are defined.",
    clauses: ["Covered systems", "Service hours and requests", "Incident priorities", "Service measures",
      "Changes and exclusions", "Fees", "Escalation and exit"],
    inputs: ["System inventory", "Support hours", "Priority definitions", "Target times", "Escalation contacts"],
    questions: [
      { id: "service-clock", clause: "Service measures", material: true,
        text: "When does each service clock start or pause?",
        reason: "Starting and pausing events determine how response and resolution times are measured." },
      { id: "planned-maintenance", clause: "Changes and exclusions",
        text: "Who manages planned maintenance?",
        reason: "Specify who schedules downtime and how it affects service measurements." },
      { id: "transition-support", clause: "Escalation and exit", material: true,
        text: "What support continues during transition?",
        reason: "This sets expectations for handover work and its charges when ongoing support ends." },
    ],
  },
  {
    id: "data-processing",
    title: "Data Processing Agreement",
    version: 1,
    purpose: "Plan the parties' data-processing arrangements for a service.",
    parties: "Controller and processor",
    assumption: "The parties have identified their actual roles and the processing activities in scope.",
    clauses: ["Parties and processing schedule", "Instructions and duration", "Security arrangements",
      "Subprocessors and transfers", "Assistance and incidents", "Audit and evidence", "Return or deletion"],
    inputs: ["Processing purposes", "Data and individuals in scope", "Locations", "Subprocessors", "Security contacts"],
    questions: [
      { id: "instructions", clause: "Instructions and duration",
        text: "Which party issues instructions?",
        reason: "Both parties need a clear contact and a record of what instructions were given." },
      { id: "processing-locations", clause: "Subprocessors and transfers", material: true,
        text: "Where will the data be handled?",
        reason: "Identify the locations and service providers that the processing arrangements need to cover." },
      { id: "return-and-deletion", clause: "Return or deletion", material: true,
        text: "How should incidents and end-of-service deletion be coordinated?",
        reason: "Decide who coordinates final deletion and how to confirm that the agreed steps are complete." },
    ],
  },
  {
    id: "ip-assignment",
    title: "Intellectual Property Assignment",
    version: 1,
    purpose: "Identify the intellectual property and scope of a proposed transfer.",
    parties: "Assignor and assignee",
    assumption: "The rights, owners and any restrictions can be identified before drafting.",
    clauses: ["Identified rights and materials", "Scope and timing of transfer", "Reserved rights",
      "Payment", "Third-party interests", "Delivery and further steps", "Notices"],
    inputs: ["Rights and asset list", "Current ownership", "Effective date", "Consideration", "Delivery materials"],
    questions: [
      { id: "contributors", clause: "Identified rights and materials", material: true,
        text: "Who contributed to the work?",
        reason: "An identified contributor helps the parties trace the ownership and scope of each work." },
      { id: "third-party-licences", clause: "Third-party interests", material: true,
        text: "Which materials need a separate licence?",
        reason: "List excluded or separately licensed material so the recipient knows what rights it can use." },
      { id: "registrations", clause: "Delivery and further steps",
        text: "Are there registrations or records to update?",
        reason: "Allocate responsibility and timing for any records that need to be updated." },
    ],
  },
  {
    id: "saas",
    title: "SaaS Agreement",
    version: 1,
    purpose: "Plan access to a hosted service and the subscription relationship.",
    parties: "Service provider and subscriber",
    assumption: "The service plan, authorised users and data-handling arrangements are identifiable.",
    clauses: ["Service and authorised use", "Subscription and fees", "Support and availability",
      "Customer data and security", "Intellectual property", "Renewal and suspension", "Exit and data return"],
    inputs: ["Service plan", "User limits", "Billing interval", "Renewal date", "Data exit requirements"],
    questions: [
      { id: "usage-metrics", clause: "Subscription and fees",
        text: "How will usage be measured?",
        reason: "An agreed measure determines whether usage stays within the plan or generates extra fees." },
      { id: "renewal-changes", clause: "Renewal and suspension", material: true,
        text: "When can terms or fees change?",
        reason: "This decides how much notice each party has before revised pricing or terms take effect." },
      { id: "data-export", clause: "Exit and data return", material: true,
        text: "How can the subscriber retrieve its data on exit?",
        reason: "Specify the export format and period so the subscriber can plan the transfer." },
    ],
  },
  {
    id: "licence",
    title: "Licence Agreement",
    version: 1,
    purpose: "Plan permission to use identified material or rights.",
    parties: "Licensor and licensee",
    assumption: "The material and the scope of permitted use are identifiable.",
    clauses: ["Licensed material", "Permitted use", "Territory and duration", "Restrictions and sublicensing",
      "Fees and reporting", "Ownership and notices", "End of licence"],
    inputs: ["Licensed material", "Permitted uses", "Territory", "Duration", "Payment or royalty basis"],
    questions: [
      { id: "exclusive-use", clause: "Licensed material", material: true,
        text: "Is the permission exclusive?",
        reason: "The answer determines whether the licensor can grant overlapping permission to another party." },
      { id: "third-party-use", clause: "Restrictions and sublicensing", material: true,
        text: "Who else can use the material?",
        reason: "Identify permitted affiliates, subcontractors and other users before drafting access limits." },
      { id: "continued-use", clause: "End of licence",
        text: "What use can continue after termination?",
        reason: "This determines whether copies, work in progress or supplied products may continue to be used." },
    ],
  },
  {
    id: "amendment",
    title: "Contract Amendment",
    version: 1,
    purpose: "Record specific agreed changes to an earlier contract.",
    parties: "Parties to the original agreement",
    assumption: "The original agreement and any intervening amendments can be identified.",
    clauses: ["Original agreement", "Effective date", "Changed provisions", "Order of precedence",
      "Continuing terms", "Execution"],
    inputs: ["Original agreement and parties", "Earlier amendments", "Changed provisions", "Effective date"],
    questions: [
      { id: "replacement-text", clause: "Changed provisions", material: true,
        text: "Which text is replaced and which text is added?",
        reason: "Precise anchors distinguish complete replacements from additions and reduce overlap with existing terms." },
      { id: "retroactive-date", clause: "Effective date", material: true,
        text: "Do any changes apply from an earlier date?",
        reason: "The effective date determines which earlier deliveries, invoices or events the changes cover." },
      { id: "related-schedules", clause: "Order of precedence",
        text: "Which related schedules need attention?",
        reason: "Review linked schedules that might still refer to the wording or obligations being changed." },
    ],
  },
  {
    id: "termination",
    title: "Termination Agreement",
    version: 1,
    purpose: "Plan the orderly end of a contractual relationship.",
    parties: "Existing counterparties",
    assumption: "The parties can identify the agreement and the outstanding matters to settle.",
    clauses: ["Agreement and termination date", "Outstanding work and payments", "Property and data",
      "Transition", "Continuing obligations", "Settlement or reserved matters", "Execution"],
    inputs: ["Original agreement", "Termination date", "Outstanding obligations", "Transition contacts", "Payment balances"],
    questions: [
      { id: "remaining-payments", clause: "Outstanding work and payments", material: true,
        text: "What remains due at the end date?",
        reason: "Document what is already due and which work or evidence is needed before a final payment." },
      { id: "return-of-property", clause: "Property and data",
        text: "What records or property must be returned?",
        reason: "Agree who will return each item, in which format and by when." },
      { id: "open-matters", clause: "Settlement or reserved matters", material: true,
        text: "Which matters remain open after termination?",
        reason: "Identify the issues each party means to settle or keep open after termination." },
    ],
  },
]

export function findStarterTemplate(value: unknown) {
  return typeof value === "string" ? starterTemplates.find(template => template.id === value) : undefined
}

export function findStarterVersion(id: string | null, version: number | null) {
  const starter = findStarterTemplate(id)
  return starter && starter.version === version ? starter : undefined
}
