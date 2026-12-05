// Link direction and model choices for the site diagram.
export const DIRECTIONS = {
  north: { label: "North: cloud, MPLS, internet", color: "#0a6ed1" },
  south: { label: "South: LAN, data center, hosting", color: "#107e3e" },
  east: { label: "East: redundancy / peer", color: "#e9730c" },
  west: { label: "West: redundancy / peer", color: "#8b47d7" },
} as const;
export type Direction = keyof typeof DIRECTIONS;

const CLOUDS = ["MPLS", "Internet / Cloud", "Cloud"];
const LAN = ["PC", "IP phone", "Server", "Printer", "Wireless AP", "UPS"];

// A first guess when two shapes are connected; the user can change it.
export function guessDirection(a: { kind: string; x: number }, b: { kind: string; x: number }): Direction {
  if (CLOUDS.includes(a.kind) || CLOUDS.includes(b.kind)) return "north";
  if (LAN.includes(a.kind) || LAN.includes(b.kind)) return "south";
  if (a.kind === b.kind) return b.x >= a.x ? "east" : "west";
  return "south";
}

const VENDORS: [RegExp, string[]][] = [
  [/juniper|virtual chassis/i, ["Juniper"]], [/cisco/i, ["Cisco"]], [/arista/i, ["Arista"]], [/velocloud/i, ["VMware / Broadcom"]],
  [/printer/i, ["HP", "Xerox"]], [/^ups$/i, ["APC", "Eaton"]], [/f5/i, ["F5"]], [/infoblox/i, ["Infoblox"]], [/avi/i, ["VMware / Broadcom"]],
];
export const vendorsFor = (kind: string) => VENDORS.find(([pattern]) => pattern.test(kind))?.[1];
