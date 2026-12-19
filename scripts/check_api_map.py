#!/usr/bin/env python3
"""Перевіряє, що карта маршрутів API-REQ-xx у docs/2_design.md збігається з docs/api/openapi.yaml.

Порівнюються: ідентифікатор API-REQ, HTTP-метод, шлях, схема тіла запиту та успішні коди відповіді.
Також перевіряється, що всі $ref в openapi.yaml розв'язуються. Код виходу 1 — є розбіжності.
"""
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
DESIGN = ROOT / "docs" / "2_design.md"
SPEC = ROOT / "docs" / "api" / "openapi.yaml"

spec = yaml.safe_load(SPEC.read_text(encoding="utf-8"))
errors = []


def walk_refs(node, acc):
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "$ref":
                acc.append(value)
            else:
                walk_refs(value, acc)
    elif isinstance(node, list):
        for value in node:
            walk_refs(value, acc)


def resolves(ref):
    node = spec
    for part in ref.lstrip("#/").split("/"):
        if not isinstance(node, dict) or part not in node:
            return False
        node = node[part]
    return True


refs = []
walk_refs(spec, refs)
errors += [f"$ref не розв'язується: {r}" for r in refs if not resolves(r)]

# Операції з openapi.yaml
ops = {}
for path, item in spec["paths"].items():
    for method, op in item.items():
        req = op.get("x-api-req")
        if not req:
            errors.append(f"{method.upper()} {path}: немає x-api-req")
            continue
        content = op.get("requestBody", {}).get("content", {})
        body = next(iter(content.values()), {}).get("schema", {}) if content else {}
        body_schema = body.get("$ref", "").split("/")[-1] or None
        success = sorted(c for c in op["responses"] if c.startswith("2"))
        ops[req] = (method.upper(), path, body_schema, success)

# Рядки карти маршрутів з документа
text = DESIGN.read_text(encoding="utf-8")
section = text.split("### 2.5.4.")[1].split("###")[0]
rows = re.findall(r"^\| (API-REQ-\d\d) \| `(\w+)` \| `([^`]+)` \| [^|]+ \| ([^|]+) \| ([^|]+) \|", section, re.M)
doc = {}
for req, method, path, payload, response in rows:
    names = [n for n in re.findall(r"`([A-Z]\w+)", payload) if n in spec["components"]["schemas"]]
    doc[req] = (method, path, names[0] if names else None, sorted(re.findall(r"\b(2\d\d)\b", response)))

for req in sorted(set(ops) | set(doc)):
    if req not in doc:
        errors.append(f"{req}: є в openapi.yaml, але відсутній у карті маршрутів 2.5.4")
    elif req not in ops:
        errors.append(f"{req}: є в карті маршрутів 2.5.4, але відсутній в openapi.yaml")
    elif doc[req] != ops[req]:
        errors.append(f"{req}: документ {doc[req]} ≠ openapi {ops[req]}")

if errors:
    print("\n".join(errors))
    sys.exit(1)
print(f"OK: {len(ops)} маршрутів API-REQ збігаються з openapi.yaml, {len(refs)} $ref розв'язано")
