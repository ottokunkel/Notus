from __future__ import annotations

import json
import os
from pathlib import Path

import yaml
from dotenv import load_dotenv
from flask import Flask, Response, abort, jsonify, request, send_from_directory, stream_with_context
from jinja2 import Environment, FileSystemLoader, select_autoescape

from .build import SITE_DIR, ROOT, build_site

load_dotenv(ROOT / ".env")


def load_config() -> dict:
    config_path = ROOT / "config.yaml"
    if not config_path.exists():
        return {}
    with config_path.open() as handle:
        return yaml.safe_load(handle) or {}


def create_app() -> Flask:
    config = load_config()
    prompt_env = Environment(
        loader=FileSystemLoader(ROOT / "prompts"),
        autoescape=select_autoescape(enabled_extensions=()),
    )
    app = Flask(__name__, static_folder=None)

    @app.get("/")
    def index() -> Response:
        ensure_site()
        return send_from_directory(SITE_DIR, "index.html")

    @app.get("/static/<path:path>")
    def static_files(path: str) -> Response:
        return send_from_directory(ROOT / "static", path)

    @app.post("/api/chat")
    def chat() -> Response:
        import requests

        api_key = os.environ.get("OPENROUTER_API_KEY")
        if not api_key:
            return jsonify({"error": "OPENROUTER_API_KEY is not set"}), 500

        body = request.get_json(force=True) or {}
        history = body.get("messages", [])
        if not isinstance(history, list):
            return jsonify({"error": "messages must be a list"}), 400

        system_prompt = prompt_env.get_template("tutor.j2").render(
            site_title=config.get("site_title", "Notus"),
            site_subtitle=config.get("site_subtitle", ""),
            site_description=config.get("site_description", ""),
        )
        system_messages = [{"role": "system", "content": system_prompt}]

        page_context = body.get("page_context")
        if isinstance(page_context, dict):
            parts = ["The learner is currently viewing this page in the Notus site."]
            if page_context.get("title"):
                parts.append(f"Page title: {page_context['title']}")
            if page_context.get("url"):
                parts.append(f"Path: {page_context['url']}")
            if page_context.get("headings"):
                parts.append("Outline:\n" + str(page_context["headings"]))
            if page_context.get("text"):
                parts.append("Page text (may be truncated):\n" + str(page_context["text"]))
            parts.append(
                "Use this as ambient context for what the learner is looking at; "
                "do not quote it verbatim unless asked."
            )
            system_messages.append({"role": "system", "content": "\n\n".join(parts)})

        req_max_tokens = body.get("max_tokens")
        default_max = config.get("max_tokens", 2048)
        if isinstance(req_max_tokens, int) and req_max_tokens > 0:
            max_tokens = max(64, min(req_max_tokens, 8192))
        else:
            max_tokens = default_max

        payload = {
            "model": config.get("model", "google/gemini-3.1-flash-lite-preview"),
            "messages": [*system_messages, *history],
            "temperature": config.get("temperature", 0.4),
            "max_tokens": max_tokens,
            "stream": True,
        }

        upstream = requests.post(
            "https://openrouter.ai/api/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
                "Accept": "text/event-stream",
                "HTTP-Referer": request.host_url,
                "X-Title": config.get("tutor_title", "Study Assistant"),
            },
            json=payload,
            stream=True,
            timeout=300,
        )
        if upstream.status_code >= 400:
            return jsonify({"error": upstream.text}), upstream.status_code

        upstream.encoding = "utf-8"

        def generate():
            try:
                for raw in upstream.iter_lines(decode_unicode=True):
                    if not raw or not raw.startswith("data:"):
                        continue
                    data = raw[5:].strip()
                    if data == "[DONE]":
                        yield "event: done\ndata: {}\n\n"
                        break
                    try:
                        obj = json.loads(data)
                        delta = obj["choices"][0].get("delta", {}).get("content")
                    except (ValueError, KeyError, IndexError):
                        continue
                    if delta:
                        yield f"data: {json.dumps({'delta': delta})}\n\n"
            finally:
                upstream.close()

        return Response(
            stream_with_context(generate()),
            mimetype="text/event-stream; charset=utf-8",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.get("/<path:path>")
    def site_files(path: str) -> Response:
        ensure_site()
        candidate = SITE_DIR / path
        if candidate.is_dir():
            candidate = candidate / "index.html"
        if not candidate.exists():
            abort(404)
        return send_from_directory(candidate.parent, candidate.name)

    return app


def ensure_site() -> None:
    if not (SITE_DIR / "index.html").exists():
        build_site()


def main(host: str = "127.0.0.1", port: int = 5050, debug: bool = True) -> None:
    ensure_site()
    app = create_app()
    app.run(host=host, port=port, debug=debug)
