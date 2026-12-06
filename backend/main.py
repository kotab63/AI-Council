"""FastAPI backend for LLM Council."""

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from typing import Literal
from .council_options import council_mode, reasoning_intensity
from .recovery import (
    checkpoint_scope,
    prepare_checkpoint,
    is_resuming
)
from typing import List, Dict, Any
import uuid
import json
import asyncio

from . import storage
from .config import CHAIRMAN_MODEL
from .routing import selected_models, validate_chair
from .council import run_full_council, generate_conversation_title, stage1_collect_responses, stage2_collect_rankings, stage3_synthesize_final, calculate_aggregate_rankings

app = FastAPI(title="LLM Council API")

# Enable CORS for local development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CreateConversationRequest(BaseModel):
    """Request to create a new conversation."""
    pass


class SendMessageRequest(BaseModel):
    """Request to send a message in a conversation."""
    content: str


class CouncilJobRequest(SendMessageRequest):
    mode: Literal["quick", "standard", "deep", "maximum", "adaptive"] = "deep"
    reasoning: Literal["medium", "high", "maximum"] = "maximum"
    resume: bool = False
    members: Literal["all", "without_claude"] = "all"
    chairman: str = CHAIRMAN_MODEL
    budget_usd: Literal[1, 3, 5, 10, 15, 25] | None = 5
    daily_budget_usd: Literal[5, 10, 15, 25, 50] | None = 10


class ConversationMetadata(BaseModel):
    """Conversation metadata for list view."""
    id: str
    created_at: str
    title: str
    message_count: int


class Conversation(BaseModel):
    """Full conversation with all messages."""
    id: str
    created_at: str
    title: str
    messages: List[Dict[str, Any]]


@app.get("/")
async def root():
    """Health check endpoint."""
    return {"status": "ok", "service": "LLM Council API"}


@app.get("/api/conversations", response_model=List[ConversationMetadata])
async def list_conversations():
    """List all conversations (metadata only)."""
    return storage.list_conversations()


@app.post("/api/conversations", response_model=Conversation)
async def create_conversation(request: CreateConversationRequest):
    """Create a new conversation."""
    conversation_id = str(uuid.uuid4())
    conversation = storage.create_conversation(conversation_id)
    return conversation


@app.get("/api/conversations/{conversation_id}", response_model=Conversation)
async def get_conversation(conversation_id: str):
    """Get a specific conversation with all its messages."""
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conversation


@app.post("/api/conversations/{conversation_id}/message")
async def send_message(conversation_id: str, request: SendMessageRequest):
    """
    Send a message and run the 3-stage council process.
    Returns the complete response with all stages.
    """
    raise HTTPException(status_code=410, detail="Use the budgeted Council jobs endpoint.")

    # Legacy route retained for source compatibility; not externally callable.
    # Check if conversation exists
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")

    # Check if this is the first message
    is_first_message = len(conversation["messages"]) == 0

    # Add user message
    storage.add_user_message(conversation_id, request.content)

    # If this is the first message, generate a title
    if is_first_message:
        title = await generate_conversation_title(request.content)
        storage.update_conversation_title(conversation_id, title)

    # Run the 3-stage council process
    stage1_results, stage2_results, stage3_result, metadata = await run_full_council(
        request.content
    )

    # Add assistant message with all stages
    storage.add_assistant_message(
        conversation_id,
        stage1_results,
        stage2_results,
        stage3_result
    )

    # Return the complete response with metadata
    return {
        "stage1": stage1_results,
        "stage2": stage2_results,
        "stage3": stage3_result,
        "metadata": metadata
    }


