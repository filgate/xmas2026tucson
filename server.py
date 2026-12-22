#!/usr/bin/env python3
"""Zero-dependency HTTP server + JSON persistence for Family Christmas 2026."""

import json
import os
import threading
import time
import uuid
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
SEED_FILE = BASE_DIR / "seed_data.json"
DATA_FILE = BASE_DIR / "data.json"

STATE_LOCK = threading.Lock()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def load_state() -> dict:
    if not DATA_FILE.exists():
        seed = json.loads(SEED_FILE.read_text(encoding="utf-8"))
        DATA_FILE.write_text(json.dumps(seed, indent=2), encoding="utf-8")
        return seed
    return json.loads(DATA_FILE.read_text(encoding="utf-8"))


def save_state(state: dict) -> None:
    tmp = DATA_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2), encoding="utf-8")
    tmp.replace(DATA_FILE)


class FamilyHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def log_message(self, format, *args):
        pass

    def _send_json(self, data: dict, status: int = 200) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def do_GET(self):
        if self.path.split("?")[0] == "/api/state":
            with STATE_LOCK:
                state = load_state()
            self._send_json(state)
            return
        if self.path.split("?")[0] == "/api/places":
            parsed = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(parsed.query)
            q = (qs.get("q") or [""])[0].strip()
            results = []
            if len(q) >= 2:
                try:
                    url = (
                        "https://photon.komoot.io/api/?q="
                        + urllib.parse.quote(q)
                        + "&lat=32.2226&lon=-110.9747&bbox=-111.3,31.95,-110.65,32.5&limit=6&lang=en"
                    )
                    req = urllib.request.Request(url, headers={"User-Agent": "FamilyChristmas2026/1.0"})
                    with urllib.request.urlopen(req, timeout=5) as resp:
                        data = json.loads(resp.read().decode("utf-8"))
                    seen = set()
                    for feat in data.get("features") or []:
                        p = feat.get("properties") or {}
                        street_part = " ".join(x for x in [p.get("housenumber"), p.get("street")] if x)
                        title = p.get("name") or street_part or p.get("city") or "Tucson, AZ"
                        parts = []
                        if p.get("name") and street_part:
                            parts.append(street_part)
                        for k in ("city", "state", "postcode"):
                            if p.get(k):
                                parts.append(p[k])
                        sub = ", ".join(parts)
                        full = ", ".join(x for x in [title, sub] if x)
                        if full and full not in seen:
                            seen.add(full)
                            results.append({"title": title, "sub": sub, "full": full})
                except Exception:
                    pass
            self._send_json({"results": results})
            return
        if self.path == "/":
            self.path = "/index.html"
        super().do_GET()

    def do_POST(self):
        path = self.path.split("?")[0]
        try:
            body = self._read_json_body()
        except Exception:
            self._send_json({"error": "Invalid JSON"}, status=HTTPStatus.BAD_REQUEST)
            return

        if path == "/api/toggle-person":
            kind = body.get("kind")
            item_id = body.get("id")
            field = body.get("field")
            person = (body.get("person") or "").strip()
            if kind not in ("itinerary", "meals", "ideas") or not item_id or not field or not person:
                self._send_json({"error": "Missing parameters"}, status=HTTPStatus.BAD_REQUEST)
                return

            with STATE_LOCK:
                state = load_state()
                items = state.get(kind, [])
                target = next((x for x in items if x.get("id") == item_id), None)
                if not target:
                    self._send_json({"error": "Item not found"}, status=HTTPStatus.NOT_FOUND)
                    return
                current_list = list(target.get(field) or [])
                if person in current_list:
                    current_list = [p for p in current_list if p != person]
                else:
                    current_list.append(person)
                target[field] = current_list
                target["updatedBy"] = person
                target["updatedAt"] = now_iso()
                save_state(state)
            self._send_json(state)
            return

        if path == "/api/update":
            kind = body.get("kind")
            item_id = body.get("id")
            is_new = bool(body.get("isNew"))
            updated_by = (body.get("updatedBy") or "Family").strip()
            fields = body.get("fields") or {}
            append_notes = body.get("appendNotes") or {}
            remove_note_ids = body.get("removeNoteIds") or {}

            if kind not in ("itinerary", "meals", "ideas", "travel"):
                self._send_json({"error": "Invalid kind"}, status=HTTPStatus.BAD_REQUEST)
                return

            with STATE_LOCK:
                state = load_state()
                items = state.setdefault(kind, [])

                if is_new:
                    new_id = f"{kind[:3]}-{int(time.time())}-{uuid.uuid4().hex[:6]}"
                    if kind == "itinerary":
                        target = {
                            "id": new_id,
                            "dayId": fields.get("dayId") or "mon-21",
                            "date": fields.get("date") or "Mon, Dec 21",
                            "partOfDay": fields.get("partOfDay") or "Afternoon",
                            "time": "",
                            "activity": "",
                            "where": "",
                            "who": [],
                            "status": "Idea",
                            "notes": [],
                            "updatedBy": updated_by,
                            "updatedAt": now_iso(),
                        }
                        items.append(target)
                    elif kind == "meals":
                        target = {
                            "id": new_id,
                            "dayId": fields.get("dayId") or "mon-21",
                            "date": fields.get("date") or "Mon, Dec 21",
                            "meal": fields.get("meal") or "Dinner",
                            "menu": "",
                            "hosts": [],
                            "bringing": [],
                            "dietary": [],
                            "updatedBy": updated_by,
                            "updatedAt": now_iso(),
                        }
                        items.append(target)
                    elif kind == "ideas":
                        target = {
                            "id": new_id,
                            "idea": "",
                            "suggestedBy": updated_by,
                            "preferredTime": "",
                            "details": [],
                            "interested": [updated_by],
                            "status": "Idea",
                            "updatedBy": updated_by,
                            "updatedAt": now_iso(),
                        }
                        items.insert(0, target)
                    else:
                        target = {
                            "id": new_id,
                            "group": updated_by,
                            "peopleCount": "1",
                            "arrival": "",
                            "departure": "",
                            "notes": [],
                            "updatedBy": updated_by,
                            "updatedAt": now_iso(),
                        }
                        items.append(target)
                else:
                    target = next((x for x in items if x.get("id") == item_id), None)
                    if not target:
                        self._send_json({"error": "Item not found"}, status=HTTPStatus.NOT_FOUND)
                        return

                for k, v in fields.items():
                    if v is not None:
                        target[k] = v

                for note_field, remove_ids in remove_note_ids.items():
                    if remove_ids and isinstance(target.get(note_field), list):
                        remove_set = set(remove_ids)
                        target[note_field] = [n for n in target[note_field] if n.get("id") not in remove_set]

                for note_field, note_text in append_notes.items():
                    text = (note_text or "").strip()
                    if text:
                        lst = list(target.get(note_field) or [])
                        lst.append({
                            "id": f"n-{uuid.uuid4().hex[:8]}",
                            "author": updated_by,
                            "text": text,
                            "ts": now_iso(),
                        })
                        target[note_field] = lst

                target["updatedBy"] = updated_by
                target["updatedAt"] = now_iso()
                save_state(state)
            self._send_json(state)
            return

        if path == "/api/delete":
            kind = body.get("kind")
            item_id = body.get("id")
            if kind not in ("itinerary", "meals", "ideas", "travel") or not item_id:
                self._send_json({"error": "Missing kind or id"}, status=HTTPStatus.BAD_REQUEST)
                return
            with STATE_LOCK:
                state = load_state()
                items = state.get(kind, [])
                next_items = [x for x in items if x.get("id") != item_id]
                if len(next_items) == len(items):
                    self._send_json({"error": "Item not found"}, status=HTTPStatus.NOT_FOUND)
                    return
                state[kind] = next_items
                save_state(state)
            self._send_json(state)
            return

        self._send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)


def main():
    port = int(os.environ.get("PORT", "8080"))
    server = ThreadingHTTPServer(("0.0.0.0", port), FamilyHandler)
    print(f"Family Christmas 2026 running at http://0.0.0.0:{port}")
    server.serve_forever()


if __name__ == "__main__":
    main()
