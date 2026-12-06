#!/usr/bin/env python3
"""Read-only Juniper Mist collector: inventory of APs, switches (with virtual-chassis members) and gateways, plus live health.

  python mist.py --once     one JSON document {"devices":[...]} on stdout
  python mist.py --stream   one JSON line per device and metric kind, every STREAM_SEC seconds

Environment: MIST_BASE (default https://api.mist.com/api/v1), ORG_ID, MIST_TOKEN, MIST_VERIFY (1/0), MIST_CA (path to a CA bundle), STREAM_SEC.
Progress goes to stderr and never contains the token.
"""
import json
import os
import sys
import threading
import time
from datetime import datetime, timezone

from netcommon import Http, dbg, emit, flatten, say, trim

BASE = os.environ.get("MIST_BASE", "https://api.mist.com/api/v1").rstrip("/")
ORG = os.environ.get("ORG_ID", "")
TOKEN = os.environ.get("MIST_TOKEN", "")
EVERY = max(5, int(os.environ.get("STREAM_SEC", "5")))
client = Http(BASE, {"Authorization": f"Token {TOKEN}"}, verify=os.environ.get("MIST_VERIFY", "1") != "0", ca_file=os.environ.get("MIST_CA", ""))
raw_at = {}


def paged(path, params, pages=12, quiet=False):
    """All rows of a list endpoint (page/limit style, or a 'results' + 'next' style)."""
    rows, page = [], 1
    while page <= pages:
        status, data, error = client.call("GET", path, params={**params, "page": page, "limit": 1000}, quiet=quiet)
        if status != 200 or data is None:
            return rows, status, error
        chunk = data if isinstance(data, list) else data.get("results", data.get("devices", []))
        rows += [r for r in chunk if isinstance(r, dict)]
        if len(chunk) < 1000:
            break
        page += 1
    return rows, 200, ""


def device_type(row):
    return {"ap": "Mist AP", "switch": "Mist switch", "gateway": "Mist gateway"}.get(row.get("type"), "Mist device")


def members(row):
    """Physical boxes of a switch. A virtual chassis lists one entry per member in module_stat."""
    found = []
    for m in row.get("module_stat") or []:
        if not isinstance(m, dict):
            continue
        found.append({"position": m.get("fpc_idx", m.get("vc_idx")), "serial": m.get("serial") or "", "mac": m.get("mac") or "",
                      "model": m.get("model") or "", "role": m.get("vc_role") or "", "state": m.get("vc_state") or m.get("status") or "",
                      "version": m.get("version") or "", "extra": {k: m.get(k) for k in ("vc_mode", "vc_links", "temperatures", "fans", "psus", "poe", "cpu_stat", "memory_stat", "uptime") if m.get(k) is not None}})
    return found


def describe(row, inv):
    mac = row.get("mac") or ""
    mem = members(row)
    stack = [m for m in inv if m.get("vc_mac") and m.get("vc_mac") == mac and m.get("serial") not in {x["serial"] for x in mem}]
    for m in stack:  # members the stats do not list (the inventory knows the whole chassis)
        mem.append({"position": None, "serial": m.get("serial") or "", "mac": m.get("mac") or "", "model": m.get("model") or "", "role": "", "state": "", "version": "", "extra": {}})
    return {"key": mac or row.get("id") or "", "name": row.get("name") or mac, "type": row.get("type") or "", "category": device_type(row),
            "model": row.get("model") or "", "serial": row.get("serial") or "", "mac": mac, "ip": row.get("ip") or row.get("ext_ip") or "",
            "version": row.get("version") or "", "status": row.get("status") or "", "site_id": row.get("site_id") or "",
            "last_seen": row.get("last_seen") or row.get("_time") or "", "is_vc": len(mem) > 1, "members": mem,
            "extra": {k: row.get(k) for k in ("hw_rev", "uptime", "ext_ip", "hostname", "vc_mac", "lldp_stat", "mac_table_stats", "clients_stats", "num_clients") if row.get(k) is not None}}


