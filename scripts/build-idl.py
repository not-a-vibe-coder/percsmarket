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
print(json.dumps(idl, indent=2))
