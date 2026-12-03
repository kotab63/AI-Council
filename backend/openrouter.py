"""OpenRouter API client for making LLM requests."""

import httpx
from typing import List, Dict, Any, Optional
from .config import OPENROUTER_API_KEY, OPENROUTER_API_URL


async def query_model(
    model: str,
    messages: List[Dict[str, str]],
    timeout: float = 120.0
) -> Optional[Dict[str, Any]]:
    """
    Query a single model via OpenRouter API.

    Args:
        model: OpenRouter model identifier (e.g., "openai/gpt-4o")
        messages: List of message dicts with 'role' and 'content'
        timeout: Request timeout in seconds

    Returns:
        Response dict with 'content' and optional 'reasoning_details', or None if failed
    """
    headers = {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
    }

    payload = {
        "model": model,
        "messages": messages,
    }

    reasoning_levels = {
        "openai/gpt-6.2-astra": "max",
        "anthropic/claude-fable-5.2": "max",
        "google/gemini-4-carbon": "high",
        "x-ai/grok-4.7": "xhigh",
    }

    if model not in reasoning_levels:
        raise RuntimeError(
            f"No verified reasoning setting for {model}"
        )

    from .council_options import select_effort
    effort = select_effort(reasoning_levels[model])

    payload["reasoning"] = {
        "effort": effort
    }

    payload["provider"] = {
        "require_parameters": True,
        "allow_fallbacks": True
    }

    timeout = max(timeout, 900.0)

    print(
        f"Council request: {model} | Reasoning: {effort}",
        flush=True
    )

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post(
                OPENROUTER_API_URL,
                headers=headers,
                json=payload
            )
            data = response.json()

            if data.get("error"):
                error = data["error"]
                print(
                    f"OpenRouter error for {model}: "
                    f"{error.get('code')} - {error.get('message')}",
                    flush=True
                )
                return None

            response.raise_for_status()

            choices = data.get("choices")

            if not choices:
                print(
                    f"No choices returned for {model}. "
                    f"Response fields: {list(data.keys())}",
                    flush=True
                )
                return None

            choice = choices[0]

            if choice.get("error"):
                print(
                    f"Provider error for {model}: "
                    f"{choice['error']}",
                    flush=True
                )
                return None

            message = choice.get("message") or {}

            if not message.get("content"):
                print(
                    f"Empty answer from {model}. "
                    f"Finish reason: {choice.get('finish_reason')}",
                    flush=True
                )
                return None

            print(
                f"Successful response: {model}",
                flush=True
            )

            return {
                'content': message.get('content'),
                'reasoning_details': message.get('reasoning_details')
            }

    except Exception as e:
        print(f"Error querying model {model}: {e}")
        return None


async def query_models_parallel(
    models: List[str],
    messages: List[Dict[str, str]]
) -> Dict[str, Optional[Dict[str, Any]]]:
    """
    Query multiple models in parallel.

    Args:
        models: List of OpenRouter model identifiers
        messages: List of message dicts to send to each model

    Returns:
        Dict mapping model identifier to response dict (or None if failed)
    """
    import asyncio

    # Create tasks for all models
    tasks = [query_model(model, messages) for model in models]

    # Wait for all to complete
    responses = await asyncio.gather(*tasks)

    # Map models to their responses
    return {model: response for model, response in zip(models, responses)}
