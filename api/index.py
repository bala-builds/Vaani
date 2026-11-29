import os
import sys

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIDECAR_DIR = os.path.join(ROOT_DIR, "sidecar")
if SIDECAR_DIR not in sys.path:
    sys.path.insert(0, SIDECAR_DIR)

from server import app as sidecar_app  # noqa: E402


class StripApiPrefixMiddleware:
    """Strip /api prefix so Vercel /api/* requests match FastAPI routes."""

    def __init__(self, asgi_app):
        self.asgi_app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope.get("type") in {"http", "websocket"}:
            path = scope.get("path", "")
            if path == "/api":
                scope = dict(scope, path="/")
            elif path.startswith("/api/"):
                scope = dict(scope, path=path[4:])
        await self.asgi_app(scope, receive, send)


app = StripApiPrefixMiddleware(sidecar_app)
