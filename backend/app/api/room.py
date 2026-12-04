"""The web meeting room: one shared standup that everyone joins; only the host starts it.

Room state, captions and audio stay in memory. Each browser keeps one WebSocket open for changes.
With DSA_USERS set, each person joins with their own password. The host is DSA_HOST_USER, or the first to join.
"""
from __future__ import annotations

import asyncio
import logging
import secrets
import threading
import time
from contextlib import contextmanager
from dataclasses import dataclass, field

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.agents import progress
from app.api.deps import get_container, get_db
from app.auth import parse_users
from app.integrations.stt import TranscriptionError
from app.models.models import Participant
from app.schemas.api import MeetingCreate
from app.schemas.standup import AgentTurn, ConversationState
from app.services import meeting_service as svc
from app.services.container import Container
from app.services.errors import ConflictError

# Uvicorn's logger, so these lines appear in the terminal. Names and actions only, never what was said.
log = logging.getLogger("uvicorn.error")

VOICE_PAUSE = 300  # seconds


class _HidePolling(logging.Filter):
    """Every browser asks for the room state about once a second, which would bury everything else."""

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        return not (isinstance(args, tuple) and len(args) == 5 and args[1] == "GET" and args[2] == "/api/room" and args[4] == 200)


logging.getLogger("uvicorn.access").addFilter(_HidePolling())
router = APIRouter(prefix="/api/room", tags=["room"])
ws_router = APIRouter(tags=["room"])

MAX_AUDIO_BYTES = 10 * 1024 * 1024
GONE_AFTER = 90.0  # seconds of silence before someone counts as gone; slow links and hidden tabs pause polling
IN_USE_FOR = 8.0  # a name heard from this recently cannot be taken over


@dataclass
class Member:
    participant_id: int
    name: str
    host: bool
    seen: float = field(default_factory=time.monotonic)
    talking_until: float = 0.0
    client_id: str = ""
    id: str = field(default_factory=lambda: secrets.token_hex(6))  # public; new on every join
    outbox: list[dict] = field(default_factory=list)  # voice set-up messages waiting for this browser


@dataclass
class Room:
    members: dict[str, Member] = field(default_factory=dict)  # token -> member
    meeting_id: str | None = None
    phase: str = "waiting"  # waiting | running | done
    busy: bool = False  # the assistant is working on a reply
    seq: int = 0  # increases with every new line from the assistant
    line: str = ""
    captions: list[dict[str, str]] = field(default_factory=list)
    lock: threading.RLock = field(default_factory=threading.RLock)
    answered: list[str] = field(default_factory=list)  # ids of recordings already counted
    voice_off_until: float = 0.0  # set after the voice provider refuses us
    steps: list[dict] = field(default_factory=list)  # what the assistant did for the latest request

    def prune(self) -> None:
        now = time.monotonic()
        for token in [t for t, m in self.members.items() if now - m.seen > GONE_AFTER]:
            log.info("[room] %s dropped (no contact)", self.members.pop(token).name)
        if not self.members:
            self.reset()

    def ensure_host(self) -> None:
        """When no host is named, pass the role on after the host has gone."""
        if self.members and not any(m.host for m in self.members.values()):
            next(iter(self.members.values())).host = True

    def reset(self) -> None:
        self.meeting_id, self.phase, self.busy, self.line, self.captions = None, "waiting", False, "", []
        self.steps = []

    def member(self, token: str) -> Member:
        member = self.members.get(token)
        if member is None:
            raise HTTPException(status_code=401, detail="You are no longer in the room. Please join again.")
        member.seen = time.monotonic()
        return member

    def say(self, turn: AgentTurn) -> None:
        if turn.say:
            self.seq += 1
            self.line = turn.say
            self.captions.append({"who": "Assistant", "text": turn.say})
        if turn.complete:
            self.phase = "done"


def get_room(request: Request) -> Room:  # also accepts a WebSocket
    if not hasattr(request.app.state, "room"):
        request.app.state.room = Room()
    return request.app.state.room


