import base64
import json
import os
import re
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel

try:
    import cactus
    CACTUS_AVAILABLE = True
    CACTUS_IMPORT_ERROR = None
except Exception as exc:
    cactus = None
    CACTUS_AVAILABLE = False
    CACTUS_IMPORT_ERROR = str(exc)

try:
    from google import genai
    GENAI_AVAILABLE = True
    GENAI_IMPORT_ERROR = None
except Exception as exc:
    genai = None
    GENAI_AVAILABLE = False
    GENAI_IMPORT_ERROR = str(exc)

app = FastAPI(title="Vaani Backend (Needle 3 + Gemini API)", version="1.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-4-hydrogen"]

LANG_META = {
    "en-IN": {
        "name": "English",
        "unknown": "I do not have that.",
    },
    "hi-IN": {
        "name": "Hindi (Devanagari script)",
        "unknown": "मेरे पास वह जानकारी नहीं है।",
    },
    "te-IN": {
        "name": "Telugu (Telugu script)",
        "unknown": "నా దగ్గర ఆ సమాచారం లేదు.",
    },
}


class ParseRequest(BaseModel):
    transcript: str
    lang: str = "en-IN"


class AnswerRequest(BaseModel):
    question: str
    lang: str = "en-IN"
    saved_records: Dict[str, Any]


class ChatRequest(BaseModel):
    question: str
    lang: str = "en-IN"


class TTSRequest(BaseModel):
    text: str
    lang: str = "en-IN"


def normalize_items(raw_text: str) -> List[str]:
    if not raw_text:
        return []
    normalized = re.sub(r"\s+(?:and|or|&)\s+", ",", raw_text, flags=re.IGNORECASE)
    parts = [p.strip() for p in re.split(r"[,،]+", normalized)]
    cleaned = [re.sub(r"^(?:some|a|an|the)\s+", "", p, flags=re.IGNORECASE).strip() for p in parts]
    return [c for c in cleaned if c]


