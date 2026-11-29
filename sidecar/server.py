import asyncio
import hashlib
import io
import json
import os
import re
from collections import OrderedDict
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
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

# Override with GEMINI_MODELS="model-a,model-b" (comma separated, tried in order).
# Defaults are free-tier models listed at https://aistudio.google.com/docs/models
GEMINI_MODELS = [
    m.strip()
    for m in os.environ.get("GEMINI_MODELS", "gemini-3.5-flash-lite,gemini-2.5-flash,gemini-3.8-flash").split(",")
    if m.strip()
]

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


class ChatTurn(BaseModel):
    role: str  # "user" or "assistant"
    text: str


class ChatRequest(BaseModel):
    question: str
    lang: str = "en-IN"
    history: List[ChatTurn] = []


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
        _gemini_client = genai.Client(api_key=api_key, http_options={"timeout": 12000})
        _gemini_error = None
        return _gemini_client
    except Exception as exc:
        _gemini_error = str(exc)
        return None


@app.on_event("startup")
async def startup_event():
    get_agent()
    get_gemini_client()
    asyncio.create_task(_prewarm_tts())


async def _prewarm_tts():
    phrases = [
        ("en-IN", "Hello! I am Vaani. I can answer any question, create drafts or ideas, open web/mobile apps, and save your notes, lists, and tasks."),
        ("hi-IN", "नमस्ते! मैं वाणी हूँ। मैं आपके किसी भी सवाल का जवाब दे सकती हूँ, नया कंटेंट बना सकती हूँ, ऐप्स खोल सकती हूँ, और आपके नोट्स, लिस्ट व कार्य सेव कर सकती हूँ।"),
        ("te-IN", "నమస్కారం! నేను వాణిని. నేను ఏ ప్రశ్నకైనా సమాధానం చెప్పగలను, కొత్త కంటెంట్ సృష్టించగలను, యాప్‌లు తెరవగలను, మరియు మీ నోట్స్, జాబితాలు, పనులు సేవ్ చేయగలను."),
    ]
    for lang, text in phrases:
        key = _tts_cache_key(lang, text)
        if key not in _tts_cache:
            try:
                audio, _ = await _synthesize_tts_bytes(text, lang)
                _tts_cache_put(key, audio)
            except Exception:
                pass


