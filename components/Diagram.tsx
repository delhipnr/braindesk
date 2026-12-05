"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { saveDiagram } from "@/app/actions-sites";
import { commandsFor, parse } from "@/lib/devstats";
import { DIRECTIONS, guessDirection, vendorsFor, type Direction } from "@/lib/diagram";
import { CATEGORIES } from "@/lib/inventory";
import DeviceIcon from "./DeviceIcon";
import StatsCard from "./StatsCard";

type Stats = Record<string, { output: string; at: string }>; // keyed by command
type Box = { id: number; x: number; y: number; label: string; kind: string; stats?: Stats; model?: number };
export type Item = { hostname: string; category: string; vendor: string; model: string; serial: string; ip: string; os: string; version: string };
type Link = { from: number; to: number; label: string; dir?: Direction };
export type Model = { id: number; vendor: string; model: string; photo: string | null };
type Data = { nodes: Box[]; links: Link[] };

const W = 1200, H = 750, BW = 120, BH = 100;
const KINDS = [...CATEGORIES.filter((c) => c !== "Other"), "Virtual chassis", "Cisco router", "Juniper router", "PC", "IP phone",
  "MPLS", "Internet / Cloud", "Cloud", "Other", "Text"];
const today = () => new Date().toLocaleDateString("en-CA");

