# DSA — Daily Standup Assistant

A modular **Python (FastAPI) + React (TypeScript + Material UI) + C#/.NET Teams Voice Adapter** system for conducting Jira-aware daily standups with human organiser review and approval.

## Architecture

```text
standup-bot/
├── backend/                 # Python + FastAPI + SQLAlchemy + Pydantic
│   ├── app/
│   │   ├── main.py          # App factory (uvicorn app.main:create_app --factory)
│   │   ├── config.py        # Settings & privacy flags
│   │   ├── api/             # meetings, participants, jira, reports, WebSocket
│   │   ├── integrations/    # Read-only Jira Cloud REST v3 + Teams adapter client
│   │   ├── agents/          # Conversation state machine, question generator, extractor
│   │   ├── services/        # Meeting, session, report, WebSocket event hub
│   │   ├── models/          # SQLAlchemy models (PostgreSQL / SQLite)
│   │   ├── schemas/         # Pydantic v2 schemas
│   │   └── database/        # Engine & session factory
│   └── tests/               # Pytest unit + API + WebSocket suite
├── teams-adapter/
│   └── DsaTeamsBot/         # C#/.NET Web API Teams voice adapter
│       ├── Program.cs
│       ├── CallHandler.cs
│       ├── AudioHandler.cs
│       ├── BackendClient.cs
│       ├── MediaPlatform.cs
│       └── GraphMediaPlatform.cs
└── frontend/                # React + TypeScript + Material UI dashboard
    └── src/
        ├── pages/           # Live Standup, Jira Intelligence, Reports, Settings
        ├── components/      # Layout, VerificationChip
        ├── services/        # Typed REST API client
        └── hooks/           # Live WebSocket hook
```

## Quick Start (Local Development)

### 1. Backend (FastAPI)
```powershell
cd backend
python -m pip install -r requirements.txt
uvicorn app.main:create_app --factory --reload --port 8000
```
*(On Windows if `python` points to the Microsoft Store alias, use `py` or `"$env:LOCALAPPDATA\Python\bin\python.exe"`.)*

### 2. Frontend (React + Material UI)
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` (Vite proxies `/api` and `/ws` to `http://localhost:8000`).

### 3. Teams Voice Adapter (C# / .NET)
```powershell
cd teams-adapter/DsaTeamsBot
dotnet run
```
Runs on `http://localhost:5100` using `ConsoleMediaPlatform` for local development. For production Microsoft Teams application-hosted media, implement `GraphMediaPlatform.cs` with Azure Bot registration, Microsoft Graph calling permissions + tenant admin consent, and Windows hosting.

## Meeting rooms

- `/#portal` is the main room. `/#portal/team-b` (letters, digits and hyphens) is a separate room, so teams can meet at the same time.
- `DSA_HOST_USER` hosts the main room only. In other rooms the first person to join is the host.
- Voice between people is relayed through the server, so no TURN service is needed. It is not stored.
- Rooms live in memory: run **one** server process (no `--workers`).
- For real users, run `npm run build` in `frontend` and let the backend serve it, without `--reload` or the Vite dev server.

## Key Design & Compliance Safeguards

- **Controlled Conversation State Machine:** `WAITING_FOR_PARTICIPANT` → `ASK_YESTERDAY_UPDATE` → `ASK_TODAY_PLAN` → `ASK_BLOCKERS` → `CONFIRM_UNCLEAR_DETAILS` → `NEXT_PARTICIPANT` → `SESSION_COMPLETE`.
- **Reported vs. Verified vs. Needs Confirmation:** Distinguishes what the developer reported from what Jira Cloud (`/rest/api/3/search/jql`) currently shows. Jira is **read-only** in v1; discrepancies are surfaced as suggested updates for organiser approval.
- **Microsoft Cloud Communications Privacy Default:** Raw audio and utterances are never written to the database or pushed over WebSockets. `DSA_PERSIST_REPORTS` defaults to `false` (in-memory only) until your Microsoft 365 administrator confirms an approved retention policy.
