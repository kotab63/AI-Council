
import json
import os
import tempfile
from pathlib import Path
from uuid import uuid4
from typing import Literal
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator

router = APIRouter(prefix="/api/music-library")
ROOT = Path("data/music-library")


class MusicDocument(BaseModel):
    id: str | None = Field(
        default=None,
        pattern=r"^[a-f0-9]{32}$"
    )
    title: str = Field(min_length=1, max_length=200)
    project: Literal[
        "KINGDOM", "KINGDOM DELUXE", "UNASSIGNED"
    ]
    status: Literal[
        "Idea", "Writing", "Lyrics complete",
        "Ready to record", "Recorded",
        "Mixed", "Mastered", "Undecided", "Reference"
    ]
    content: str = Field(max_length=60000)

    @field_validator("content")
    @classmethod
    def validate_content(cls, value):
        if not value.strip():
            raise ValueError(
                "Document content cannot be empty."
            )
        return value


def save_document(document):
    ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)

    entry = document.model_dump()
    entry["id"] = document.id or uuid4().hex
    entry["updated_at"] = datetime.now(
        timezone.utc
    ).isoformat()

    target = ROOT / (entry["id"] + ".json")

    if document.id and not target.exists():
        raise HTTPException(
            status_code=404,
            detail="Document not found"
        )

    fd, temp = tempfile.mkstemp(
        dir=ROOT, suffix=".tmp"
    )

    try:
        with os.fdopen(fd, "w") as handle:
            json.dump(
                entry, handle,
                ensure_ascii=False, indent=2
            )
            handle.flush()
            os.fsync(handle.fileno())

        os.replace(temp, target)

    finally:
        if os.path.exists(temp):
            os.unlink(temp)

    return entry


@router.get("")
def list_documents():
    if not ROOT.exists():
        return []

    documents = [
        json.loads(path.read_text())
        for path in ROOT.glob("*.json")
    ]

    return sorted(
        documents,
        key=lambda item: (
            item["project"],
            item["title"].lower()
        )
    )


@router.post("")
def create_or_update(document: MusicDocument):
    return save_document(document)