@app.post("/api/conversations/{conversation_id}/message/stream")
async def send_message_stream(conversation_id: str, request: SendMessageRequest):
    """
    Send a message and stream the 3-stage council process.
    Returns Server-Sent Events as each stage completes.
    """
    if checkpoint_scope.get() is None:
        raise HTTPException(status_code=410, detail="Use the budgeted Council jobs endpoint.")
    # Check if conversation exists
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")

    # Check if this is the first message
    is_first_message = len(conversation["messages"]) == 0

    if is_resuming() and len(conversation["messages"]) == 1:
        is_first_message = True

    previous = conversation["messages"]
    if is_resuming():
        previous = previous[:-1]

    effective_query = build_context_query(
        request.content, previous
    )

    async def event_generator():
        try:
            # Add user message
            if not is_resuming():
                storage.add_user_message(
                    conversation_id, request.content
                )

            # Start title generation in parallel (don't await yet)
            title_task = None
            if is_first_message:
                title_task = asyncio.create_task(generate_conversation_title(request.content))

            # Stage 1: Collect responses
            yield f"data: {json.dumps({'type': 'stage1_start'})}\n\n"
            stage1_results = await stage1_collect_responses(effective_query)
            yield f"data: {json.dumps({'type': 'stage1_complete', 'data': stage1_results})}\n\n"

            # Stage 2: Collect rankings
            yield f"data: {json.dumps({'type': 'stage2_start'})}\n\n"
            stage2_results, label_to_model = await stage2_collect_rankings(effective_query, stage1_results)
            aggregate_rankings = calculate_aggregate_rankings(stage2_results, label_to_model)
            yield f"data: {json.dumps({'type': 'stage2_complete', 'data': stage2_results, 'metadata': {'label_to_model': label_to_model, 'aggregate_rankings': aggregate_rankings}})}\n\n"

            # Stage 3: Synthesize final answer
            yield f"data: {json.dumps({'type': 'stage3_start'})}\n\n"
            stage3_result = await stage3_synthesize_final(effective_query, stage1_results, stage2_results)
            yield f"data: {json.dumps({'type': 'stage3_complete', 'data': stage3_result})}\n\n"

            # Wait for title generation if it was started
            if title_task:
                title = await title_task
                storage.update_conversation_title(conversation_id, title)
                yield f"data: {json.dumps({'type': 'title_complete', 'data': {'title': title}})}\n\n"

            # Save complete assistant message
            storage.add_assistant_message(
                conversation_id,
                stage1_results,
                stage2_results,
                stage3_result
            )

            # Send completion event
            yield f"data: {json.dumps({'type': 'complete'})}\n\n"

        except Exception as e:
            # Send error event
            yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        }
    )



COUNCIL_JOBS = {}


async def process_council_job(job, conversation_id, request):
    mode_token = council_mode.set(request.mode)
    effort_token = reasoning_intensity.set(request.reasoning)
    print(
        f"Council mode: {request.mode} | Reasoning: {request.reasoning}",
        flush=True
    )
    checkpoint_token = None
    try:
        checkpoint_token = checkpoint_scope.set(
            prepare_checkpoint(
                conversation_id, request, storage
            )
        )

        scope = checkpoint_scope.get()
        scope["budget_usd"] = request.budget_usd
        scope["daily_budget_usd"] = request.daily_budget_usd

        if is_resuming():
            print("Council recovery: resuming interrupted turn", flush=True)

        response = await send_message_stream(conversation_id, request)
        async for chunk in response.body_iterator:
            event = json.loads(chunk.removeprefix("data: ").strip())
            job["events"].append(event)
            print("Council:", event["type"], flush=True)
    except Exception as exc:
        job["events"].append({
            "type": "error",
            "message": str(exc)
        })
        print("Council error:", str(exc), flush=True)
    finally:
        if checkpoint_token is not None:
            checkpoint_scope.reset(checkpoint_token)

        council_mode.reset(mode_token)
        reasoning_intensity.reset(effort_token)
        job["done"] = True


@app.post("/api/conversations/{conversation_id}/jobs")
async def start_council_job(conversation_id: str, request: CouncilJobRequest):
    if request.resume:
        options = find_resume_options(conversation_id)

        if not any(
            option["mode"] == request.mode
            and option["reasoning"] == request.reasoning
            and option["content"] == request.content
            and option["members"] == request.members
            and option["chairman"] == request.chairman
            for option in options
        ):
            raise HTTPException(
                status_code=409,
                detail="No matching recovery checkpoint."
            )

    if storage.get_conversation(conversation_id) is None:
        raise HTTPException(status_code=404, detail="Conversation not found")

    for job in COUNCIL_JOBS.values():
        if job["conversation_id"] == conversation_id and not job["done"]:
            raise HTTPException(status_code=409, detail="Council already running")

    if not request.resume:
        previous = storage.get_conversation(conversation_id)["messages"]
        if previous and previous[-1]["role"] == "user":
            raise HTTPException(409, "Interrupted turn: resume with its original settings or open a new chat.")
    from .studio import preflight
    try:
        members = selected_models(request.members)
        validate_chair(request.chairman, members)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    await preflight(members, "chat")
    # Recheck after awaiting catalog verification; no request dispatched yet.
    if storage.get_conversation(conversation_id) is None:
        raise HTTPException(404, "Conversation not found")
    if any(j["conversation_id"] == conversation_id and not j["done"] for j in COUNCIL_JOBS.values()):
        raise HTTPException(409, "Council already running")
    if not request.resume and (previous := storage.get_conversation(conversation_id)["messages"]) and previous[-1]["role"] == "user":
        raise HTTPException(409, "Interrupted turn: resume or open a new chat.")
    if request.resume and not any(o["mode"]==request.mode and o["reasoning"]==request.reasoning and o["content"]==request.content and o["members"]==request.members and o["chairman"]==request.chairman for o in find_resume_options(conversation_id)):
        raise HTTPException(409, "Recovery options changed; refresh the chat.")
    job_id = str(uuid.uuid4())
    job = {
        "conversation_id": conversation_id,
        "events": [],
        "done": False
    }
    COUNCIL_JOBS[job_id] = job
    job["task"] = asyncio.create_task(
        process_council_job(job, conversation_id, request)
    )
    return {"job_id": job_id}


