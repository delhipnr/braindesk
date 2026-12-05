export type Node = { id: number; type: string; parent_id: number | null; name: string; code: string | null; city: string | null; state: string | null };

export function descendants(all: Node[], id: number): Node[] {
  return all.filter((n) => n.parent_id === id).flatMap((n) => [n, ...descendants(all, n.id)]);
}
export function sitesUnder(all: Node[], id: number | null): Node[] {
  const list = id === null ? all : [...all.filter((n) => n.id === id), ...descendants(all, id)];
  return list.filter((n) => n.type === "site");
}
export function path(all: Node[], id: number): Node[] {
  const node = all.find((n) => n.id === id);
  return node ? [...(node.parent_id ? path(all, node.parent_id) : []), node] : [];
}
// Depth-first list. A restricted user only sees branches that lead to an allowed site.
export function tree(all: Node[], allowed: Set<number>, parent: number | null = null, depth = 0): (Node & { depth: number })[] {
  const total = all.filter((n) => n.type === "site").length;
  return all.filter((n) => n.parent_id === parent && (allowed.size === total || sitesUnder(all, n.id).some((s) => allowed.has(s.id))))
    .flatMap((n) => [{ ...n, depth }, ...tree(all, allowed, n.id, depth + 1)]);
}
