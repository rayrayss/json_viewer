#!/usr/bin/env python3
"""Serve the standalone prediction viewer with local JSON files."""

from __future__ import annotations

import argparse
import json
import mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse


APP_DIR = Path(__file__).resolve().parent
DEFAULT_PREDICTIONS = APP_DIR / "prediction" / "predictions.json"
DEFAULT_SUMMARY = APP_DIR / "prediction" / "summary.json"


def read_json(path: Path, fallback):
  if not path or not path.exists():
    return fallback
  with path.open("r", encoding="utf-8") as f:
    return json.load(f)


class ViewerHandler(BaseHTTPRequestHandler):
  predictions_path: Path
  summary_path: Path
  static_dir: Path = APP_DIR

  def log_message(self, fmt, *args):
    return

  def send_json(self, payload, status=200):
    body = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
    self.send_response(status)
    self.send_header("Content-Type", "application/json; charset=utf-8")
    self.send_header("Content-Length", str(len(body)))
    self.end_headers()
    self.wfile.write(body)

  def send_static(self, rel_path: str):
    target = (self.static_dir / rel_path.lstrip("/")).resolve()
    if target == self.static_dir:
      target = self.static_dir / "index.html"
    if self.static_dir not in target.parents and target != self.static_dir:
      self.send_error(403)
      return
    if not target.exists() or target.is_dir():
      self.send_error(404)
      return
    body = target.read_bytes()
    content_type = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
    self.send_response(200)
    self.send_header("Content-Type", content_type)
    self.send_header("Content-Length", str(len(body)))
    self.end_headers()
    self.wfile.write(body)

  def do_GET(self):
    parsed = urlparse(self.path)
    if parsed.path == "/api/data":
      self.send_json(read_json(self.predictions_path, []))
      return
    if parsed.path == "/api/summary":
      self.send_json(read_json(self.summary_path, {}))
      return
    if parsed.path == "/api/config":
      self.send_json(
        {
          "predictions": str(self.predictions_path),
          "summary": str(self.summary_path) if self.summary_path else "",
          "translation_enabled": False,
        }
      )
      return
    if parsed.path == "/api/pretranslate":
      self.send_json({"translated": 0, "errors": []})
      return
    self.send_static(parsed.path)

  def do_POST(self):
    parsed = urlparse(self.path)
    if parsed.path != "/api/translate":
      self.send_error(404)
      return
    length = int(self.headers.get("Content-Length", "0") or "0")
    raw_body = self.rfile.read(length)
    try:
      payload = json.loads(raw_body or b"{}")
    except json.JSONDecodeError:
      payload = parse_qs(raw_body.decode("utf-8"))
    text = payload.get("text", "")
    if isinstance(text, list):
      text = text[0] if text else ""
    self.send_json({"zh": text, "translated": False})


def main():
  parser = argparse.ArgumentParser(description="Serve the standalone JSON prediction viewer.")
  parser.add_argument("--predictions", type=Path, default=DEFAULT_PREDICTIONS)
  parser.add_argument("--summary", type=Path, default=DEFAULT_SUMMARY)
  parser.add_argument("--host", default="127.0.0.1")
  parser.add_argument("--port", type=int, default=8765)
  args = parser.parse_args()

  ViewerHandler.predictions_path = args.predictions.resolve()
  ViewerHandler.summary_path = args.summary.resolve() if args.summary else Path()
  server = ThreadingHTTPServer((args.host, args.port), ViewerHandler)
  print(f"Serving {APP_DIR} at http://{args.host}:{args.port}")
  print(f"predictions: {ViewerHandler.predictions_path}")
  print(f"summary: {ViewerHandler.summary_path}")
  try:
    server.serve_forever()
  except KeyboardInterrupt:
    pass


if __name__ == "__main__":
  main()