@app.get("/health")
def health():
    agent = get_agent()
    gemini = get_gemini_client()
    return {
        "status": "ok",
        "tts_engines": TTS_ENGINES,
        "tts_ready": True,
        "tool_engine": "cactus-needle-3",
        "answer_engine": GEMINI_MODELS[0] if GEMINI_MODELS else None,
        "needle_ready": agent is not None,
        "gemini_ready": gemini is not None,
        "assistant_ready": gemini is not None,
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
        if hasattr(agent, "reset"):
            agent.reset()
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
            if re.match(
                r"^(?:hi|hello|hey|namaste|good\s+(?:morning|afternoon|evening)|thanks?|thank\s+you)[\s!.?]*$",
                transcript,
                re.IGNORECASE,
            ):
                return {"engine": "needle", "parsed": {"action": "reject", "reason": "unsupported"}}
            return {"engine": "needle", "parsed": add_note(args["text"])}
        if fn_name == "add_task" and args.get("title"):
            return {"engine": "needle", "parsed": add_task(args["title"], args.get("due", ""))}
        if fn_name == "query_memory":
            parsed_q = query_memory(
                args.get("target", "any"),
                args.get("list_name", ""),
                args.get("query_text", ""),
            )
            if (
                parsed_q["target"] == "any"
                and not parsed_q["listKey"]
                and not parsed_q["queryText"]
                and not re.search(
                    r"\b(notes?|lists?|tasks?|to-?dos?|reminders?|saved|memory|remember)\b",
                    transcript,
                    re.IGNORECASE,
                )
            ):
                return {"engine": "needle", "parsed": {"action": "reject", "reason": "unsupported"}}
            return {"engine": "needle", "parsed": parsed_q}

        return {"engine": "needle", "parsed": {"action": "reject", "reason": "unsupported"}}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Needle execution error: {exc}")


_LIVE_SEARCH_RE = re.compile(
    r"\b(weather|temperature|rain|forecast|news|score|scores|match|price|prices|stock|stocks|rate|gold|silver|dollar|rupee|bitcoin|crypto|today|yesterday|latest|current|currently|right now|live|who won|winner|trending|release date|time in|search|google|internet|online)\b"
    r"|मौसम|ताजा|खबर|आज|भाव|स्कोर|ధర|వాతావరణం|వార్తలు|ఈరోజు",
    re.IGNORECASE,
)


def _gemini_search_generate(system_instruction: str, contents: Any) -> Optional[Dict[str, str]]:
    """Run Gemini 2.5 Flash with live Google Search grounding (requires v1beta)."""
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not GENAI_AVAILABLE or not api_key:
        return None
    try:
        from google.genai import types as genai_types

        search_client = genai.Client(
            api_key=api_key,
            http_options={"api_version": "v1beta", "timeout": 12000},
        )
        resp = search_client.models.generate_content(
            model="gemini-2.5-flash",
            contents=contents,
            config=genai_types.GenerateContentConfig(
                system_instruction=system_instruction,
                tools=[genai_types.Tool(google_search=genai_types.GoogleSearch())],
                thinking_config=genai_types.ThinkingConfig(thinking_budget=0),
                max_output_tokens=160,
            ),
        )
        text = (getattr(resp, "text", None) or "").strip()
        if text:
            return {"engine": "gemini-2.5-flash+search", "answer": text}
    except Exception:
        return None
    return None


def _gemini_generate(system_instruction: str, contents: Any, use_search: bool = False) -> Dict[str, str]:
    """Call Gemini with the configured models, in order. Raises HTTPException with a machine-readable code."""
    if use_search:
        searched = _gemini_search_generate(system_instruction, contents)
        if searched:
            return searched

    client = get_gemini_client()
    if client is None:
        code = "no_key" if not os.environ.get("GEMINI_API_KEY", "").strip() else "client_error"
        raise HTTPException(
            status_code=503,
            detail={"code": code, "message": f"Gemini API is not ready: {_gemini_error or 'unavailable'}"},
        )

    last_exc: Optional[Exception] = None
    for model_name in GEMINI_MODELS:
        # 1) Interactions API (what this project was first written against)
        try:
            if hasattr(client, "interactions"):
                interaction = client.interactions.create(
                    model=model_name,
                    system_instruction=system_instruction,
                    input=contents if isinstance(contents, str) else json.dumps(contents, ensure_ascii=False),
                    store=False,
                )
                text = (getattr(interaction, "output_text", None) or "").strip()
                if text:
                    return {"engine": model_name, "answer": text}
        except Exception as exc:
            last_exc = exc
        # 2) Classic generate_content API as a second route for the same model
        try:
            from google.genai import types as genai_types

            resp = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=genai_types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    max_output_tokens=100,
                ),
            )
            text = (getattr(resp, "text", None) or "").strip()
            if text:
                return {"engine": model_name, "answer": text}
        except Exception as exc:
            last_exc = exc

    msg = str(last_exc) if last_exc else "empty response"
    code = "quota" if any(k in msg.lower() for k in ("429", "quota", "resource_exhausted", "rate")) else "gemini_error"
    if any(k in msg.lower() for k in ("api key", "api_key_invalid", "permission", "401", "403")):
        code = "bad_key"
    raise HTTPException(status_code=503, detail={"code": code, "message": f"Gemini API error: {msg[:300]}"})


