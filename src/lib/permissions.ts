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
};

export const ROLE_HINT: Record<Role, string> = {
  ceo: "Sees everything, approves, receives WhatsApp alerts",
  admin: "Manages people, settings and security",
  manager: "Runs a department's deadlines, receives the first escalation",
  compliance: "Logs government letters, leases and filings",
  investor_relations: "Works investor and buyer leads, shares the data room",
  web_editor: "Edits and publishes website content",
  finance: "Finance records and approvals (Phase 2)",
  staff: "Sees and completes the tasks assigned to them",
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
  | "projects.manage";

const ALL: Permission[] = [
  "dashboard.view", "tasks.view_all", "tasks.manage", "correspondence.view", "correspondence.manage",
  "leads.view", "leads.manage", "leases.view", "leases.manage", "vault.view", "vault.manage",
  "website.manage", "approvals.decide", "team.manage", "audit.view", "settings.manage",
  "projects.view", "projects.manage",
];

const MATRIX: Record<Role, Permission[]> = {
  ceo: ALL,
  admin: ALL,
  manager: [
    "dashboard.view", "tasks.view_all", "tasks.manage", "correspondence.view", "correspondence.manage",
    "leads.view", "leases.view", "vault.view", "vault.manage", "projects.view", "projects.manage",
  ],
  compliance: [
    "dashboard.view", "tasks.view_all", "tasks.manage", "correspondence.view", "correspondence.manage",
    "leases.view", "leases.manage", "vault.view", "vault.manage", "projects.view",
  ],
  investor_relations: ["dashboard.view", "leads.view", "leads.manage", "vault.view", "leases.view", "website.manage"],
  web_editor: ["website.manage", "vault.view"],
  finance: ["dashboard.view", "vault.view", "leases.view", "projects.view", "projects.manage"],
  staff: ["vault.view"],
};

export function can(role: Role, permission: Permission): boolean {
  return MATRIX[role]?.includes(permission) ?? false;
}