def canonicalize_list(name: str) -> Dict[str, str]:
    cleaned = re.sub(r"^(?:my|the|a)\s+", "", (name or "").strip(), flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*list$", "", cleaned, flags=re.IGNORECASE).strip().lower()
    if cleaned in {"grocery", "groceries", "kirana", "ration"}:
        return {"listKey": "grocery", "listDisplay": "Grocery"}
    key = cleaned or "general"
    return {"listKey": key, "listDisplay": key.capitalize()}


if CACTUS_AVAILABLE:
    @cactus.tool
    def add_note(text: str) -> Dict[str, Any]:
        """Save a free-text note to memory."""
        return {"action": "add_note", "text": text.strip()}

    @cactus.tool
    def add_list_item(list_name: str, items_text: str) -> Dict[str, Any]:
        """Add one or more items to a named list such as Grocery."""
        info = canonicalize_list(list_name)
        items = normalize_items(items_text)
        return {
            "action": "add_list_item",
            "listKey": info["listKey"],
            "listDisplay": info["listDisplay"],
            "items": items,
        }

    @cactus.tool
    def add_task(title: str, due: str = "") -> Dict[str, Any]:
        """Create a task or reminder with an optional due time."""
        return {"action": "add_task", "title": title.strip(), "due": (due or "").strip()}

    @cactus.tool
    def query_memory(target: str, list_name: str = "", query_text: str = "") -> Dict[str, Any]:
        """Query saved notes, lists, or tasks. target must be list, tasks, notes, or any."""
        t_clean = (target or "any").strip().lower()
        if t_clean not in {"list", "tasks", "notes", "any"}:
            t_clean = "any"
        info = canonicalize_list(list_name) if list_name else {"listKey": "", "listDisplay": ""}
        return {
            "action": "query_memory",
            "target": t_clean,
            "listKey": info["listKey"],
            "listDisplay": info["listDisplay"],
            "queryText": (query_text or "").strip(),
        }

    TOOLS = [add_note, add_list_item, add_task, query_memory]
else:
    TOOLS = []

_agent: Optional[Any] = None
_agent_error: Optional[str] = CACTUS_IMPORT_ERROR
_gemini_client: Optional[Any] = None
_gemini_error: Optional[str] = GENAI_IMPORT_ERROR


def get_agent():
    global _agent, _agent_error
    if not CACTUS_AVAILABLE:
        return None
    if _agent is not None:
        return _agent
    try:
        _agent = cactus.Cactus(tools=TOOLS)
        _agent_error = None
        return _agent
    except Exception as exc:
        _agent_error = str(exc)
        return None


def get_gemini_client():
    global _gemini_client, _gemini_error
    if not GENAI_AVAILABLE:
        return None
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        _gemini_error = "GEMINI_API_KEY is not set"
        return None
    if _gemini_client is not None:
        return _gemini_client
    try:
        _gemini_client = genai.Client(api_key=api_key)
        _gemini_error = None
        return _gemini_client
    except Exception as exc:
        _gemini_error = str(exc)
        return None


@app.on_event("startup")
def startup_event():
    get_agent()
    get_gemini_client()


@app.get("/health")
def health():
    agent = get_agent()
    gemini = get_gemini_client()
    return {
        "status": "ok",
        "tool_engine": "cactus-needle-3",
        "answer_engine": GEMINI_MODELS[0],
        "needle_ready": agent is not None,
        "gemini_ready": gemini is not None,
        "needle_error": _agent_error,
        "gemini_error": _gemini_error,
    }


@app.post("/parse")
def parse_command(req: ParseRequest):
    """Use Cactus Needle 3 for local grammar-constrained tool calling."""
    transcript = (req.transcript or "").strip()
    if not transcript:
        return {"engine": "needle", "parsed": {"action": "reject", "reason": "empty"}}

    agent = get_agent()
    if agent is None:
        raise HTTPException(
            status_code=503,
            detail=f"Cactus Needle 3 is not ready: {_agent_error or 'unavailable'}",
        )

    try:
        result = agent.complete(transcript)
        if isinstance(result, dict):
            tool_calls = result.get("function_calls") or result.get("tool_calls")
        else:
            tool_calls = getattr(result, "function_calls", None) or getattr(result, "tool_calls", None)

        if not tool_calls:
            return {"engine": "needle", "parsed": {"action": "reject", "reason": "unsupported"}}

        # Merge multiple add_list_item calls (Needle 3 emits one call per item)
        first_call = tool_calls[0]
        fn_name = first_call.get("name") if isinstance(first_call, dict) else getattr(first_call, "name", "")
        if fn_name == "add_list_item":
            merged_items: List[str] = []
            list_name = ""
            for call in tool_calls:
                c_name = call.get("name") if isinstance(call, dict) else getattr(call, "name", "")
                c_args = call.get("arguments", {}) if isinstance(call, dict) else getattr(call, "arguments", {})
                if c_name == "add_list_item":
                    if not list_name and c_args.get("list_name"):
                        list_name = c_args["list_name"]
                    if c_args.get("items_text"):
                        merged_items.extend(normalize_items(c_args["items_text"]))
            if list_name and merged_items:
                info = canonicalize_list(list_name)
                return {
                    "engine": "needle",
                    "parsed": {
                        "action": "add_list_item",
                        "listKey": info["listKey"],
                        "listDisplay": info["listDisplay"],
                        "items": merged_items,
                    },
                }

        args = first_call.get("arguments", {}) if isinstance(first_call, dict) else getattr(first_call, "arguments", {})

        if fn_name == "add_note" and args.get("text"):
            return {"engine": "needle", "parsed": add_note(args["text"])}
        if fn_name == "add_task" and args.get("title"):
            return {"engine": "needle", "parsed": add_task(args["title"], args.get("due", ""))}
        if fn_name == "query_memory":
            return {
                "engine": "needle",
                "parsed": query_memory(
                    args.get("target", "any"),
                    args.get("list_name", ""),
                    args.get("query_text", ""),
                ),
            }

        return {"engine": "needle", "parsed": {"action": "reject", "reason": "unsupported"}}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Needle execution error: {exc}")


@app.post("/answer")
def generate_answer(req: AnswerRequest):
    """Use Gemini API (gemini-4-hydrogen) to synthesize a grounded spoken answer from saved records."""
    meta = LANG_META.get(req.lang, LANG_META["en-IN"])

    if not req.saved_records or not req.saved_records.get("found"):
        return {"engine": "grounded-guard", "answer": meta["unknown"]}

    client = get_gemini_client()
    if client is None:
        raise HTTPException(
            status_code=503,
            detail=f"Gemini API is not ready: {_gemini_error or 'unavailable'}",
        )

    system_instruction = (
        "You are Vaani, a voice-first memory assistant. "
        "STRICT RULES:\n"
        "1. Answer ONLY using the JSON saved_records provided in the prompt. Never invent, assume, or add any fact.\n"
        f"2. Respond in {meta['name']} in 1-2 short, clear sentences suitable for voice playback.\n"
        f"3. If saved_records does not contain the answer, reply with the exact text: {meta['unknown']}"
    )

    prompt = (
        f"User question ({req.lang}): {req.question}\n\n"
        f"saved_records:\n{json.dumps(req.saved_records, ensure_ascii=False)}"
    )

    last_exc: Optional[Exception] = None
    for model_name in GEMINI_MODELS:
        try:
            interaction = client.interactions.create(
                model=model_name,
                system_instruction=system_instruction,
                input=prompt,
                store=False,
            )
            answer_text = (getattr(interaction, "output_text", None) or "").strip()
            if answer_text:
                return {"engine": model_name, "answer": answer_text}
        except Exception as exc:
            last_exc = exc
            continue

    raise HTTPException(status_code=503, detail=f"Gemini API error: {last_exc}")


@app.post("/tts")
def synthesize_speech(req: TTSRequest):
    """Use Gemini 3.8 Flash Lite TTS (v1beta) to generate realistic speech audio for English, Hindi, and Telugu."""
    text = (req.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Empty text")

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not GENAI_AVAILABLE or not api_key:
        raise HTTPException(status_code=503, detail="Gemini TTS is not configured")

    try:
        tts_client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})
        interaction = tts_client.interactions.create(
            model="gemini-3.8-flash-lite-tts",
            input=text,
            response_modalities=["audio"],
            store=False,
        )
        audio = getattr(interaction, "output_audio", None)
        if not audio or not getattr(audio, "data", None):
            raise HTTPException(status_code=502, detail="Empty audio from Gemini TTS")

        raw_data = audio.data
        audio_bytes = base64.b64decode(raw_data) if isinstance(raw_data, str) else bytes(raw_data)
        mime_type = getattr(audio, "mime_type", None) or "audio/wav"
        return Response(content=audio_bytes, media_type=mime_type)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Gemini TTS error: {exc}")


