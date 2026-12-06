#!/usr/bin/env python3
"""Read-only fetch of edges and their IP addresses from a VeloCloud Orchestrator.

Settings come from the environment: ORCH_URL, USERNAME1, PASSWORD1 (never from arguments or files).
The result is one JSON document on stdout. Messages go to stderr and never contain credentials,
cookies, headers or response bodies. Standard library only.
"""
import concurrent.futures as cf
import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.request

ORCH_URL = os.environ.get("ORCH_URL", "").rstrip("/")
USERNAME1 = os.environ.get("USERNAME1", "")
PASSWORD1 = os.environ.get("PASSWORD1", "")
WORKERS = max(1, min(12, int(os.environ.get("FETCH_WORKERS", "6"))))

jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def say(*parts):
    print(*parts, file=sys.stderr, flush=True)


def post(path, payload, tries=3):
    """POST JSON and return parsed JSON. Raises RuntimeError with a short, safe message."""
    request = urllib.request.Request(
        ORCH_URL + path, data=json.dumps(payload).encode(), method="POST",
        headers={"Content-Type": "application/json", "Accept": "application/json"})
    last = "unknown error"
    for _ in range(tries):
        try:
            with opener.open(request, timeout=60) as response:
                body = response.read().decode("utf-8", "replace")
                return json.loads(body) if body.strip() else {}
        except urllib.error.HTTPError as error:
            last = f"HTTP {error.code}"
            if error.code in (400, 401, 403, 404):
                break
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            last = f"connection problem ({type(error).__name__})"
        except ValueError:
            last = "response was not JSON"
            break
    raise RuntimeError(f"{path.rsplit('/', 1)[-1]}: {last}")


def login():
    post("/portal/rest/login/enterpriseLogin", {"username": USERNAME1, "password": PASSWORD1}, tries=1)
    if not any("session" in cookie.name.lower() for cookie in jar):
        raise RuntimeError("Login failed: no session was started. Check the username and password.")


def find_module(modules, name):
    return next((m for m in modules if m.get("name") == name), None)


def addresses(stack):
    """Routed interfaces, LAN management IP and public WAN networks from a configuration stack."""
    rows = []
    configs = stack if isinstance(stack, list) else (stack or {}).get("configuration", [])

    def add(profile, **fields):
        row = {"profile": profile, "interface": "", "role": "", "type": "", "ip": "", "netmask": "", "gateway": "",
               "segment": "", "overlay": "", "wan_name": ""}
        row.update({k: str(v) if v is not None else "" for k, v in fields.items()})
        if row["ip"] and not any(r["interface"] == row["interface"] and r["ip"] == row["ip"] and r["role"] == row["role"] for r in rows):
            rows.append(row)

    for cfg in configs:
        profile, modules = cfg.get("name") or "", cfg.get("modules") or []
        data = (find_module(modules, "deviceSettings") or {}).get("data") or {}
        for face in data.get("routedInterfaces") or []:
            addr = face.get("addressing") or {}
            add(profile, interface=face.get("name"), role="WAN/ROUTED", type=addr.get("type"), ip=addr.get("cidrIp"),
                netmask=addr.get("netmask"), gateway=addr.get("gateway"), segment=face.get("segmentId"), overlay=face.get("wanOverlay"))
        management = (data.get("lan") or {}).get("management") or {}
        add(profile, interface="management", role="LAN_MGMT", type="STATIC", ip=management.get("cidrIp"))
        for net in ((find_module(modules, "WAN") or {}).get("data") or {}).get("networks") or []:
            add(profile, interface=net.get("interface"), role="WAN_PUBLIC", type="PUBLIC", ip=net.get("ipAddress"),
                netmask=net.get("netmask") or net.get("cidrPrefix"), gateway=net.get("gateway"), wan_name=net.get("name"))
    return rows


def describe(edge):
    return {
        "id": edge.get("id"), "name": edge.get("name") or "", "serial": edge.get("serialNumber") or "",
        "model": edge.get("modelNumber") or "", "family": edge.get("deviceFamily") or "",
        "state": edge.get("edgeState") or "", "activation": edge.get("activationState") or "",
        "service_state": edge.get("serviceState") or "", "version": edge.get("softwareVersion") or "",
        "build": edge.get("buildNumber") or "", "last_contact": edge.get("lastContact") or "",
        "ha_state": edge.get("haState") or "", "is_hub": bool(edge.get("isHub")),
        "description": (edge.get("description") or "")[:300], "interfaces": [], "address_error": "",
    }


def with_addresses(edge):
    out = describe(edge)
    try:
        out["interfaces"] = addresses(post("/portal/rest/edge/getEdgeConfigurationStack", {"edgeId": out["id"]}))
    except RuntimeError as error:
        out["address_error"] = str(error)
    return out


def main():
    if not (ORCH_URL and USERNAME1 and PASSWORD1):
        say("Missing ORCH_URL, USERNAME1 or PASSWORD1.")
        return 2
    try:
        login()
        edges = post("/portal/rest/enterprise/getEnterpriseEdges", {})
        if not isinstance(edges, list):
            raise RuntimeError("getEnterpriseEdges did not return a list (the account may lack permission).")
        edges = [e for e in edges if e.get("id") is not None]
        say(f"{len(edges)} edges found; reading addresses with {WORKERS} workers")
        with cf.ThreadPoolExecutor(WORKERS) as pool:
            result = list(pool.map(with_addresses, edges))
    except RuntimeError as error:
        say(str(error))
        return 1
    failed = sum(1 for e in result if e["address_error"])
    say(f"done: {len(result)} edges, {failed} without address data")
    json.dump({"edges": result}, sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main())
