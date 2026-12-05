"""The default voice, made on this server when the natural one fails, so that everyone still hears the line.

Uses espeak-ng: it sounds robotic, but it needs no account and the text does not leave the server.
"""
from __future__ import annotations

import logging
import shutil
import subprocess
import tempfile
from pathlib import Path

log = logging.getLogger("uvicorn.error")


def synthesize(text: str) -> bytes | None:
    """WAV audio, or None when espeak-ng is not installed or fails (the browser then speaks)."""
    program = shutil.which("espeak-ng")
    if program is None:
        return None
    try:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "line.wav"  # a file, so the WAV header gets the right length
            # The text goes in on stdin, so it can never be read as an option.
            subprocess.run([program, "-v", "en-us", "-s", "160", "-w", str(path), "--stdin"],
                           input=text.encode("utf-8"), check=True, capture_output=True, timeout=15)
            return path.read_bytes()
    except (OSError, subprocess.SubprocessError) as exc:
        log.warning("Default voice failed (%s); the browser will speak.", type(exc).__name__)
        return None
