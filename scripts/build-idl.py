#!/usr/bin/env python3
"""Assemble target/idl/percsmarket.json from `cargo test --features idl-build`
output (what `anchor build` does internally), so the IDL can be produced with
plain cargo. Usage: scripts/build-idl.sh"""
import json, re, sys

raw = sys.stdin.read()
sections = re.findall(r"--- IDL begin (\w+) ---\n(.*?)\n--- IDL end \1 ---", raw, re.S)
idl, events, types, address = None, [], {}, ""
errors = []
for kind, body in sections:
    if kind == "program":
        idl = json.loads(body)
    elif kind == "event":
        ev = json.loads(body)
        events.append(ev["event"])
        for t in ev.get("types", []):
            types[t["name"]] = t
    elif kind == "errors":
        errors = json.loads(body)
    elif kind == "address":
        address = json.loads(body)
        while address.startswith('"'):
            address = json.loads(address)
if idl is None:
    sys.exit("no program section in idl-build output")
existing = {t["name"] for t in idl.get("types", [])}
idl.setdefault("types", []).extend(t for n, t in sorted(types.items()) if n not in existing)
if address:
    idl["address"] = address
idl["events"] = sorted(events, key=lambda e: e["name"])
idl["errors"] = errors

# Like `anchor build`, drop Rust module paths from type names
# (`percsmarket::state::Config` → `Config`) so clients use the short names.
full = {t["name"] for t in idl["types"]}
short = {n: n.rsplit("::", 1)[-1] for n in full}
if len(set(short.values())) != len(short):
    sys.exit("IDL type names collide once module paths are stripped")

def strip(node):
    if isinstance(node, dict):
        return {k: (short.get(v, v) if k == "name" and isinstance(v, str) else strip(v)) for k, v in node.items()}
    if isinstance(node, list):
        return [strip(x) for x in node]
    return node

idl = strip(idl)
print(json.dumps(idl, indent=2))
