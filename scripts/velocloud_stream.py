#!/usr/bin/env python3
"""Continuous, read-only telemetry from a VeloCloud Orchestrator for a chosen list of edges.

Settings from the environment: ORCH_URL, USERNAME1, PASSWORD1, STREAM_EDGES (JSON [{"id":1,"name":"x"}]), STREAM_SEC (>=5).
Output: one JSON line per edge and metric kind on stdout. Progress and debug lines on stderr (no secrets).

The Orchestrator itself aggregates edge statistics (usually every minute or few minutes), so a 5 second poll mostly
shows the newest aggregate the Orchestrator has. Endpoints the account may not use are muted for a while after repeated refusals.
"""
import concurrent.futures as cf
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone

from netcommon import Http, dbg, emit, flatten, rows_of, say, trim

URL = os.environ.get("ORCH_URL", "").rstrip("/")
USER = os.environ.get("USERNAME1", "")
PASSWORD = os.environ.get("PASSWORD1", "")
EDGES = json.loads(os.environ.get("STREAM_EDGES", "[]"))
EVERY = max(5, int(os.environ.get("STREAM_SEC", "5")))
WORKERS = max(1, min(12, int(os.environ.get("STREAM_WORKERS", "6"))))
WINDOW_MIN = int(os.environ.get("STREAM_WINDOW_MIN", "5"))
RAW_EVERY = 60          # seconds between raw snapshots of the same call
MUTE_AFTER, MUTE_SECONDS = 3, 600

client = Http(URL)
muted = {}              # (edge, kind) -> [refusals, muted_until]
last_raw = {}


def login():
    dbg(f"authenticating to {URL} as user '{USER}'")
    status, _, error = client.call("POST", "/portal/rest/login/enterpriseLogin", {"username": USER, "password": PASSWORD})
    if status != 200 or not any("session" in c.name.lower() for c in client.jar):
        raise RuntimeError(f"Login failed (HTTP {status}). Check the username and password.")
    dbg("authenticated: session cookie received (" + ", ".join(sorted(c.name for c in client.jar)) + ")")


def calls(edge_id, now):
    iv = {"start": (now - timedelta(minutes=WINDOW_MIN)).strftime("%Y-%m-%dT%H:%M:%S.000Z"), "end": now.strftime("%Y-%m-%dT%H:%M:%S.000Z")}
    base = "/portal/rest/"
    return [
        ("status", base + "metrics/getEdgeStatusMetrics", {"id": edge_id, "interval": iv}),
        ("links", base + "metrics/getEdgeLinkMetrics", {"id": edge_id, "interval": iv}),
        ("talkers", base + "metrics/getEdgeDeviceMetrics", {"id": edge_id, "interval": iv, "limit": 20}),
        ("apps", base + "metrics/getEdgeAppMetrics", {"id": edge_id, "interval": iv, "limit": 20}),
        ("flows", base + "metrics/getEdgeFlowVisibilityMetrics", {"id": edge_id, "interval": iv, "limit": 20}),
        ("edge", base + "edge/getEdge", {"id": edge_id, "with": ["links", "site"]}),
    ]


def one(edge, kind, path, payload):
    key = (edge["id"], kind)
    state = muted.get(key)
    if state and state[1] > time.time():
        return
    status, data, error = client.call("POST", path, payload, quiet=True)
    if status in (401,):
        raise PermissionError("session expired")
    ts = datetime.now(timezone.utc).isoformat()
    if status != 200 or data is None:
        count = (state[0] if state else 0) + 1
        muted[key] = [count, time.time() + (MUTE_SECONDS if count >= MUTE_AFTER else 0)]
        dbg(f"edge {edge['id']} '{edge['name']}' {kind}: HTTP {status} {error[:160]}" + (f" - muted for {MUTE_SECONDS // 60} min" if count >= MUTE_AFTER else ""))
        emit({"edge": edge["id"], "kind": kind, "ts": ts, "http": status, "error": error[:300]})
        return
    muted.pop(key, None)
    items = [{k: v for k, v in list(r.items())[:14] if not isinstance(v, (dict, list))} for r in rows_of(data)[:20]]
    line = {"edge": edge["id"], "kind": kind, "ts": ts, "http": 200, "metrics": flatten(data), "items": items}
    if time.time() - last_raw.get(key, 0) >= RAW_EVERY:
        last_raw[key] = time.time()
        line["raw"] = trim(data)
        line["endpoint"] = path.replace("/portal/rest/", "")
    dbg(f"edge {edge['id']} '{edge['name']}' {kind}: {len(line['metrics'])} metrics, {len(items)} rows")
    emit(line)


def main():
    if not (URL and USER and PASSWORD and EDGES):
        say("ERROR Missing ORCH_URL, USERNAME1, PASSWORD1 or STREAM_EDGES.")
        return 2
    try:
        login()
    except RuntimeError as error:
        say("ERROR " + str(error))
        return 1
    dbg(f"streaming {len(EDGES)} edges every {EVERY}s ({WORKERS} workers): " + ", ".join(e["name"] for e in EDGES[:8]) + (" ..." if len(EDGES) > 8 else ""))
    cycle = 0
    while True:
        started = time.time()
        cycle += 1
        now = datetime.now(timezone.utc)
        jobs = [(e, k, p, b) for e in EDGES for (k, p, b) in calls(e["id"], now)]
        dbg(f"cycle {cycle}: {len(jobs)} API calls")
        try:
            with cf.ThreadPoolExecutor(WORKERS) as pool:
                for future in [pool.submit(one, *job) for job in jobs]:
                    future.result()
        except PermissionError:
            dbg("session expired - logging in again")
            try:
                login()
            except RuntimeError as error:
                say("ERROR " + str(error))
                return 1
        took = time.time() - started
        if took > EVERY:
            dbg(f"cycle {cycle} took {took:.1f}s, longer than the {EVERY}s interval - use fewer edges or a longer interval")
        time.sleep(max(0.0, EVERY - took))


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(0)
