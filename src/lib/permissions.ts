/**
 * Role → permission matrix. Shared by server (enforcement) and client
 * (hiding controls a user cannot use). The database enforces company and
 * confidentiality scoping on top of this with row-level security.
 */
export const ROLES = [
  "ceo",
  "admin",
  "manager",
  "compliance",
  "investor_relations",
  "web_editor",
  "finance",
  "staff",
  "investor",
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  ceo: "Chief Executive",
  admin: "System administrator",
  manager: "Department head",
  compliance: "Compliance officer",
  investor_relations: "Investor relations",
  web_editor: "Website editor",
  finance: "Finance",
  staff: "Staff",
  investor: "Investor",
};

export const ROLE_HINT: Record<Role, string> = {
  ceo: "Sees everything, approves, receives WhatsApp alerts",
  admin: "Manages people, settings and security",
  manager: "Runs a department's deadlines, receives the first escalation",
  compliance: "Logs government letters, leases and filings",
  investor_relations: "Works investor and buyer leads, shares the data room",
  web_editor: "Edits and publishes website content",
  finance: "Bank balances, investor money and project accounts",
  staff: "Sees and completes the tasks assigned to them",
  investor: "Outside investor: sees only their own money and the projects they are in",
};

export type Permission =
  | "dashboard.view"
  | "tasks.view_all"
  | "tasks.manage"
  | "correspondence.view"
  | "correspondence.manage"
  | "leads.view"
  | "leads.manage"
  | "leases.view"
  | "leases.manage"
  | "vault.view"
  | "vault.manage"
  | "website.manage"
  | "approvals.decide"
  | "team.manage"
  | "audit.view"
  | "settings.manage"
  | "projects.view"
  | "projects.manage"
  | "finance.view"
  | "finance.manage"
  | "tasks.own"
  | "portal.view";

const ALL: Permission[] = [
  "dashboard.view", "tasks.view_all", "tasks.manage", "correspondence.view", "correspondence.manage",
  "leads.view", "leads.manage", "leases.view", "leases.manage", "vault.view", "vault.manage",
  "website.manage", "approvals.decide", "team.manage", "audit.view", "settings.manage",
  "projects.view", "projects.manage", "finance.view", "finance.manage", "tasks.own",
];

const MATRIX: Record<Role, Permission[]> = {
  ceo: ALL,
  admin: ALL,
  manager: [
    "dashboard.view", "tasks.view_all", "tasks.manage", "correspondence.view", "correspondence.manage",
    "leads.view", "leases.view", "vault.view", "vault.manage", "projects.view", "projects.manage", "tasks.own",
  ],
  compliance: [
    "dashboard.view", "tasks.view_all", "tasks.manage", "correspondence.view", "correspondence.manage",
    "leases.view", "leases.manage", "vault.view", "vault.manage", "projects.view", "tasks.own",
  ],
  investor_relations: ["dashboard.view", "leads.view", "leads.manage", "vault.view", "leases.view", "website.manage", "tasks.own"],
  web_editor: ["website.manage", "vault.view", "tasks.own"],
  finance: ["dashboard.view", "vault.view", "leases.view", "projects.view", "projects.manage", "finance.view", "finance.manage", "tasks.own"],
  staff: ["vault.view", "tasks.own"],
  // Outside investors: their own portal, nothing of the company's internals.
  investor: ["portal.view"],
};

export function can(role: Role, permission: Permission): boolean {
  return MATRIX[role]?.includes(permission) ?? false;
}
