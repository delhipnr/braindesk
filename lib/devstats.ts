// Turns pasted command output into something to draw. Nothing here talks to a device.
export type Unit = { id: string; role: string; state: string; ok: boolean; detail: string };
export type Port = { member: string; name: string; state: string; ok: boolean; speed: string };
export type Parsed = { units: Unit[]; ports: Port[]; facts: [string, string][]; lines: string[] };

export function commandsFor(kind: string): string[] {
  if (/juniper|virtual chassis/i.test(kind)) return ["show virtual-chassis", "show virtual-chassis vc-port", "show interfaces terse", "show chassis alarms"];
  if (/cisco/i.test(kind)) return ["show switch", "show interfaces status", "show version"];
  return ["status"];
}

export function parse(command: string, output: string): Parsed {
  const result: Parsed = { units: [], ports: [], facts: [], lines: [] };
  let member = "";
  for (const line of output.split(/\r?\n/)) {
    let m: RegExpMatchArray | null;
    if (command === "show virtual-chassis") {
      // 0 (FPC 0)  Prsnt  PE3714100000 ex4300-48t  129  Master*  ...
      if ((m = line.match(/^\s*(\d+)\s+\(FPC\s*\d+\)\s+(\S+)\s+(\S+)\s+(\S+)(?:\s+\d+)?\s+(Master|Backup|Linecard)/)))
        result.units.push({ id: m[1], state: m[2], ok: m[2] === "Prsnt", role: m[5], detail: `${m[4]} · ${m[3]}` });
    } else if (command === "show virtual-chassis vc-port") {
      if ((m = line.match(/^\s*fpc(\d+):/))) member = m[1];
      else if ((m = line.match(/^\s*(\S*\/\S+|vcp-\S+)\s+(?:Configured|Dedicated|Auto-Configured)\s+(?:-?\d+\s+)?(Up|Down|Absent|Disabled)(?:\s+(\d+))?/i)))
        result.ports.push({ member, name: m[1], state: m[2], ok: m[2].toLowerCase() === "up", speed: m[3] ?? "" });
    } else if (command === "show switch") {
      // *1  Active  0011.2233.4455  15  V02  Ready
      if ((m = line.match(/^\s*\*?\s*(\d+)\s+(Active|Standby|Member|Master)\s+([0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4})\s+\d+\s+(?:\S+\s+)??(Ready|Removed|Provisioned|Initializing|Version Mismatch)\s*$/i)))
        result.units.push({ id: m[1], role: m[2], state: m[4], ok: m[4] === "Ready", detail: m[3] });
    } else if (command === "show interfaces terse") {
      if ((m = line.match(/^(\S+)\s+(up|down)\s+(up|down)/)) && !m[1].includes("."))
        result.ports.push({ member: "", name: m[1], state: m[3], ok: m[3] === "up", speed: "" });
    } else if (command === "show interfaces status") {
      if ((m = line.match(/^(\S+\d)\s.*?\b(connected|notconnect|disabled|err-disabled)\b/)))
        result.ports.push({ member: "", name: m[1], state: m[2], ok: m[2] === "connected", speed: "" });
    } else if ((m = line.match(/^\s*([^:]{2,30}):\s*(\S.*)$/))) result.facts.push([m[1].trim(), m[2].trim()]);
  }
  if (!result.units.length && !result.ports.length && !result.facts.length)
    result.lines = output.split(/\r?\n/).filter((l) => l.trim()).slice(0, 12);
  return result;
}
