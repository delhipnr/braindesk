// Personal view definitions: validation, and running one over rows the viewer may already see.
import { overdue, type Item } from "./work";

export type Field = { key: string; label: string; type: string; options: string[]; hidden: boolean };
export type Filter = { field: string; op: "eq" | "neq" | "in" | "empty" | "not_empty" | "contains"; value?: string | string[] };
export type Definition = {
  layout: "table" | "board"; columns: string[]; filters: Filter[]; groupBy: string | null;
  sort: { field: string; dir: "asc" | "desc" } | null; highlight: Filter[];
};
export type Change = { name: string; definition: Definition; addFields: Omit<Field, "hidden">[] };

export const BUILT_IN = ["title", "kind", "source", "status", "owner", "next_action", "due_at", "site", "device", "impact", "overdue"];
const OPS = ["eq", "neq", "in", "empty", "not_empty", "contains"];
export const DEFAULT: Definition = { layout: "table", columns: ["title", "owner", "next_action", "due_at"], filters: [{ field: "status", op: "eq", value: "open" }], groupBy: null, sort: null, highlight: [] };

function fail(message: string): never { throw new Error(message); }
const only = (o: object, keys: string[], where: string) => {
  const extra = Object.keys(o).find((k) => !keys.includes(k));
  if (extra) fail(`Unknown property "${extra}" in ${where}`);
};

export function parseChange(json: string, fields: Field[]): Change {
  let raw;
  try { raw = JSON.parse(json.replace(/^\s*```(json)?|```\s*$/g, "")); } catch { fail("That is not valid JSON"); }
  if (!raw || typeof raw !== "object") fail("Expected a JSON object");
  only(raw, ["name", "definition", "addFields"], "change");
  const addFields = raw.addFields ?? [];
  if (!Array.isArray(addFields) || addFields.length > 10) fail("addFields must be a short list");
  for (const f of addFields) {
    only(f, ["key", "label", "type", "options"], "field");
    if (!/^[a-z][a-z0-9_]{1,30}$/.test(f.key) || BUILT_IN.includes(f.key)) fail(`Invalid field key "${f.key}"`);
    if (typeof f.label !== "string" || !f.label.trim() || !["text", "number", "date", "select"].includes(f.type)) fail(`Invalid field "${f.key}"`);
    f.options ??= [];
    if (!Array.isArray(f.options) || f.options.some((o: unknown) => typeof o !== "string")) fail(`Invalid options for "${f.key}"`);
    const existing = fields.find((e) => e.key === f.key);
    if (existing && existing.type !== f.type) fail(`Field "${f.key}" already exists with another type`);
  }
  const known = new Set([...BUILT_IN, ...fields.map((f) => `custom.${f.key}`), ...addFields.map((f: Field) => `custom.${f.key}`)]);
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 60) : "";
  if (!name) fail("name is required");
  const d = { ...DEFAULT, filters: [], ...raw.definition };
  only(d, Object.keys(DEFAULT), "definition");
  const field = (f: unknown) => (typeof f === "string" && known.has(f) ? f : fail(`Unknown field "${f}"`));
  if (!["table", "board"].includes(d.layout)) fail("layout must be table or board");
  if (!Array.isArray(d.columns) || !d.columns.length) fail("columns must be a non-empty list");
  d.columns.forEach(field);
  if (d.groupBy !== null) field(d.groupBy);
  if (d.sort !== null) { field(d.sort.field); if (!["asc", "desc"].includes(d.sort.dir)) fail("sort.dir must be asc or desc"); }
  for (const list of [d.filters, d.highlight]) {
    if (!Array.isArray(list)) fail("filters and highlight must be lists");
    for (const f of list) {
      only(f, ["field", "op", "value"], "filter");
      field(f.field);
      if (!OPS.includes(f.op)) fail(`Unknown operation "${f.op}"`);
      const values = f.op === "in" ? f.value : ["eq", "neq", "contains"].includes(f.op) ? [f.value] : [];
      if (!Array.isArray(values) || values.some((v) => typeof v !== "string")) fail(`Filter on ${f.field} needs text values`);
    }
  }
  return { name, definition: d, addFields };
}

export function valueOf(item: Item, field: string): string {
  if (field.startsWith("custom.")) return item.custom[field.slice(7)] ?? "";
  if (field === "overdue") return overdue(item) ? "yes" : "no";
  if (field === "due_at") return item.due_at?.toISOString() ?? "";
  return String(item[field as keyof Item] ?? "");
}
export function show(item: Item, field: string): string {
  if (field === "due_at") return item.due_at?.toLocaleString() ?? "";
  return valueOf(item, field) || (field === "owner" ? "Unassigned" : "");
}
const test = (item: Item, f: Filter) => {
  const v = valueOf(item, f.field);
  if (f.op === "empty") return !v;
  if (f.op === "not_empty") return !!v;
  if (f.op === "in") return (f.value as string[]).includes(v);
  if (f.op === "contains") return v.toLowerCase().includes(String(f.value).toLowerCase());
  return (v === f.value) === (f.op === "eq");
};

export function run(items: Item[], d: Definition) {
  const rows = items.filter((i) => d.filters.every((f) => test(i, f)));
  if (d.sort) rows.sort((a, b) => valueOf(a, d.sort!.field).localeCompare(valueOf(b, d.sort!.field), undefined, { numeric: true }) * (d.sort!.dir === "asc" ? 1 : -1));
  const groups = new Map<string, Item[]>();
  for (const item of rows) {
    const key = d.groupBy ? show(item, d.groupBy) || "(blank)" : "";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return { count: rows.length, groups: [...groups], marked: (i: Item) => d.highlight.length > 0 && d.highlight.every((f) => test(i, f)) };
}

export function claudePrompt(name: string, definition: Definition, fields: Field[]) {
  return `You are changing a saved view in BrainDesk. Reply with ONLY one JSON object, no other text:
{"name": string, "definition": {"layout":"table"|"board","columns":[field],"filters":[filter],"groupBy":field|null,"sort":{"field":field,"dir":"asc"|"desc"}|null,"highlight":[filter]}, "addFields":[{"key":string,"label":string,"type":"text"|"number"|"date"|"select","options":[string]}]}
filter = {"field":field,"op":"eq"|"neq"|"in"|"empty"|"not_empty"|"contains","value":string or [string] for "in"}
All filters must match (AND). All highlight conditions must match to highlight a row.
Fields: ${[...BUILT_IN, ...fields.filter((f) => !f.hidden).map((f) => `custom.${f.key}`)].join(", ")}
Values: kind = observation|task|process_gap|damage. status = open|resolved. source = capture|follow-up|lifecycle|discovery (lifecycle tasks are source in ["lifecycle","discovery"]). overdue = yes|no. Unassigned = owner "empty".

Current view:
${JSON.stringify({ name, definition }, null, 2)}

My request:
`;
}
