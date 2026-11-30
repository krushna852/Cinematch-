"""Static validation of backend/database/migrations (no Postgres engine is available locally).

These checks catch structural mistakes; they do NOT prove the SQL runs. Execution against a real
PostgreSQL/InsForge dev project is a separate, still-pending verification (status: UNEXECUTED).
"""
import re
from pathlib import Path

MIG = Path(__file__).resolve().parents[2] / "backend/database/migrations"
FILES = sorted(MIG.glob("*.sql"))
SQL = {f.name: f.read_text(encoding="utf-8") for f in FILES}
ALL = "\n".join(SQL.values())

TABLE_RE = re.compile(r"create table public\.(\w+)", re.I)
TABLES = [t for s in SQL.values() for t in TABLE_RE.findall(s)]


def test_files_are_ordered_and_declare_their_status():
    assert [f.name[:4] for f in FILES] == ["0001", "0002", "0003", "0004", "0005", "0006", "0007"]
    for name, s in SQL.items():
        assert s.splitlines()[1].startswith("-- STATUS:"), name  # every migration records whether and where it was applied


def _outside_function_bodies(sql: str) -> str:
    """Migration-level SQL only: dollar-quoted function bodies are removed (they legitimately contain DELETE/INSERT for application logic)."""
    return re.sub(r"\$\$.*?\$\$", " ", sql, flags=re.S)


def test_no_destructive_or_secret_statements():
    top = _outside_function_bodies(ALL)
    assert not re.search(r"(drop\s+(table|schema|database)|truncate\s+table|delete\s+from)", top, re.I)
    assert not re.search(r"(password|secret|api[_-]?key|token)\s*[:=]\s*'[^']{8,}'", ALL, re.I)
    assert "insert into" not in top.lower(), "migrations must not seed data (no fabricated records)"
    # function bodies may write and delete rows, but must never drop or truncate anything
    bodies = " ".join(re.findall(r"\$\$.*?\$\$", ALL, re.S))
    assert not re.search(r"(drop\s+(table|schema|database)|truncate)", bodies, re.I)


def test_every_table_has_row_level_security_enabled():
    enabled = set(re.findall(r"alter table public\.(\w+)\s+enable row level security", ALL, re.I))
    assert set(TABLES) <= enabled, f"RLS missing for: {sorted(set(TABLES) - enabled)}"


def test_foreign_keys_reference_known_tables_and_earlier_migrations():
    known_before: set[str] = set()
    for name, s in SQL.items():
        defined_here = set(TABLE_RE.findall(s))
        for ref in re.findall(r"references public\.(\w+)", s):
            assert ref in known_before | defined_here, f"{name}: unknown reference {ref}"
        known_before |= defined_here
    assert len(TABLES) == len(set(TABLES)), "duplicate table definition"


def test_owner_tables_enforce_exactly_one_owner_and_idempotency():
    s = SQL["0002_user_data.sql"]
    for t in ("user_events", "watchlist_items", "movie_ratings", "watched_movies", "movie_feedback"):
        block = s[s.index(f"create table public.{t}"):]
        block = block[: block.index(");")]
        assert "num_nonnulls(user_id, guest_id) = 1" in block, t
    assert "user_events_idempotency_idx" in s and "client_event_id" in s


def test_policies_use_auth_uid_and_never_allow_anonymous_writes():
    s = SQL["0004_rls.sql"]
    assert "auth.uid()" in s
    for m in re.finditer(r"create policy \w+ on public\.(\w+) for (insert|update|delete)", s, re.I):
        assert m.group(1) in {"user_profiles", "watchlist_items", "movie_ratings", "watched_movies", "movie_feedback", "deletion_requests"}
    assert re.search(r"revoke update, delete, truncate on public\.audit_logs", s)
    code = " ".join(line.split("--")[0] for line in s.splitlines())
    assert "to anon" not in code.lower()  # comments may mention anon; statements must not grant to it


def test_data_integrity_constraints_present():
    assert "rating between 0.5 and 5" in ALL
    assert "poster_path ~" in ALL  # same path pattern the TypeScript validator enforces
    assert "model_versions_single_active_idx" in ALL
    assert "similarity_not_self" in ALL
    assert "email" not in SQL["0002_user_data.sql"].lower(), "no personal email stored in app tables (auth.users owns it)"
