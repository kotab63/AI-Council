import sqlite3
import json
import math
from decimal import Decimal, ROUND_CEILING
from datetime import datetime, timezone
from pathlib import Path

from .recovery import checkpoint_scope

LEDGER = Path("data/council-budget.sqlite3")

# Conservative planning rates in USD per million tokens.
# These are estimates, not guaranteed provider prices.
RATES = {
    "openai/gpt-6.2-astra": (16, 80),
    "anthropic/claude-fable-5.2": (16, 40),
    "google/gemini-4-carbon": (4, 40),
    "x-ai/grok-4.7": (4, 12),
}


class BudgetPaused(RuntimeError):
    pass


def connect():
    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(str(LEDGER), timeout=15)
    db.execute("""
        CREATE TABLE IF NOT EXISTS charges (
            id INTEGER PRIMARY KEY,
            session TEXT NOT NULL,
            day TEXT NOT NULL,
            model TEXT NOT NULL,
            reserved INTEGER NOT NULL,
            actual INTEGER
        )
    """)
    db.commit()
    return db


def estimate(payload):
    model = payload["model"]

    if model not in RATES:
        raise BudgetPaused(
            f"No planning price configured for {model}"
        )

    input_rate, output_rate = RATES[model]

    prompt_bytes = len(
        json.dumps(
            payload["messages"],
            ensure_ascii=False
        ).encode("utf-8")
    )

    # Conservative input approximation with overhead.
    input_estimate = prompt_bytes + 512
    output_limit = payload["max_completion_tokens"]

    # Integer millionths of a dollar.
    return math.ceil(
        (input_estimate * input_rate
        + output_limit * output_rate) * 1.15
    )


def total(db, column, value):
    assert column in ("session", "day")
    return db.execute(
        f"SELECT COALESCE(SUM(COALESCE(actual, reserved)), 0) "
        f"FROM charges WHERE {column} = ?",
        (value,)
    ).fetchone()[0]


def reserve(payload):
    scope = checkpoint_scope.get()

    if scope is None:
        return None

    amount = estimate(payload)
    session = scope["folder"].name
    day = datetime.now(timezone.utc).date().isoformat()

    session_limit = scope.get("budget_usd", 5)
    daily_limit = scope.get("daily_budget_usd", 10)

    db = connect()

    try:
        # Serialize reservations, including parallel calls.
        db.execute("BEGIN IMMEDIATE")

        limits = [
            ("session", session, session_limit),
            ("day", day, daily_limit)
        ]

        for column, value, limit in limits:
            if limit is None:
                continue

            used = total(db, column, value)

            if used + amount > limit * 1_000_000:
                label = (
                    "Session" if column == "session"
                    else "Daily"
                )

                message = (
                    f"{label} budget paused {payload['model']}. "
                    f"Used or reserved: ${used / 1e6:.2f}. "
                    f"Next request estimate: ${amount / 1e6:.2f}. "
                    f"Selected limit: ${limit:.2f}. "
                    "Resume with a higher budget if approved."
                )

                scope.setdefault(
                    "budget_errors", []
                ).append(message)

                raise BudgetPaused(message)

        cursor = db.execute(
            "INSERT INTO charges "
            "(session, day, model, reserved) "
            "VALUES (?, ?, ?, ?)",
            (session, day, payload["model"], amount)
        )

        ticket = cursor.lastrowid
        db.commit()

        print(
            f"BUDGET RESERVED: {payload['model']} "
            f"${amount / 1e6:.4f}",
            flush=True
        )

        return ticket

    finally:
        db.close()


def settle(ticket, data):
    if ticket is None:
        return

    cost = (data.get("usage") or {}).get("cost")

    # Missing or uncertain charges retain their reservation.
    if cost is None:
        print(
            "BUDGET: Charge unknown; reservation retained.",
            flush=True
        )
        return

    value = Decimal(str(cost))

    if not value.is_finite() or value < 0:
        return

    actual = int(
        (value * Decimal("1000000")).to_integral_value(
            rounding=ROUND_CEILING
        )
    )

    db = connect()

    try:
        db.execute(
            "UPDATE charges SET actual = ? WHERE id = ?",
            (actual, ticket)
        )
        db.commit()
    finally:
        db.close()

    print(
        f"BUDGET ACTUAL: ${actual / 1e6:.6f}",
        flush=True
    )


def budget_message():
    scope = checkpoint_scope.get()

    if not scope:
        return ""

    errors = scope.get("budget_errors", [])

    return (" | " + " | ".join(errors)) if errors else ""


def budget_summary():
    scope = checkpoint_scope.get()

    if scope is None:
        return None

    db = connect()

    try:
        reported, held = db.execute(
            "SELECT "
            "COALESCE(SUM(actual), 0), "
            "COALESCE(SUM(CASE WHEN actual IS NULL "
            "THEN reserved ELSE 0 END), 0) "
            "FROM charges WHERE session = ?",
            (scope["folder"].name,)
        ).fetchone()
    finally:
        db.close()

    return {
        "reported_usd": reported / 1e6,
        "held_usd": held / 1e6,
        "session_limit": scope.get("budget_usd", 5),
        "daily_limit": scope.get("daily_budget_usd", 10)
    }


# Track active reservations within each event loop.
# This does not retry requests already sent to a provider.

import asyncio
from contextlib import asynccontextmanager

_active_reservations = {}


@asynccontextmanager
async def budgeted_request(payload):
    loop = asyncio.get_running_loop()
    active = _active_reservations.setdefault(loop, set())

    while True:
        scope = checkpoint_scope.get()

        previous_errors = len(
            scope.get("budget_errors", [])
        ) if scope else 0

        try:
            ticket = reserve(payload)
            break

        except BudgetPaused:
            errors = scope.get(
                "budget_errors", []
            ) if scope else []

            if not active or len(errors) <= previous_errors:
                if not active:
                    _active_reservations.pop(loop, None)
                raise

            # Remove only the temporary denial.
            del errors[previous_errors:]

            print(
                "BUDGET WAIT: " + payload["model"]
                + " — awaiting active request settlement.",
                flush=True
            )

            await asyncio.wait(
                tuple(active),
                return_when=asyncio.FIRST_COMPLETED
            )

            active = _active_reservations.setdefault(
                loop, set()
            )

    completion = None

    if ticket is not None:
        completion = loop.create_future()
        active.add(completion)

    try:
        yield ticket

    finally:
        if completion is not None:
            active.discard(completion)

            if not completion.done():
                completion.set_result(None)

        if not active:
            _active_reservations.pop(loop, None)