export default function Diagram(props: { siteId: number; title: string; logo: string; editable: boolean; devices: Item[]; models: Model[]; saved?: Data; savedDate: string }) {
  const [data, setData] = useState<Data>(props.saved ?? { nodes: [], links: [] });
  const [date, setDate] = useState(props.savedDate);
  const [manual, setManual] = useState(false);
  const [kind, setKind] = useState(KINDS[0]);
  const [selected, setSelected] = useState<{ box?: number; link?: number }>({});
  const [connecting, setConnecting] = useState<number | null>(null); // 0 = waiting for the first shape
  const [message, setMessage] = useState("");
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: number; dx: number; dy: number; x: number; y: number; moved: boolean } | null>(null);

  const [past, setPast] = useState<Data[]>([]);
  const [future, setFuture] = useState<Data[]>([]);
  const [hover, setHover] = useState<{ id: number; x: number; y: number } | null>(null);
  const [command, setCommand] = useState("");
  const [output, setOutput] = useState("");

  // One undo step per action: a drag or a label edit is remembered once, when it starts changing.
  const remember = (state: Data) => { setPast((p) => [...p.slice(-99), state]); setFuture([]); };
  function step(back: boolean) {
    const from = back ? past : future, next = from.at(-1);
    if (!next) return;
    (back ? setPast : setFuture)(from.slice(0, -1));
    (back ? setFuture : setPast)((list) => [...list, data]);
    change(next);
    setSelected({});
    setConnecting(null);
  }
  useEffect(() => {
    if (!props.editable) return;
    const keys = (e: KeyboardEvent) => {
      if ((e.target as Element).closest("input, textarea, select") || !(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === "z" || key === "y") { e.preventDefault(); step(key === "z" && !e.shiftKey); }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });

  // Editing moves the date to today, unless the user typed a date.
  function change(next: Data) {
    setData(next);
    if (!manual) setDate(today());
    setMessage("Unsaved changes");
  }
  function add(label: string, type: string) {
    remember(data);
    const n = data.nodes.length, id = Math.max(0, ...data.nodes.map((b) => b.id)) + 1;
    change({ ...data, nodes: [...data.nodes, { id, x: 40 + (n % 7) * 160, y: 90 + (Math.floor(n / 7) % 5) * 120, label, kind: type }] });
    setSelected({ box: id });
  }
  const point = (e: PointerEvent) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());

  function down(e: PointerEvent, box: Box) {
    if (!props.editable) return;
    e.stopPropagation();
    if (connecting !== null) {
      if (!connecting) setConnecting(box.id);
      else if (connecting !== box.id) { remember(data); change({ ...data, links: [...data.links, { from: connecting, to: box.id, label: "", dir: guessDirection(data.nodes.find((b) => b.id === connecting)!, box) }] }); setConnecting(null); }
      return;
    }
    const p = point(e);
    drag.current = { id: box.id, dx: p.x - box.x, dy: p.y - box.y, x: box.x, y: box.y, moved: false };
    setHover(null);
    setOutput("");
    setCommand("");
    svg.current!.setPointerCapture(e.pointerId);
    setSelected({ box: box.id });
  }
  function move(e: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = point(e), snap = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v / 10) * 10));
    const x = snap(p.x - d.dx, W - BW), y = snap(p.y - d.dy, H - BH);
    if (!d.moved && x === d.x && y === d.y) return;
    if (!d.moved) remember(data);
    d.moved = true;
    change({ ...data, nodes: data.nodes.map((b) => b.id === d.id ? { ...b, x, y } : b) });
  }

  const box = data.nodes.find((b) => b.id === selected.box);
  const link = selected.link === undefined ? undefined : data.links[selected.link];
  const rename = (label: string) => change(box
    ? { ...data, nodes: data.nodes.map((b) => b === box ? { ...b, label } : b) }
    : { ...data, links: data.links.map((l) => l === link ? { ...l, label } : l) });
  function remove() {
    remember(data);
    change(box
      ? { nodes: data.nodes.filter((b) => b !== box), links: data.links.filter((l) => l.from !== box.id && l.to !== box.id) }
      : { ...data, links: data.links.filter((l) => l !== link) });
    setSelected({});
  }
  const vendors = box ? vendorsFor(box.kind) : undefined;
  const choices = vendors ? props.models.filter((m) => vendors.includes(m.vendor)) : [];
  const modelOf = (b: Box) => props.models.find((m) => m.id === b.model);
  const setModel = (model?: number) => { remember(data); change({ ...data, nodes: data.nodes.map((b) => b === box ? { ...b, model } : b) }); };
  const setDirection = (dir: Direction) => { remember(data); change({ ...data, links: data.links.map((l) => l === link ? { ...l, dir } : l) }); };
  const commands = box ? commandsFor(box.kind) : [];
  const chosen = commands.includes(command) ? command : commands[0];
  function keepOutput() {
    if (!box || !output.trim()) return;
    remember(data);
    const stats = { ...box.stats, [chosen]: { output: output.slice(0, 20000), at: new Date().toLocaleString() } };
    change({ ...data, nodes: data.nodes.map((b) => b === box ? { ...b, stats } : b) });
    setOutput("");
  }
  const hovered = data.nodes.find((b) => b.id === hover?.id);
  function show(e: PointerEvent, id: number) {
    if (drag.current) return;
    setHover({ id, x: Math.min(e.clientX + 16, window.innerWidth - 380), y: Math.min(e.clientY + 16, window.innerHeight - 320) });
  }

  async function save() {
    const on = date || today();
    setDate(on);
    setMessage("Saving…");
    setMessage(await saveDiagram(props.siteId, data, on).catch(() => "Save failed."));
  }
  function download() {
    const copy = svg.current!.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("width", String(W * 2));
    copy.setAttribute("height", String(H * 2));
    const image = new Image();
    image.onload = () => {
      const canvas = Object.assign(document.createElement("canvas"), { width: W * 2, height: H * 2 });
      canvas.getContext("2d")!.drawImage(image, 0, 0);
      Object.assign(document.createElement("a"), { href: canvas.toDataURL("image/png"), download: `diagram-site-${props.siteId}.png` }).click();
    };
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  }

  return (
    <section className="panel">
      {props.editable && (
        <div className="inline">
          <button onClick={() => step(true)} disabled={!past.length} title="Ctrl+Z">Undo</button>
          <button onClick={() => step(false)} disabled={!future.length} title="Ctrl+Y">Redo</button>
          <label>Shape <select value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
          <button onClick={() => add(kind, kind)}>Add shape</button>
          {props.devices.length > 0 && (
            <label>From site inventory <select value="" onChange={(e) => {
              const item = props.devices.find((d) => d.hostname === e.target.value);
              if (item) add(item.hostname, item.category);
            }}>
              <option value="">Choose…</option>{props.devices.map((d) => <option key={d.hostname}>{d.hostname}</option>)}</select></label>
          )}
          <button onClick={() => { setConnecting(connecting === null ? 0 : null); setSelected({}); }}>
            {connecting === null ? "Connect" : "Cancel connect"}</button>
          {(box || link) && <>
            <label>Label <input value={(box ?? link)!.label} maxLength={40} onFocus={() => remember(data)} onChange={(e) => rename(e.target.value)} /></label>
            {box && vendors && (
              <label>Which model? <select value={box.model ?? ""} onChange={(e) => setModel(Number(e.target.value) || undefined)}>
                <option value="">Choose model…</option>{choices.map((m) => <option key={m.id} value={m.id}>{m.vendor} {m.model}{m.photo ? " (photo)" : ""}</option>)}</select>
                <a href="/models">Add model or photo</a></label>
            )}
            {link && (
              <label>Connectivity <select value={link.dir ?? ""} onChange={(e) => setDirection(e.target.value as Direction)}>
                <option value="" disabled>Choose…</option>{Object.entries(DIRECTIONS).map(([k, d]) => <option key={k} value={k}>{d.label}</option>)}</select></label>
            )}
            <button onClick={remove}>Delete</button>
          </>}
          <label>Last updated <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setManual(true); setMessage("Unsaved changes"); }} /></label>
          <button onClick={save}>Save diagram</button>
        </div>
      )}
      {props.editable && box && box.kind !== "Text" && (
        <div className="inline">
          <label>Command <select value={chosen} onChange={(e) => setCommand(e.target.value)}>{commands.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Paste output for {box.label}
            <textarea rows={4} cols={70} value={output} onChange={(e) => setOutput(e.target.value)} placeholder="Paste the command output here (or Name: value lines)" /></label>
          <button onClick={keepOutput} disabled={!output.trim()}>Attach output</button>
        </div>
      )}
      <div className="inline">
        <button onClick={() => window.print()}>Print</button>
        <button onClick={download}>Download PNG</button>
        <span role="status" className="note">{connecting !== null ? (connecting ? "Now click the second shape." : "Click the first shape.") : message}</span>
      </div>
      <svg ref={svg} className="diagram" viewBox={`0 0 ${W} ${H}`} xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Site network diagram"
        fontFamily="Segoe UI, sans-serif" onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerDown={() => setSelected({})}>
        <rect width={W} height={H} fill="#fff" />
        <text x={20} y={40} fontSize={20} fontWeight={600} fill="#111">{props.title}</text>
        {props.logo.length > 22 && <image href={props.logo} x={W - 150} y={14} width={130} height={50} preserveAspectRatio="xMaxYMin meet" />}
        <text x={W - 20} y={H - 16} textAnchor="end" fontSize={14} fill="#333">Last updated: {date || "not saved yet"}</text>
        {data.links.map((l, i) => {
          const a = data.nodes.find((b) => b.id === l.from), b = data.nodes.find((n) => n.id === l.to);
          if (!a || !b) return null;
          const x1 = a.x + BW / 2, y1 = a.y + BH / 2, x2 = b.x + BW / 2, y2 = b.y + BH / 2;
          return (
            <g key={i} onPointerDown={(e) => { e.stopPropagation(); if (props.editable) setSelected({ link: i }); }}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} />
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={selected.link === i ? "#eb0017" : l.dir ? DIRECTIONS[l.dir].color : "#555"} strokeWidth={selected.link === i ? 4 : 2.5} />
              <line className="flow" x1={x1} y1={y1} x2={x2} y2={y2} stroke="#fff" strokeWidth={1.5} strokeDasharray="3 13" />
              <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 6} textAnchor="middle" fontSize={12} fill="#222">{l.label}</text>
            </g>
          );
        })}
        {Object.entries(DIRECTIONS).map(([key, d], i) => (
          <g key={key} transform={`translate(20,${H - 70 + i * 17})`}><rect width={22} height={4} y={-5} fill={d.color} /><text x={30} fontSize={11} fill="#333">{d.label}</text></g>
        ))}
        {data.nodes.map((b) => {
          const marked = selected.box === b.id || connecting === b.id;
          const states = Object.entries(b.stats ?? {}).flatMap(([c, v]) => { const p = parse(c, v.output); return [...(p.units), ...(c.includes("vc-port") ? p.ports : [])]; });
          return (
            <g key={b.id} data-node={b.label} transform={`translate(${b.x},${b.y})`} onPointerDown={(e) => down(e, b)}
              onPointerEnter={(e) => show(e, b.id)} onPointerLeave={() => setHover(null)} style={{ cursor: props.editable ? "move" : "default" }}>
              <rect width={BW} height={BH} rx={8} fill="transparent" stroke={marked ? "#eb0017" : "none"} strokeWidth={1.5} />
              {b.kind !== "Text" && (modelOf(b)?.photo
                ? <><rect x={6} y={6} width={BW - 12} height={68} rx={6} fill="#fff" stroke="#d9d9d9" /><image href={modelOf(b)!.photo!} x={10} y={10} width={BW - 20} height={60} /></>
                : <g transform="translate(10,4)"><DeviceIcon kind={b.kind} /></g>)}
              {modelOf(b) && <text x={BW / 2} y={BH + 6} textAnchor="middle" fontSize={11} fill="#556">{modelOf(b)!.model}</text>}
              <text x={BW / 2} y={b.kind === "Text" ? BH / 2 : BH - 8} textAnchor="middle" fontSize={13} fontWeight={600} fill="#111">{b.label}</text>
              {states.length > 0 && <circle cx={BW - 10} cy={10} r={6} fill={states.every((x) => x.ok) ? "#16a34a" : "#dc2626"} />}
            </g>
          );
        })}
      </svg>
      {hover && hovered && hovered.kind !== "Text" && (
        <div className="hovercard" role="tooltip" style={{ left: hover.x, top: hover.y }}>
          <StatsCard label={hovered.label} kind={hovered.kind} stats={hovered.stats} item={props.devices.find((d) => d.hostname === hovered.label)} />
        </div>
      )}
    </section>
  );
}
