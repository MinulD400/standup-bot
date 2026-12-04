"""Application settings, read from environment variables (and an optional .env file)."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

_REPO_ROOT = Path(__file__).resolve().parents[2]


def load_dotenv() -> None:
    """Load KEY=VALUE pairs from <repo>/.env and <repo>/backend/.env without overriding real env vars."""
    for path in (_REPO_ROOT / ".env", _REPO_ROOT / "backend" / ".env"):
        if not path.is_file():
            continue
        for raw in path.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            os.environ.setdefault(key.strip(), value)


def _flag(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    database_url: str
    jira_base_url: str
    jira_email: str
    jira_api_token: str
    llm_api_key: str
    llm_model: str
    llm_base_url: str
    teams_adapter_url: str
    adapter_shared_secret: str
    persist_reports: bool
    enable_simulation: bool
    cors_origins: tuple[str, ...]
    recall_api_key: str = ""
    recall_region: str = ""
    recall_webhook_url: str = ""
    webhook_token: str = ""
    stt_model: str = "whisper-large-v3-turbo"
    tts_model: str = "canopylabs/orpheus-v1-english"
    tts_voice: str = "hannah"
    admin_password: str = ""  # dashboard login; see app/auth.py
    user_passwords: str = ""  # "Name=password;Name=password" for the meeting room
    host_user: str = ""  # empty: the first person into the room is the host
    room_code: str = ""  # one code for everyone; a DSA_USERS entry overrides it for that person

    @property
    def jira_configured(self) -> bool:
        return bool(self.jira_base_url and self.jira_email and self.jira_api_token)


def get_settings() -> Settings:
    load_dotenv()
    origins = os.environ.get("DSA_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    return Settings(
        database_url=os.environ.get("DATABASE_URL", "sqlite:///./dsa.db"),
        jira_base_url=os.environ.get("JIRA_BASE_URL", "").strip(),
        jira_email=os.environ.get("JIRA_EMAIL", "").strip(),
        jira_api_token=os.environ.get("JIRA_API_TOKEN", "").strip(),
        llm_api_key=os.environ.get("DSA_LLM_API_KEY", "").strip(),
        llm_model=os.environ.get("DSA_LLM_MODEL", "gpt-4o-mini").strip(),
        llm_base_url=os.environ.get("DSA_LLM_BASE_URL", "https://api.openai.com/v1").strip(),
        teams_adapter_url=os.environ.get("TEAMS_ADAPTER_URL", "").strip(),
        adapter_shared_secret=os.environ.get("ADAPTER_SHARED_SECRET", "").strip(),
        # Compliance-safe default: approved reports are NOT written to the database until your
        # Microsoft 365 administrator has approved persisting meeting-derived data.
        persist_reports=_flag("DSA_PERSIST_REPORTS", False),
        # Lets the dashboard drive a standup with typed input (no Teams needed). Disable in production.
        enable_simulation=_flag("DSA_ENABLE_SIMULATION", True),
        cors_origins=tuple(o.strip() for o in origins.split(",") if o.strip()),
        # When both are set, Recall.ai is used to join meetings instead of the .NET adapter.
        recall_api_key=os.environ.get("RECALL_API_KEY", "").strip(),
        recall_region=os.environ.get("RECALL_REGION", "").strip(),
        # Public address of the listener (app/listener.py). When set, the bot also hears the meeting.
        recall_webhook_url=os.environ.get("RECALL_WEBHOOK_URL", "").strip().rstrip("/"),
        webhook_token=os.environ.get("DSA_WEBHOOK_TOKEN", "").strip(),
        stt_model=os.environ.get("DSA_STT_MODEL", "whisper-large-v3-turbo").strip(),
        tts_model=os.environ.get("DSA_TTS_MODEL", "canopylabs/orpheus-v1-english").strip(),
        tts_voice=os.environ.get("DSA_TTS_VOICE", "hannah").strip(),
        admin_password=os.environ.get("DSA_ADMIN_PASSWORD", "").strip(),
        user_passwords=os.environ.get("DSA_USERS", "").strip(),
        host_user=os.environ.get("DSA_HOST_USER", "").strip(),
        room_code=os.environ.get("DSA_ROOM_CODE", "").strip(),
    )
