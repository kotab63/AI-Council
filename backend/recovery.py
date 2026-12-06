import hashlib
import json
import os
import tempfile
from pathlib import Path
from contextvars import ContextVar

checkpoint_scope = ContextVar(
    "checkpoint_scope", default=None
)

CHECKPOINT_ROOT = Path("data/council-checkpoints")


def digest(value):
    serialized = json.dumps(
        value,
        sort_keys=True,
        ensure_ascii=False
    )
    return hashlib.sha256(
        serialized.encode("utf-8")
    ).hexdigest()


def prepare_checkpoint(conversation_id, request, storage):
    conversation = storage.get_conversation(conversation_id)

    if conversation is None:
        raise RuntimeError("Conversation not found.")

    messages = conversation["messages"]

    resume = bool(
        messages
        and messages[-1]["role"] == "user"
        and messages[-1].get("content") == request.content
    )

    turn = len(messages) - 1 if resume else len(messages)

    from .config import CHAIRMAN_MODEL
    members = getattr(request, "members", "all")
    chairman = getattr(request, "chairman", CHAIRMAN_MODEL)
    identity = {
        "conversation": conversation_id,
        "turn": turn,
        "content": request.content,
        "mode": request.mode,
        "reasoning": request.reasoning
    }
    if members != "all" or chairman != CHAIRMAN_MODEL:
        identity.update(members=members, chairman=chairman)
    session_key = digest(identity)

    return {
        "members": members,
        "chairman": chairman,
        "folder": CHECKPOINT_ROOT / session_key,
        "resume": resume,
        "counts": {}
    }


def is_resuming():
    scope = checkpoint_scope.get()
    return bool(scope and scope["resume"])


def claim_checkpoint(payload):
    scope = checkpoint_scope.get()

    if scope is None:
        return None

    key = digest(payload)
    occurrence = scope["counts"].get(key, 0)
    scope["counts"][key] = occurrence + 1

    return scope["folder"] / f"{key}-{occurrence}.json"


def read_checkpoint(path):
    if path is None or not path.exists():
        return None

    result = json.loads(path.read_text())

    if not isinstance(result.get("content"), str):
        raise RuntimeError("Invalid response checkpoint.")

    if not result["content"].strip():
        raise RuntimeError("Empty response checkpoint.")

    return {
        "content": result["content"],
        "reasoning_details": None
    }


def save_checkpoint(path, result):
    if path is None:
        return

    path.parent.mkdir(
        parents=True, exist_ok=True, mode=0o700
    )

    fd, temporary = tempfile.mkstemp(
        dir=path.parent, suffix=".tmp"
    )

    try:
        with os.fdopen(fd, "w") as handle:
            json.dump({
                "content": result["content"]
            }, handle, ensure_ascii=False)

            handle.flush()
            os.fsync(handle.fileno())

        os.replace(temporary, path)

    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
