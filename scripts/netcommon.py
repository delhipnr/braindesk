"""Shared helpers for the collectors: debug lines, an HTTP client that never leaks secrets, and a generic metric picker.

Everything printed goes to stderr (progress) or stdout (JSON lines for BrainDesk). Credentials, cookies and tokens are never printed.
"""
import http.cookiejar
import json
import re
import ssl
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request


def say(*parts):
    print(*parts, file=sys.stderr, flush=True)


def dbg(*parts):
    say("[py " + time.strftime("%H:%M:%S") + "]", *parts)


_lock = threading.Lock()


def emit(obj):
    """One JSON document per line on stdout (the worker reads these)."""
    line = json.dumps(obj, separators=(",", ":"), default=str) + "\n"
    try:
        with _lock:
            sys.stdout.write(line)
            sys.stdout.flush()
    except OSError:  # the worker stopped reading: stop quietly
        sys.exit(0)


# Words that make a field worth keeping as a metric (cpu, memory, errors, duplex, speed, bytes, power, fan, temperature, capacity ...).
INTEREST = re.compile(r"(cpu|mem|err|drop|dup|speed|bps|byte|packet|pkt|temp|fan|power|psu|capac|flow|tunnel|loss|latenc|jitter|rx|tx|util|uptime|"
                      r"queue|state|status|mtu|poe|vc_|link|up$|disk|load|count|score|rate|usage|pct)", re.I)


def flatten(obj, prefix="", out=None, depth=0):
    """Numbers, booleans and short words from nested JSON whose key path looks interesting. Lists of objects are numbered."""
    out = {} if out is None else out
    if len(out) >= 400 or depth > 6:
        return out
    if isinstance(obj, dict):
        for key, value in obj.items():
            flatten(value, f"{prefix}.{key}" if prefix else str(key), out, depth + 1)
    elif isinstance(obj, list):
        for i, value in enumerate(obj[:24]):
            if isinstance(value, (dict, list)):
                label = value.get("name") or value.get("port_id") or value.get("serial") or value.get("id") or i if isinstance(value, dict) else i
                flatten(value, f"{prefix}[{label}]", out, depth + 1)
            elif INTEREST.search(prefix) and isinstance(value, (int, float)):
                out[f"{prefix}[{i}]"] = value
    elif isinstance(obj, bool) or isinstance(obj, (int, float)):
        if INTEREST.search(prefix):
            out[prefix] = obj
    elif isinstance(obj, str) and len(obj) <= 40 and INTEREST.search(prefix):
        out[prefix] = obj
    return out


def trim(obj, items=20, depth=0):
    """A copy of obj with long lists cut, so one raw snapshot stays a reasonable size."""
    if depth > 8:
        return "..."
    if isinstance(obj, dict):
        return {k: trim(v, items, depth + 1) for k, v in list(obj.items())[:200]}
    if isinstance(obj, list):
        return [trim(v, items, depth + 1) for v in obj[:items]] + ([f"... {len(obj) - items} more"] if len(obj) > items else [])
    if isinstance(obj, str) and len(obj) > 500:
        return obj[:500] + "..."
    return obj


def rows_of(data):
    """The first list of objects found in an API answer (the rows of a table-like result)."""
    if isinstance(data, list):
        return [r for r in data if isinstance(r, dict)]
    if isinstance(data, dict):
        for value in data.values():
            if isinstance(value, list) and value and isinstance(value[0], dict):
                return value
        for value in data.values():
            if isinstance(value, dict):
                found = rows_of(value)
                if found:
                    return found
    return []


def shape(data):
    if isinstance(data, list):
        return f"list of {len(data)}"
    if isinstance(data, dict):
        return f"object with {len(data)} keys"
    return type(data).__name__


class Http:
    """Small JSON client: cookies kept, TLS check optional (corporate proxy), never raises on HTTP errors."""

    def __init__(self, base, headers=None, verify=True, ca_file=""):
        self.base = base.rstrip("/")
        self.headers = {"Accept": "application/json", **(headers or {})}
        self.jar = http.cookiejar.CookieJar()
        context = ssl.create_default_context()  # the system store stays; a given CA file is added to it, not used instead of it
        if ca_file:
            try:
                context.load_verify_locations(cafile=ca_file)
            except (OSError, ssl.SSLError) as error:
                dbg(f"CA file {ca_file!r} could not be loaded ({type(error).__name__}); using the system certificates only")
        if not verify:
            context.check_hostname = False
            context.verify_mode = ssl.CERT_NONE
            dbg("TLS certificate checking is OFF for this profile")
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar), urllib.request.HTTPSHandler(context=context))

    def call(self, method, path, payload=None, params=None, quiet=False):
        """Returns (http_status, parsed_json_or_None, error_text). status 0 = no answer."""
        url = self.base + path + ("?" + urllib.parse.urlencode(params) if params else "")
        body = json.dumps(payload).encode() if payload is not None else None
        request = urllib.request.Request(url, data=body, method=method, headers={**self.headers, **({"Content-Type": "application/json"} if body else {})})
        started = time.time()
        if not quiet:
            dbg(f"{method} {path}" + (f" ?{urllib.parse.urlencode(params)}" if params else ""))
        try:
            with self.opener.open(request, timeout=60) as response:
                raw = response.read().decode("utf-8", "replace")
                data = json.loads(raw) if raw.strip() else {}
                if not quiet:
                    dbg(f"  <- HTTP {response.status}, {len(raw)} bytes ({shape(data)}) in {time.time() - started:.1f}s")
                return response.status, data, ""
        except urllib.error.HTTPError as error:
            try:
                detail = error.read().decode("utf-8", "replace")[:300].replace(chr(10), " ")
            except Exception:
                detail = ""
            dbg(f"  <- HTTP {error.code} for {path} in {time.time() - started:.1f}s; server said: {detail}")
            return error.code, None, detail
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            dbg(f"  <- no answer for {path}: {type(error).__name__}: {str(getattr(error, 'reason', error))[:200]}")
            return 0, None, type(error).__name__
        except ValueError:
            dbg(f"  <- answer for {path} was not JSON")
            return 200, None, "not JSON"