@app.post("/chat")
def assistant_chat(req: ChatRequest):
    """Use Gemini API to answer general knowledge / assistant questions in the user's language."""
    question = (req.question or "").strip()
    if not question:
        raise HTTPException(status_code=400, detail="Empty question")

    meta = LANG_META.get(req.lang, LANG_META["en-IN"])
    client = get_gemini_client()
    if client is None:
        raise HTTPException(
            status_code=503,
            detail=f"Gemini API is not ready: {_gemini_error or 'unavailable'}",
        )

    system_instruction = (
        "You are Vaani, a capable, friendly, and honest voice-first AI assistant. "
        "You can answer any general knowledge question, explain concepts, help brainstorm, and create drafts, plans, messages, or ideas. "
        f"Respond in {meta['name']} in 1-4 clear, natural sentences suitable for voice playback. "
        "If a question requires live real-time data you do not have (like today's live stock price or current weather), say so honestly."
    )

    last_exc: Optional[Exception] = None
    for model_name in GEMINI_MODELS:
        try:
            interaction = client.interactions.create(
                model=model_name,
                system_instruction=system_instruction,
                input=question,
                store=False,
            )
            answer_text = (getattr(interaction, "output_text", None) or "").strip()
            if answer_text:
                return {"engine": model_name, "answer": answer_text}
        except Exception as exc:
            last_exc = exc
            continue

    raise HTTPException(status_code=503, detail=f"Gemini API error: {last_exc}")


@app.post("/tts")
def synthesize_speech(req: TTSRequest):
    """Use Gemini 3.8 Flash Lite TTS (v1beta) to generate realistic speech audio for English, Hindi, and Telugu."""
    text = (req.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Empty text")

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not GENAI_AVAILABLE or not api_key:
        raise HTTPException(status_code=503, detail="Gemini TTS is not configured")

    try:
        tts_client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})
        interaction = tts_client.interactions.create(
            model="gemini-3.8-flash-lite-tts",
            input=text,
            response_modalities=["audio"],
            store=False,
        )
        audio = getattr(interaction, "output_audio", None)
        if not audio or not getattr(audio, "data", None):
            raise HTTPException(status_code=502, detail="Empty audio from Gemini TTS")

        raw_data = audio.data
        audio_bytes = base64.b64decode(raw_data) if isinstance(raw_data, str) else bytes(raw_data)
        mime_type = getattr(audio, "mime_type", None) or "audio/wav"
        return Response(content=audio_bytes, media_type=mime_type)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Gemini TTS error: {exc}")
