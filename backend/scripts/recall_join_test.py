"""Step 1 trial: send a Recall.ai bot into a Teams meeting and have it say one sentence.

Usage (from the backend folder):
    python scripts/recall_join_test.py "<Teams meeting link>"

Needs RECALL_API_KEY and RECALL_REGION in .env. The bot records the meeting and costs
Recall.ai usage, so use a test meeting and tell the people in it.
"""
from __future__ import annotations

import base64
import os
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.config import load_dotenv  # noqa: E402

REGIONS = ("us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1")
CLIP = Path(__file__).with_name("test_clip.mp3")
MAX_SECONDS = 300  # hard stop so a forgotten bot does not keep using credit
SPEAK_SECONDS = 30  # time to let the clip finish before leaving


def main() -> int:
    if len(sys.argv) != 2 or not sys.argv[1].startswith("https://"):
        print(__doc__)
        return 2
    load_dotenv()
    key = os.environ.get("RECALL_API_KEY", "").strip()
    region = os.environ.get("RECALL_REGION", "").strip()
    if not key:
        print("RECALL_API_KEY is missing from .env")
        return 2
    if region not in REGIONS:
        print(f"Set RECALL_REGION in .env to the region of your Recall account: {', '.join(REGIONS)}")
        return 2
    if not CLIP.is_file():
        print("test_clip.mp3 is missing. Run scripts/make_test_clip.ps1 first.")
        return 2

    clip = base64.b64encode(CLIP.read_bytes()).decode("ascii")
    with httpx.Client(
        base_url=f"https://{region}.recall.ai/api/v1",
        headers={"Authorization": f"Token {key}"},
        timeout=30.0,
    ) as client:
        response = client.post(
            "/bot/",
            json={
                "meeting_url": sys.argv[1],
                "bot_name": "DSA (AI assistant)",
                # Recall plays this clip once recording starts.
                "automatic_audio_output": {"in_call_recording": {"data": {"kind": "mp3", "b64_data": clip}}},
            },
        )
        if response.status_code >= 400:
            print(f"Recall returned HTTP {response.status_code}: {response.text[:500]}")
            if response.status_code in (401, 403):
                print("Check that RECALL_REGION matches the region where the API key was created.")
            return 1
        bot_id = response.json()["id"]
        print(f"Bot {bot_id} requested. Admit it from the meeting lobby if asked.")

        last = None
        recording_since = None
        started = time.monotonic()
        try:
            while time.monotonic() - started < MAX_SECONDS:
                changes = client.get(f"/bot/{bot_id}/").raise_for_status().json().get("status_changes") or []
                latest = changes[-1] if changes else {}
                status = latest.get("code")
                if status and status != last:
                    print(f"Status: {status} {latest.get('sub_code') or ''}".rstrip())
                    last = status
                if status in ("done", "fatal", "call_ended"):
                    return 0 if status != "fatal" else 1
                if status == "in_call_recording":
                    recording_since = recording_since or time.monotonic()
                    if time.monotonic() - recording_since > SPEAK_SECONDS:
                        break
                time.sleep(5)
        finally:
            if last not in ("done", "fatal", "call_ended"):
                left = client.post(f"/bot/{bot_id}/leave_call/")
                print("Bot asked to leave." if left.status_code < 400 else
                      f"Could not remove the bot (HTTP {left.status_code}). Remove it from the meeting.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
