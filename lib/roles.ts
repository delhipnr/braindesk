export const ROLES = {
  root: "Root",
  administrator: "Administrator",
  standard: "Standard User",
  auditor: "Auditor",
  readonly: "Read Only",
} as const;
export type Role = keyof typeof ROLES;

// The only place that says who may do what. Root can do everything an Administrator can, plus add Administrators.
export const PERMISSIONS = {
  "users.manage": ["root", "administrator"],
  "admins.manage": ["root"],
  "audit.read": ["root", "administrator", "auditor"],
  "work.write": ["root", "administrator", "standard"],
  "sites.manage": ["root", "administrator"],
  "lifecycle.manage": ["root", "administrator"],
  "settings.manage": ["root", "administrator"],
  "integrations.manage": ["root", "administrator"],
} satisfies Record<string, Role[]>;
export type Action = keyof typeof PERMISSIONS;

export const can = (role: Role, action: Action) => (PERMISSIONS[action] as Role[]).includes(role);
export const isPrivileged = (role: string) => role === "root" || role === "administrator";

export function roleSentence(role: Role): string {
  return {
    root: "You are the Root user",
    administrator: "You are an Administrator",
    standard: "You are a Standard User",
    auditor: "You are an Auditor",
    readonly: "You are a Read Only user",
  }[role];
}
