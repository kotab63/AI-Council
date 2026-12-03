from contextvars import ContextVar

council_mode = ContextVar("council_mode", default="deep")
reasoning_intensity = ContextVar(
    "reasoning_intensity", default="maximum"
)

PLANNED_CALLS = {
    "quick": 5,
    "standard": 9,
    "deep": 13,
}

def select_effort(maximum):
    intensity = reasoning_intensity.get()
    if intensity == "maximum":
        return maximum
    if intensity in ("medium", "high"):
        return intensity
    raise ValueError("Invalid reasoning intensity")