@app.post("/answer")
def generate_answer(req: AnswerRequest):
    """Synthesize a grounded spoken answer from the user's saved records (Gemini)."""
    meta = LANG_META.get(req.lang, LANG_META["en-IN"])

    if not req.saved_records or not req.saved_records.get("found"):
        return {"engine": "grounded-guard", "answer": meta["unknown"]}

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
    return _gemini_generate(system_instruction, prompt)


@app.post("/chat")
def assistant_chat(req: ChatRequest):
    """General assistant: answers any question in the user's selected language (Gemini)."""
    question = (req.question or "").strip()
    if not question:
        raise HTTPException(status_code=400, detail="Empty question")
    meta = LANG_META.get(req.lang, LANG_META["en-IN"])

    system_instruction = (
        "You are Vaani, a capable, friendly and honest voice-first AI assistant for people in India. "
        "Your specialties are voice-first personal memory (saving and searching notes, named lists like Grocery, and tasks or reminders with due times) in English, Hindi, and Telugu with confirm-before-save, plus answering general questions and searching the live internet via Google Search for real-time weather, news, scores, and prices. "
        "Answer any question: general knowledge, explanations, maths, writing, planning, advice, coding help, translation, and live information. "
        f"Reply in {meta['name']} unless the user clearly asks for another language. "
        "Give a direct, complete answer. Keep it short and natural for voice playback (1-2 concise sentences unless the user asks for details); "
        "use plain sentences, no markdown, no bullet symbols, no emojis. "
        "Never claim to have saved or changed anything: saving notes, lists and tasks is done by the app after the user confirms."
    )
    turns = [{"role": "user" if t.role == "user" else "model", "parts": [{"text": t.text[:1500]}]} for t in req.history[-6:]]
    if turns:
        turns.append({"role": "user", "parts": [{"text": question}]})
        # The interactions route takes a string, so flatten the short history for it.
        flat = "\n".join(f"{'User' if t['role'] == 'user' else 'Vaani'}: {t['parts'][0]['text']}" for t in turns)
        contents: Any = flat
    else:
        contents = question
    return _gemini_generate(system_instruction, contents, use_search=bool(_LIVE_SEARCH_RE.search(question)))


# ---------------------------------------------------------------------------
# Text to speech: free, no API key. Unofficial endpoints, no uptime guarantee:
#   1. gTTS  (Google Translate voice)         - default, what "Google TTS" means here
#   2. edge-tts (Microsoft neural voices)     - automatic second route if gTTS fails
# Override the order with TTS_ENGINES="edge,gtts".
# ---------------------------------------------------------------------------
TTS_ENGINES = [e.strip() for e in os.environ.get("TTS_ENGINES", "edge,gtts").split(",") if e.strip()]

GTTS_LANG = {"en-IN": ("en", "co.in"), "hi-IN": ("hi", "co.in"), "te-IN": ("te", "co.in")}
EDGE_VOICE = {
    "en-IN": "en-IN-NeerjaExpressiveNeural",
    "hi-IN": "hi-IN-SwaraNeural",
    "te-IN": "te-IN-ShrutiNeural",
}
_tts_cache: "OrderedDict[str, bytes]" = OrderedDict()
TTS_CACHE_MAX = 64


def _clean_for_speech(text: str) -> str:
    text = re.sub(r"https?://\S+", "", text)
    text = re.sub(r"[*_`#>]+", "", text)
    return re.sub(r"\s+", " ", text).strip()[:1800]


def _tts_gtts(text: str, lang: str) -> bytes:
    from gtts import gTTS

    code, tld = GTTS_LANG.get(lang, GTTS_LANG["en-IN"])
    buf = io.BytesIO()
    gTTS(text=text, lang=code, tld=tld).write_to_fp(buf)
    return buf.getvalue()


async def _tts_edge(text: str, lang: str) -> bytes:
    import edge_tts

    voice = EDGE_VOICE.get(lang, EDGE_VOICE["en-IN"])
    out = bytearray()
    async for chunk in edge_tts.Communicate(text, voice).stream():
        if chunk.get("type") == "audio":
            out.extend(chunk["data"])
    return bytes(out)


