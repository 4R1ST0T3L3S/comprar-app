"""Supabase Management API for Comprar!, with the token in claves/supabase-token.txt (never printed).

  python scripts/supabase-api.py get /v1/projects          (in Git Bash put MSYS_NO_PATHCONV=1 first)
  python scripts/supabase-api.py sql supabase/schema.sql     (runs a SQL file in the comprar project)
  python scripts/supabase-api.py sql -e "select 1"           (runs one statement)
"""
import json, pathlib, sys, urllib.error, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
REF = "acdpymiioxyqmkjwvvmn"  # project "comprar"
TOKEN = (ROOT / "claves" / "supabase-token.txt").read_text(encoding="utf-8").strip()


def call(method, path, body=None):
    req = urllib.request.Request(
        "https://api.supabase.com" + path, method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json",
                 "User-Agent": "comprar-admin"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(errors="replace")[:2000]


if __name__ == "__main__":
    if sys.argv[1] == "get":
        status, data = call("GET", sys.argv[2])
    elif sys.argv[1] == "sql":
        q = sys.argv[3] if sys.argv[2] == "-e" else (ROOT / sys.argv[2]).read_text(encoding="utf-8")
        status, data = call("POST", f"/v1/projects/{REF}/database/query", {"query": q})
    else:
        sys.exit(__doc__)
    print(status)
    print(json.dumps(data, ensure_ascii=False, indent=1)[:4000] if not isinstance(data, str) else data)