@contextmanager
def _showing_steps(room: Room):
    """Show each step of the assistant's work in the room, and print it with the time it took."""
    started = 0.0

    def finish() -> None:
        if room.steps and room.steps[-1]["seconds"] is None:
            last = {**room.steps[-1], "seconds": round(time.monotonic() - started, 1)}
            room.steps = [*room.steps[:-1], last]  # a new list, so the change is sent to browsers
            log.info("[step] %s (%.1fs)", last["text"], last["seconds"])

    def show(text: str, is_result: bool = False) -> None:
        nonlocal started
        with room.lock:
            if is_result and room.steps:
                last = {**room.steps[-1], "text": f"{room.steps[-1]['text']}: {text}"}
                room.steps = [*room.steps[:-1], last]
                return
            finish()
            started = time.monotonic()
            room.steps = [*room.steps, {"text": text, "seconds": None}]

    with room.lock:
        room.steps = []
    try:
        with progress.watch(show):
            yield
    finally:
        with room.lock:
            finish()


def _speaker(container: Container, room: Room) -> str | None:
    session = container.sessions.get(room.meeting_id) if room.meeting_id else None
    if session is None or session.agent.state == ConversationState.SESSION_COMPLETE:
        return None
    return session.agent.current.display_name if session.agent.current else None


def _view(container: Container, room: Room, token: str) -> dict:
    me = room.member(token)
    speaker = _speaker(container, room) if room.phase == "running" else None
    return {
        "phase": room.phase,
        "busy": room.busy,
        "seq": room.seq,
        "line": room.line,
        "steps": room.steps,
        "speaker": speaker,
        "captions": room.captions[-40:],
        "members": [
            {"id": m.id, "name": m.name, "host": m.host, "talking": time.monotonic() < m.talking_until}
            for m in room.members.values()
        ],
        "you": {"id": me.id, "name": me.name, "host": me.host, "your_turn": speaker == me.name},
    }


class JoinIn(BaseModel):
    participant_id: int
    password: str = Field(default="", max_length=200)
    client_id: str = Field(default="", max_length=64)


@router.get("/config")
def config(container: Container = Depends(get_container), db: Session = Depends(get_db)):
    people = db.scalars(select(Participant).where(Participant.active.is_(True)).order_by(Participant.id))
    return {
        "password_required": bool(container.settings.room_code or parse_users(container.settings.user_passwords)),
        "people": [{"id": p.id, "display_name": p.display_name} for p in people],
    }


@router.post("/join")
def join(data: JoinIn, request: Request, container: Container = Depends(get_container),
         room: Room = Depends(get_room), db: Session = Depends(get_db)):
    person = db.get(Participant, data.participant_id)
    if person is None or not person.active:
        raise HTTPException(status_code=404, detail="Participant not found.")
    users = parse_users(container.settings.user_passwords)
    code = container.settings.room_code
    expected = users.get(person.display_name) or code
    if (users or code) and not request.app.state.auth.check(person.display_name, data.password, expected):
        log.info("[room] wrong password for %s", person.display_name)
        raise HTTPException(status_code=403, detail="Wrong password.")
    host_user = container.settings.host_user
    with room.lock:
        room.prune()
        if room.phase == "done":
            room.reset()
        # A tab that was closed or reloaded may be replaced; one that is still active may not.
        previous = [t for t, m in room.members.items() if m.participant_id == person.id]
        now = time.monotonic()
        same_tab = bool(data.client_id) and all(room.members[t].client_id == data.client_id for t in previous)
        if not same_tab and any(now - room.members[t].seen < IN_USE_FOR for t in previous):
            raise HTTPException(status_code=409, detail=f"{person.display_name} is already in the room. Pick your own name.")
        # A repeated or late-arriving join from the same tab keeps the session that tab already has.
        if same_tab and previous:
            room.members[previous[-1]].seen = now
            return {"token": previous[-1]}
        removed =[room.members.pop(t) for t in previous]
        if host_user:
            host = person.display_name == host_user
        else:
            host = any(m.host for m in removed) or not any(m.host for m in room.members.values())
        token = secrets.token_urlsafe(24)
        room.members[token] = Member(person.id, person.display_name, host, client_id=data.client_id)
        log.info("[room] %s joined%s (%d in room)", person.display_name, " as host" if host else "", len(room.members))
    return {"token": token}