def devices(fields_all):
    params = {"type": "all"}
    if fields_all:
        params["fields"] = "*"
    rows, status, error = paged(f"/orgs/{ORG}/stats/devices", params)
    if status != 200 and fields_all:
        dbg("fields=* was refused, asking for the default fields instead")
        rows, status, error = paged(f"/orgs/{ORG}/stats/devices", {"type": "all"})
    return rows, status, error


def inventory():
    rows, status, error = paged(f"/orgs/{ORG}/inventory", {"vc": "true"})
    if status != 200:
        dbg(f"inventory with virtual-chassis members not available (HTTP {status}); using device stats only")
    return rows


def ports():
    rows, status, error = paged(f"/orgs/{ORG}/stats/ports/search", {}, pages=6, quiet=True)
    return rows, status


def once():
    rows, status, error = devices(True)
    if status != 200:
        say(f"ERROR Mist device list failed (HTTP {status}). {error[:120]}")
        return 1
    dbg(f"{len(rows)} devices read; reading inventory for virtual-chassis members")
    inv = inventory()
    out = [describe(r, inv) for r in rows]
    vcs = sum(1 for d in out if d["is_vc"])
    dbg(f"done: {len(out)} devices, {vcs} with more than one physical member (virtual chassis)")
    text = json.dumps({"devices": out}, default=str)
    dbg(f"JSON result ready: {len(text)} bytes sent to BrainDesk for saving")
    sys.stdout.write(text)
    return 0


def stream():
    dbg(f"streaming Mist org health every {EVERY}s")
    cycle = 0
    while True:
        started = time.time()
        cycle += 1
        ts = datetime.now(timezone.utc).isoformat()
        rows, status, error = devices(False)
        if status in (401, 403):
            say(f"ERROR Mist refused the token (HTTP {status}).")
            return 1
        if status != 200:
            dbg(f"cycle {cycle}: device stats failed (HTTP {status})")
        else:
            if time.time() - raw_at.get("devices", 0) >= 60:
                raw_at["devices"] = time.time()
                emit({"snapshot": f"orgs/ORG/stats/devices", "http": 200, "payload": trim(rows, 5)})
            for r in rows:
                key = r.get("mac") or r.get("id")
                emit({"device": key, "name": r.get("name") or key, "kind": "health", "ts": ts, "metrics": flatten({k: v for k, v in r.items() if k not in ("module_stat", "if_stat", "clients")}),
                      "items": [flatten(m) for m in (r.get("module_stat") or [])[:16] if isinstance(m, dict)]})
            dbg(f"cycle {cycle}: health of {len(rows)} devices")
        prow, pstatus = ports()
        if pstatus == 200:
            grouped = {}
            for p in prow:
                grouped.setdefault(p.get("mac") or "", []).append(p)
            for key, plist in grouped.items():
                items = [{k: v for k, v in p.items() if not isinstance(v, (dict, list))} for p in plist[:96]]
                err = sum((p.get("rx_errors") or 0) + (p.get("tx_errors") or 0) for p in plist)
                emit({"device": key, "kind": "ports", "ts": ts, "metrics": {"ports": len(plist), "ports_up": sum(1 for p in plist if p.get("up")), "errors_total": err,
                      "rx_bps": sum(p.get("rx_bps") or 0 for p in plist), "tx_bps": sum(p.get("tx_bps") or 0 for p in plist)}, "items": items})
            if time.time() - raw_at.get("ports", 0) >= 60:
                raw_at["ports"] = time.time()
                emit({"snapshot": "orgs/ORG/stats/ports/search", "http": 200, "payload": trim(prow, 5)})
            dbg(f"cycle {cycle}: {len(prow)} port rows on {len(grouped)} devices")
        else:
            dbg(f"cycle {cycle}: port stats not available (HTTP {pstatus})")
        time.sleep(max(0.0, EVERY - (time.time() - started)))


def main():
    if not (ORG and TOKEN) or ("--once" not in sys.argv and "--stream" not in sys.argv):
        say("ERROR Missing ORG_ID or MIST_TOKEN (or --once / --stream).")
        return 2
    dbg(f"Mist org {ORG[:8]}... at {BASE}")
    return once() if "--once" in sys.argv else stream()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(0)
