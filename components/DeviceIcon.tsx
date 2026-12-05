// Original isometric drawings (not vendor artwork). Each fits a 100 x 70 area.
const shade = (hex: string, by: number) =>
  "#" + [1, 3, 5].map((i) => Math.max(0, Math.min(255, parseInt(hex.slice(i, i + 2), 16) + by)).toString(16).padStart(2, "0")).join("");

// A 3D box: front face at (x, y) sized w x h, receding by d.
function Box({ x, y, w, h, d, color }: { x: number; y: number; w: number; h: number; d: number; color: string }) {
  return (
    <g stroke={shade(color, -70)} strokeWidth={0.8} strokeLinejoin="round">
      <path d={`M${x} ${y}l${d} ${-d / 2}h${w}l${-d} ${d / 2}z`} fill={shade(color, 55)} />
      <path d={`M${x + w} ${y}l${d} ${-d / 2}v${h}l${-d} ${d / 2}z`} fill={shade(color, -40)} />
      <rect x={x} y={y} width={w} height={h} fill={color} />
    </g>
  );
}
const ports = (x: number, y: number, count: number) =>
  Array.from({ length: count }, (_, i) => <rect key={i} x={x + i * 7} y={y} width={5} height={4} fill="#111c" />);
const led = (x: number, y: number) => <circle cx={x} cy={y} r={2} fill="#4ade80" />;
const mark = (text: string, x: number, y: number, size = 9) =>
  <text x={x} y={y} textAnchor="middle" fontSize={size} fontWeight={700} fill="#fff">{text}</text>;

function Cloud({ color, text }: { color: string; text: string }) {
  const shape = "M24 58C8 58 6 38 21 35C18 18 40 12 48 22C55 6 82 10 81 29C98 27 100 58 78 58Z";
  return (
    <g>
      <path d={shape} transform="translate(3 4)" fill={shade(color, -60)} />
      <path d={shape} fill={color} stroke={shade(color, -60)} />
      {mark(text, 50, 46, 11)}
    </g>
  );
}

const flat: Record<string, [string, string]> = { // 1U boxes: colour, front text
  "Cisco switch": ["#0b7fab", "CISCO"], "Juniper switch": ["#3f7d3a", "JUNIPER"], "VeloCloud SD-WAN edge": ["#5b4bb7", "SD-WAN"],
  "Arista switch": ["#1d5fa7", "ARISTA"], "Arista SD-WAN edge": ["#1d5fa7", "SD-WAN"],
  "F5 load balancer": ["#b3202a", "F5 LB"], "Broadcom Avi controller": ["#a8321f", "AVI"], Infoblox: ["#2e8b57", "DNS/DHCP"], Other: ["#64748b", ""],
};

export default function DeviceIcon({ kind }: { kind: string }) {
  if (kind === "Internet / Cloud") return <Cloud color="#3b82f6" text="Internet" />;
  if (kind === "MPLS") return <Cloud color="#7c3aed" text="MPLS" />;
  if (kind === "Cloud") return <Cloud color="#64748b" text="Cloud" />;
  if (kind === "Cisco router" || kind === "Juniper router" || kind === "Router") {
    const color = kind === "Juniper router" ? "#3f7d3a" : "#0b7fab";
    return (
      <g stroke={shade(color, -70)}>
        <path d="M12 26v20c0 9 17 16 38 16s38-7 38-16V26" fill={color} />
        <ellipse cx={50} cy={26} rx={38} ry={16} fill={shade(color, 50)} />
        <path d="M28 26h16m-5-4l5 4-5 4M72 26H56m5-4l-5 4 5 4M50 13v9m-4-4l4 4 4-4M50 39v-9m-4 4l4-4 4 4" stroke="#fff" strokeWidth={2} fill="none" />
        {mark(kind.split(" ")[0].toUpperCase(), 50, 55)}
      </g>
    );
  }
  if (kind === "Virtual chassis") return (
    <g>{[40, 24, 8].map((y) => <g key={y}><Box x={8} y={y + 8} w={72} h={13} d={12} color="#3f7d3a" />{ports(14, y + 12, 7)}{led(73, y + 14)}</g>)}</g>
  );
  if (kind === "Firewall") return (
    <g>
      <Box x={14} y={18} w={62} h={46} d={14} color="#c2410c" />
      <path d="M14 30h62M14 41h62M14 52h62M34 18v12M58 18v12M24 30v11M46 30v11M66 30v11M34 41v11M58 41v11M24 52v12M46 52v12M66 52v12" stroke="#fde7d8" strokeWidth={1} />
    </g>
  );
  if (kind === "UPS") return (
    <g><Box x={30} y={14} w={32} h={52} d={16} color="#374151" /><rect x={35} y={20} width={22} height={11} fill="#a7f3d0" />
      <path d="M48 36l-8 13h6l-3 11 11-15h-6l4-9z" fill="#facc15" /></g>
  );
  if (kind === "Printer") return (
    <g><path d="M32 8h36l-4 22H28z" fill="#fff" stroke="#64748b" /><Box x={14} y={30} w={64} h={26} d={14} color="#94a3b8" />
      <path d="M26 50h40l5 16H21z" fill="#f8fafc" stroke="#64748b" />{led(70, 38)}</g>
  );
  if (kind === "Server") return (
    <g><Box x={28} y={10} w={34} h={56} d={18} color="#475569" />
      {[16, 28, 40].map((y) => <g key={y}><rect x={32} y={y} width={26} height={8} fill="#1e293b" />{led(54, y + 4)}</g>)}</g>
  );
  if (kind === "Wireless AP") return (
    <g><ellipse cx={50} cy={54} rx={32} ry={12} fill="#cbd5e1" stroke="#475569" /><ellipse cx={50} cy={49} rx={32} ry={12} fill="#f1f5f9" stroke="#475569" />
      {led(50, 49)}<path d="M36 30q14-14 28 0M42 36q8-8 16 0" fill="none" stroke="#2563eb" strokeWidth={3} strokeLinecap="round" /></g>
  );
  if (kind === "PC") return (
    <g><Box x={20} y={10} w={52} h={36} d={6} color="#1f2937" /><rect x={24} y={14} width={44} height={28} fill="#60a5fa" />
      <path d="M40 46h12l3 10H37z" fill="#94a3b8" /><Box x={22} y={58} w={48} h={6} d={10} color="#94a3b8" /></g>
  );
  if (kind === "IP phone") return (
    <g><Box x={20} y={30} w={56} h={32} d={14} color="#334155" /><rect x={42} y={35} width={28} height={11} fill="#a7f3d0" />
      <rect x={25} y={34} width={11} height={24} rx={5} fill="#0f172a" />{[48, 57, 66].map((x) => ports(x - 2, 52, 1).map((p) => <g key={x}>{p}</g>))}</g>
  );
  const [color, label] = flat[kind] ?? flat.Other;
  return (
    <g><Box x={6} y={30} w={76} h={26} d={14} color={color} />{mark(label, 44, 43)}{ports(12, 47, 8)}{led(76, 37)}</g>
  );
}