@router.get("")
def state(x_room_token: str = Header(), container: Container = Depends(get_container), room: Room = Depends(get_room)):
    with room.lock:
        room.member(x_room_token)
        room.prune()
        if not container.settings.host_user:
            room.ensure_host()
        return _view(container, room, x_room_token)


@ws_router.websocket("/ws/room")
async def live_room(websocket: WebSocket):
    """One open connection per browser: room changes go out, "my mic hears speech" comes in.

    The token is the first message, not part of the address, so it never appears in access logs.
    """
    container: Container = websocket.app.state.container
    await websocket.accept()
    try:
        token = str((await websocket.receive_json()).get("token", ""))
        room = get_room(websocket)

        async def receive() -> None:
            while True:
                message = await websocket.receive_json()
                with room.lock:
                    member = room.members.get(token)
                    if member and message.get("type") == "talking":
                        # Held briefly so that a short word is still seen.
                        member.talking_until = time.monotonic() + 1.5
                    elif member and message.get("type") == "signal" and len(str(message.get("data"))) < 20000:
                        # Pass a voice connection message to one other person; it is not read or stored.
                        target = next((m for m in room.members.values() if m.id == message.get("to")), None)
                        if target and len(target.outbox) < 200:
                            target.outbox.append({"type": "signal", "from": member.id, "data": message.get("data")})

        receiver = asyncio.create_task(receive())
        # A browser closing is expected; collect that error so it is not printed as unhandled.
        receiver.add_done_callback(lambda task: task.cancelled() or task.exception())
        try:
            last, sent_at = None, 0.0
            while not receiver.done():
                with room.lock:
                    if token not in room.members:
                        view = None
                    else:
                        room.member(token)
                        room.prune()
                        if not container.settings.host_user:
                            room.ensure_host()
                        view = _view(container, room, token)
                        signals, room.members[token].outbox = room.members[token].outbox, []
                if view is None:
                    await websocket.send_json({"type": "gone"})
                    break
                if view != last:
                    await websocket.send_json({"type": "room", "room": view})
                    last, sent_at = view, time.monotonic()
                elif time.monotonic() - sent_at > 15:
                    await websocket.send_json({"type": "ping"})  # stops the tunnel closing an idle connection
                    sent_at = time.monotonic()
                for signal in signals:  # after the room, so the sender is already known
                    await websocket.send_json(signal)
                await asyncio.sleep(0.25)
        finally:
            receiver.cancel()
        await websocket.close()
    except (WebSocketDisconnect, RuntimeError, ValueError, AttributeError):
        pass  # the browser went away or sent something unexpected; it will reconnect


@router.post("/leave", status_code=204)
def leave(x_room_token: str = Header(), room: Room = Depends(get_room)):
    with room.lock:
        gone = room.members.pop(x_room_token, None)
        if gone:
            log.info("[room] %s left", gone.name)
        room.prune()


def _claim(room: Room, token: str, host_only: bool = False) -> Member:
    """Check the caller and mark the assistant busy, so two requests cannot overlap."""
    with room.lock:
        me = room.member(token)
        if host_only and not me.host:
            raise HTTPException(status_code=403, detail="Only the host can do that.")
        if room.busy:
            raise HTTPException(status_code=423, detail="The assistant is still replying.")
        room.busy = True
        return me


@router.post("/start")
def start(x_room_token: str = Header(), container: Container = Depends(get_container),
          room: Room = Depends(get_room), db: Session = Depends(get_db)):
    me = _claim(room, x_room_token, host_only=True)
    try:
        if room.phase == "running":
            raise HTTPException(status_code=409, detail="The standup has already started.")
        ids = [m.participant_id for m in room.members.values()]
        meeting = svc.create_meeting(db, MeetingCreate(title="Team standup", participant_ids=ids))
        with _showing_steps(room):
            turn = svc.start_session(container, db, meeting)
        with room.lock:
            room.meeting_id, room.phase, room.captions = meeting.id, "running", []
            room.say(turn)
        log.info("[room] %s started the standup; first turn: %s", me.name, turn.current_speaker)
    finally:
        room.busy = False
    return _view(container, room, x_room_token)


