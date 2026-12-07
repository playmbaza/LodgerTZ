#!/usr/bin/env python3
"""Audit row-level security coverage in supabase/migrations.

Reads every migration in lexical order, records CREATE TABLE and
ALTER TABLE ... ENABLE ROW LEVEL SECURITY statements, then reports
public-schema tables that lack RLS and the policy count per table.

This is a static source audit. It does not replace checking the live
database with pg_policies / pg_class.relrowsecurity.
"""
from __future__ import annotations

import re
from collections import defaultdict
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parent.parent / "supabase" / "migrations"

CREATE_TABLE = re.compile(
    r"create\s+table\s+(?:if\s+not\s+exists\s+)?(?:if\s+exists\s+)?"
    r"(?:(\w+)\.)?(\"?[a-z_][\w$]*\"?)",
    re.IGNORECASE,
)
ENABLE_RLS = re.compile(
    r"alter\s+table\s+(?:only\s+)?(?:if\s+exists\s+)?"
    r"(?:(\w+)\.)?(\"?[a-z_][\w$]*\"?)\s+enable\s+row\s+level\s+security",
    re.IGNORECASE,
)
CREATE_POLICY = re.compile(
    r"create\s+policy\s+\"?[\w$]+\"?\s+on\s+(?:(\w+)\.)?(\"?[a-z_][\w$]*\"?)",
    re.IGNORECASE,
)


def normalize(name: str) -> str:
    return name.strip('"').lower()


def main() -> int:
    tables: dict[str, set[str]] = defaultdict(set)
    rls_enabled: set[str] = set()
    policies: dict[str, int] = defaultdict(int)

    for path in sorted(MIGRATIONS.glob("*.sql")):
        sql = path.read_text(encoding="utf-8")
        for schema, name in CREATE_TABLE.findall(sql):
            schema = (schema or "public").lower()
            if schema in {"auth", "storage", "realtime", "vault", "supabase_functions", "net", "pgsodium"}:
                continue
            tables[schema].add(normalize(name))
        for schema, name in ENABLE_RLS.findall(sql):
            rls_enabled.add(f"{(schema or 'public').lower()}.{normalize(name)}")
        for schema, name in CREATE_POLICY.findall(sql):
            policies[f"{(schema or 'public').lower()}.{normalize(name)}"] += 1

    public_tables = sorted(tables.get("public", set()))
    missing = [name for name in public_tables if f"public.{name}" not in rls_enabled]
    zero_policy = [name for name in public_tables if policies.get(f"public.{name}", 0) == 0]

    print(f"Public tables: {len(public_tables)}")
    print(f"RLS enabled:   {sum(1 for name in public_tables if f'public.{name}' in rls_enabled)}")
    print(f"Policies:      {sum(policies.values())}")
    print(f"Tables without RLS: {len(missing)}")
    for name in missing:
        print(f"  - {name}")
    print(f"Tables with RLS but zero policies: {len(zero_policy)}")
    for name in zero_policy:
        print(f"  - {name}")
    print("\nPolicies per table:")
    for name in public_tables:
        print(f"  {name}: {policies.get(f'public.{name}', 0)}")

    return 1 if missing else 0


if __name__ == "__main__":
    raise SystemExit(main())