def _tts_cache_key(lang: str, text: str) -> str:
    return hashlib.sha1(f"{lang}|{text}".encode("utf-8")).hexdigest()


def _tts_cache_put(key: str, audio: bytes) -> None:
    _tts_cache[key] = audio
    while len(_tts_cache) > TTS_CACHE_MAX:
        _tts_cache.popitem(last=False)


async def _synthesize_tts_bytes(text: str, lang: str, skip_engines: Optional[set] = None) -> tuple[bytes, str]:
    errors: List[str] = []
    for engine in TTS_ENGINES:
        if skip_engines and engine in skip_engines:
            continue
        try:
            if engine == "gtts":
                audio = await asyncio.wait_for(asyncio.to_thread(_tts_gtts, text, lang), timeout=15)
            elif engine == "edge":
                audio = await asyncio.wait_for(_tts_edge(text, lang), timeout=15)
            else:
                continue
            if audio:
                return audio, engine
        except Exception as exc:
            errors.append(f"{engine}: {str(exc)[:120]}")
    raise HTTPException(status_code=503, detail={"code": "tts_unavailable", "message": "; ".join(errors) or "no engine"})


@app.get("/tts")
async def stream_speech(text: str = Query(...), lang: str = Query("en-IN")):
    """Stream natural-voice MP3 for low-latency <audio> playback."""
    cleaned = _clean_for_speech(text)
    if not cleaned:
        raise HTTPException(status_code=400, detail="Empty text")

    key = _tts_cache_key(lang, cleaned)
    if key in _tts_cache:
        _tts_cache.move_to_end(key)
        return Response(content=_tts_cache[key], media_type="audio/mpeg", headers={"X-TTS-Engine": "cache"})

    if TTS_ENGINES and TTS_ENGINES[0] == "edge":
        import edge_tts

        voice = EDGE_VOICE.get(lang, EDGE_VOICE["en-IN"])
        comm = edge_tts.Communicate(cleaned, voice)
        stream_iter = comm.stream().__aiter__()
        first_chunk = None
        try:
            async for chunk in stream_iter:
                if chunk.get("type") == "audio" and chunk.get("data"):
                    first_chunk = chunk["data"]
                    break
        except Exception:
            first_chunk = None

        if first_chunk:
            async def audio_gen():
                buf = bytearray(first_chunk)
                yield first_chunk
                try:
                    async for chunk in stream_iter:
                        if chunk.get("type") == "audio" and chunk.get("data"):
                            data = chunk["data"]
                            buf.extend(data)
                            yield data
                finally:
                    if buf:
                        _tts_cache_put(key, bytes(buf))

            return StreamingResponse(audio_gen(), media_type="audio/mpeg", headers={"X-TTS-Engine": "edge"})

    audio, engine = await _synthesize_tts_bytes(
        cleaned, lang, skip_engines={"edge"} if TTS_ENGINES and TTS_ENGINES[0] == "edge" else None
    )
    _tts_cache_put(key, audio)
    return Response(content=audio, media_type="audio/mpeg", headers={"X-TTS-Engine": engine})


@app.post("/tts")
async def synthesize_speech(req: TTSRequest):
    """Natural-voice MP3 for English, Hindi and Telugu. Keyless."""
    text = _clean_for_speech(req.text or "")
    if not text:
        raise HTTPException(status_code=400, detail="Empty text")

    key = _tts_cache_key(req.lang, text)
    if key in _tts_cache:
        _tts_cache.move_to_end(key)
        return Response(content=_tts_cache[key], media_type="audio/mpeg", headers={"X-TTS-Engine": "cache"})

    audio, engine = await _synthesize_tts_bytes(text, req.lang)
    _tts_cache_put(key, audio)
    return Response(content=audio, media_type="audio/mpeg", headers={"X-TTS-Engine": engine})
