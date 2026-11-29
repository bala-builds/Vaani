"""Test helper: runs the real sidecar app but replaces the Gemini call with a canned answer,
so /chat can be exercised end to end without an API key. Real gTTS/edge-tts still run.
Usage: python tests/stub_server.py   (serves on :8000)"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "sidecar"))
import server
import uvicorn


def fake(system_instruction, contents, **kwargs):
    q = contents if isinstance(contents, str) else str(contents)
    return {"engine": "stub", "answer": "Paris is the capital of France." if "France" in q else "This is a stub answer for testing."}


server._gemini_generate = fake
if __name__ == "__main__":
    uvicorn.run(server.app, host="127.0.0.1", port=8000)