@app.get("/api/council-jobs/{job_id}")
async def get_council_job(job_id: str, after: int = 0):
    job = COUNCIL_JOBS.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    return {
        "events": job["events"][after:],
        "done": job["done"]
    }



def build_context_query(content, previous):
    if not previous:
        return content

    history = []

    for message in previous[-6:]:
        if message["role"] == "user":
            value = message.get("content", "")
        else:
            value = (
                message.get("stage3") or {}
            ).get("response", "")

        if isinstance(value, str) and value:
            if len(value) > 6000:
                value = value[:6000] + "\n[History shortened]"

            history.append({
                "role": message["role"],
                "content": value
            })

    if not history:
        return content

    return (
        "CONTINUING CONVERSATION\n"
        "Use the prior discussion as background. "
        "Preserve user-approved lyrics and decisions. "
        "Earlier AI suggestions are not automatically approved.\n\n"
        + json.dumps(history, ensure_ascii=False)
        + "\n\nCURRENT USER REQUEST:\n"
        + content
    )


def find_resume_options(conversation_id):
    conversation = storage.get_conversation(conversation_id)

    if not conversation:
        return []

    messages = conversation["messages"]

    if not messages or messages[-1]["role"] != "user":
        return []

    content = messages[-1]["content"]
    options = []

    for mode in [
        "quick", "standard", "deep",
        "maximum", "adaptive"
    ]:
        for reasoning in ["medium", "high", "maximum"]:
            for membership in ("all", "without_claude"):
                for chairman in ["auto", *selected_models(membership)]:
                    request = CouncilJobRequest(content=content, mode=mode, reasoning=reasoning, members=membership, chairman=chairman)
                    scope = prepare_checkpoint(conversation_id, request, storage)
                    count = len(list(scope["folder"].glob("*.json")))
                    if scope["resume"] and count:
                        options.append({"mode":mode, "reasoning":reasoning, "content":content,
                                        "members":membership, "chairman":chairman, "saved_responses":count})

    return options


@app.get("/api/conversations/{conversation_id}/resume-options")
async def resume_options(conversation_id: str):
    return find_resume_options(conversation_id)


@app.get("/api/artist-brief")
async def get_artist_brief():
    from pathlib import Path

    path = Path("data/artist-brief.md")

    return {
        "content": path.read_text()
        if path.exists() else ""
    }


from .music_library import router as music_router
app.include_router(music_router)
from .studio import router as studio_router
app.include_router(studio_router)


# Council Fluid V3.2 — delete conversation history only.
@app.delete("/api/conversations/{conversation_id}")
async def delete_conversation(conversation_id: str):
    from pathlib import Path
    # Conversation IDs are generated with uuid.uuid4() in this application.
    try:
        if str(uuid.UUID(conversation_id)) != conversation_id:
            raise ValueError("Noncanonical ID")
    except (ValueError, AttributeError):
        raise HTTPException(status_code=404, detail="Conversation not found")
    if any(job.get("conversation_id") == conversation_id and not job.get("done")
           for job in COUNCIL_JOBS.values()):
        raise HTTPException(status_code=409, detail="This chat is still running. Finish the request before deleting it.")
    conversation = storage.get_conversation(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    try:
        locator = getattr(storage, "get_conversation_path", None)
        if callable(locator):
            path = Path(locator(conversation_id))
        elif hasattr(storage, "DATA_DIR"):
            path = Path(storage.DATA_DIR) / (conversation_id + ".json")
        else:
            raise ValueError("Unknown conversation storage layout")
        # Never follow a symlink or delete anything outside the data directory.
        resolved = path.resolve()
        root = Path("data").resolve()
        if (path.is_symlink() or not resolved.is_relative_to(root)
                or resolved.name != conversation_id + ".json"
                or not resolved.is_file()):
            raise ValueError("Unexpected conversation path")
        persisted = json.loads(resolved.read_text(encoding="utf-8"))
        if persisted != conversation or persisted.get("id") != conversation_id:
            raise ValueError("Stored conversation mismatch")
        resolved.unlink()
    except (OSError, ValueError, TypeError, AttributeError):
        raise HTTPException(status_code=500, detail="Could not safely delete this conversation. No other data was changed.")
    return {"deleted": True, "id": conversation_id}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)
