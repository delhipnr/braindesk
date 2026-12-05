export const ROLES = {
  administrator: "Administrator",
  standard: "Standard User",
  auditor: "Auditor",
  readonly: "Read Only",
} as const;
export type Role = keyof typeof ROLES;

// The only place that says who may do what. Add actions here as sections arrive.
export const PERMISSIONS = {
  "users.manage": ["administrator"],
  "audit.read": ["administrator", "auditor"],
  "work.write": ["administrator", "standard"],
  "sites.manage": ["administrator"],
  "lifecycle.manage": ["administrator"],
} satisfies Record<string, Role[]>;
export type Action = keyof typeof PERMISSIONS;

export const can = (role: Role, action: Action) => (PERMISSIONS[action] as Role[]).includes(role);

export function roleSentence(role: Role): string {
  return {
    administrator: "You are an Administrator",
    standard: "You are a Standard User",
    auditor: "You are an Auditor",
    readonly: "You are a Read Only user",
  }[role];
}
