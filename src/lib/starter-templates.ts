// SPDX-License-Identifier: AGPL-3.0-only
export type StarterTemplate = {
  id: string
  title: string
  version: number
  purpose: string
  parties: string
  assumption: string
  clauses: readonly string[]
  inputs: readonly string[]
  questions: readonly string[]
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
    questions: ["Will both parties disclose information?", "Who needs access to it?", "What should happen to retained copies?"],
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
    questions: ["Which terms can an individual order vary?", "Who can approve a change?", "How should open orders be handled on exit?"],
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
    questions: ["What is outside scope?", "What evidence will confirm acceptance?", "Who decides on changes and extra work?"],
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
    questions: ["Who supplies hosting and test data?", "Which rights should transfer at handover?", "What maintenance is expected after acceptance?"],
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
    questions: ["What outputs are expected?", "Which expenses need prior approval?", "Can a substitute or subcontractor assist?"],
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
    questions: ["When does each service clock start or pause?", "Who manages planned maintenance?", "What support continues during transition?"],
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
    questions: ["Which party issues instructions?", "Where will the data be handled?", "How should incidents and end-of-service deletion be coordinated?"],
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
    questions: ["Who contributed to the work?", "Which materials need a separate licence?", "Are there registrations or records to update?"],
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
    questions: ["How will usage be measured?", "When can terms or fees change?", "How can the subscriber retrieve its data on exit?"],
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
    questions: ["Is the permission exclusive?", "Who else can use the material?", "What use can continue after termination?"],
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
    questions: ["Which text is replaced and which text is added?", "Do any changes apply from an earlier date?", "Which related schedules need attention?"],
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
    questions: ["What remains due at the end date?", "What records or property must be returned?", "Which matters remain open after termination?"],
  },
]

export function findStarterTemplate(value: unknown) {
  return typeof value === "string" ? starterTemplates.find(template => template.id === value) : undefined
}