@router.post("/skip")
def skip(x_room_token: str = Header(), container: Container = Depends(get_container),
         room: Room = Depends(get_room), db: Session = Depends(get_db)):
    me = _claim(room, x_room_token, host_only=True)
    try:
        if room.phase != "running":
            raise HTTPException(status_code=409, detail="The standup is not running.")
        log.info("[room] %s skipped %s", me.name, _speaker(container, room))
        with _showing_steps(room):
            turn = svc.skip_current(container, db, svc.get_meeting(db, room.meeting_id))
        with room.lock:
            room.say(turn)
    finally:
        room.busy = False
    return _view(container, room, x_room_token)


@router.post("/listen")
async def listen(request: Request, x_room_token: str = Header(), container: Container = Depends(get_container),
                 room: Room = Depends(get_room), db: Session = Depends(get_db)):
    if container.transcriber is None:
        raise HTTPException(status_code=503, detail="Speech recognition needs DSA_LLM_API_KEY.")
    audio = await request.body()
    if not audio or len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=400, detail="The recording is empty or too long.")
    content_type = request.headers.get("content-type", "audio/webm")
    clip_id = request.headers.get("x-clip-id", "")[:80]

    def run():
        with room.lock:
            room.member(x_room_token)
            if clip_id and clip_id in room.answered:  # a retry of a recording that did arrive
                return {"heard": True, "room": _view(container, room, x_room_token)}
        me = _claim(room, x_room_token)
        try:
            session = container.sessions.get(room.meeting_id) if room.meeting_id else None
            if room.phase != "running" or session is None or _speaker(container, room) != me.name:
                raise HTTPException(status_code=409, detail="It is not your turn.")
            with _showing_steps(room):
                progress.step(f"Converting {me.name}'s speech to text")
                try:
                    # Naming the speaker's ticket ids helps the recogniser spell them correctly.
                    keys = ", ".join(getattr(session.agent, "known_keys", list)())
                    heard = container.transcriber.transcribe(audio, content_type, f"Daily standup. Jira tickets {keys}.")
                except TranscriptionError as exc:
                    progress.result("failed")
                    log.warning("%s", exc)
                    raise HTTPException(status_code=502, detail=str(exc)) from exc
                if heard:
                    with room.lock:
                        room.captions.append({"who": me.name, "text": heard})  # in memory, for the room's captions
                    meeting = svc.get_meeting(db, room.meeting_id)
                    turn = svc.handle_utterance(container, db, meeting, me.name, heard)
                    with room.lock:
                        room.say(turn)
                        if clip_id:
                            room.answered = [*room.answered[-50:], clip_id]
                    log.info("[room] %s answered; next: %s", me.name, turn.current_speaker or "standup complete")
                else:
                    progress.result("no speech recognised")
                    log.info("[room] %s: no speech recognised", me.name)
        except ConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        finally:
            room.busy = False
        # The new room state goes back with the answer, so the page need not ask for it separately.
        with room.lock:
            return {"heard": bool(heard), "room": _view(container, room, x_room_token)}

    return await run_in_threadpool(run)


class SpeakIn(BaseModel):
    text: str = Field(min_length=1, max_length=200)


@router.post("/speak")
def speak(data: SpeakIn, x_room_token: str = Header(), container: Container = Depends(get_container),
          room: Room = Depends(get_room)):
    """Audio for the assistant's line. Any failure makes the page use the browser's voice instead."""
    with room.lock:
        room.member(x_room_token)
    # Only text the assistant has just said, so this is not a general speech service.
    if data.text not in room.line:
        raise HTTPException(status_code=409, detail="The assistant has moved on.")
    # "No content" tells the page to use the browser's voice. It is an expected case, not an error.
    if container.voice is None or time.monotonic() < room.voice_off_until:
        return Response(status_code=204)
    try:
        return Response(container.voice.synthesize(data.text), media_type="audio/wav")
    except httpx.HTTPError as exc:
        status = getattr(getattr(exc, "response", None), "status_code", "")
        # A refusal (key, terms, model) will not fix itself in seconds, so stop asking for a while.
        if status in (400, 401, 403, 404):
            room.voice_off_until = time.monotonic() + VOICE_PAUSE
        log.warning("Natural voice failed (%s %s); the browser will speak.", type(exc).__name__, status)
        return Response(status_code=204)
