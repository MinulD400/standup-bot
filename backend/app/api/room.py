"""The web meeting room: one shared standup that everyone joins; only the host starts it.

Several teams can hold standups at once, each in a named room (/#portal/<name>; /#portal is "main").
Room state, captions and audio stay in memory. Each browser keeps one WebSocket open for changes.
With DSA_USERS set, each person joins with their own password. The host of the main room is DSA_HOST_USER;
in other rooms, or when that is empty, it is the first to join.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import secrets
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor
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


_TICKET = re.compile(r"\b[A-Za-z]{1,10}-?\d+(?:[-,]\d+)*\b")


def _stt_hint(keys: list[str]) -> str:
    """Only the project prefixes: given a list of tickets, the recogniser recites it over unclear audio."""
    prefixes = ", ".join(sorted({key.split("-")[0] for key in keys}))
    return f"Daily standup about {prefixes} Jira tickets." if prefixes else "Daily standup."


def _is_ticket_noise(text: str) -> bool:
    """A long run of ticket ids and little else is made up, not something a person said."""
    tickets = len(_TICKET.findall(text))
    return tickets > 8 and tickets * 2 > len(text.split())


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
MAIN_ROOM = "main"
MAX_ROOMS = 20
PIECE_CHARS = 200  # the voice model's limit for one request
MAX_VOICE_FRAME = 2000  # bytes; the browser sends 640 (40 ms of sound)
VOICE_BACKLOG = 50  # frames waiting for one slow browser before the oldest are dropped

_rooms_lock = threading.Lock()
_voice_jobs = ThreadPoolExecutor(max_workers=6, thread_name_prefix="voice")


@dataclass
class Member:
    participant_id: int
    name: str
    host: bool
    seen: float = field(default_factory=time.monotonic)
    talking_until: float = 0.0
    muted: bool = False
    client_id: str = ""
    id: str = field(default_factory=lambda: secrets.token_hex(6))  # public; new on every join
    voice: asyncio.Queue | None = None  # other people's sound waiting to go to this browser


@dataclass
class Room:
    name: str = MAIN_ROOM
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
    pending: dict[str, Future] = field(default_factory=dict)  # recordings being worked on
    clips: dict[str, Future] = field(default_factory=dict)  # audio for the current line, shared by everyone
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
        self.clips = {}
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
            self.clips = {}
            self.captions.append({"who": "Assistant", "text": turn.say})
        if turn.complete:
            self.phase = "done"


def _rooms(app) -> dict[str, Room]:
    if not hasattr(app.state, "rooms"):
        app.state.rooms = {}
    return app.state.rooms


def _find_room(app, token: str) -> Room | None:
    return next((r for r in list(_rooms(app).values()) if token in r.members), None)


def get_room(request: Request, x_room_token: str = Header()) -> Room:
    room = _find_room(request.app, x_room_token)
    if room is None:
        raise HTTPException(status_code=401, detail="You are no longer in the room. Please join again.")
    return room


def _named_host(container: Container, room: Room) -> str:
    return container.settings.host_user if room.name == MAIN_ROOM else ""


def pieces(text: str) -> list[str]:
    """The line cut for speech. The first sentence goes alone so that the voice can start sooner."""
    parts: list[str] = []
    for sentence in re.split(r"(?<=[.!?])\s+", " ".join(text.split())):
        while sentence:
            cut = len(sentence)
            if cut > PIECE_CHARS:
                space = sentence.rfind(" ", 0, PIECE_CHARS + 1)
                cut = space if space > 0 else PIECE_CHARS
            bit, sentence = sentence[:cut], sentence[cut:].lstrip()
            # Join short sentences, but keep the first piece short (unless it is only a greeting).
            may_join = bool(parts) and (len(parts) > 1 or len(parts[0]) < 25)
            if may_join and len(parts[-1]) + 1 + len(bit) <= PIECE_CHARS:
                parts[-1] += f" {bit}"
            else:
                parts.append(bit)
    return parts


def _synthesize(container: Container, room: Room, text: str) -> bytes | None:
    """None: no natural voice, so the browser speaks."""
    if time.monotonic() < room.voice_off_until:
        return None
    started = time.monotonic()
    try:
        audio = container.voice.synthesize(text)
    except httpx.HTTPError as exc:
        status = getattr(getattr(exc, "response", None), "status_code", "")
        # A refusal (key, terms, model) will not fix itself in seconds, so stop asking for a while.
        if status in (400, 401, 403, 404):
            room.voice_off_until = time.monotonic() + VOICE_PAUSE
        try:  # the provider's short reason, such as "model_terms_required"
            reason = str(exc.response.json()["error"]["code"])[:60]
        except Exception:
            reason = ""
        log.warning("Natural voice failed (%s %s %s); the browser will speak.", type(exc).__name__, status, reason)
        return None
    log.info("[timing] voice %.1fs", time.monotonic() - started)
    return audio


def _clip(container: Container, room: Room, text: str) -> Future:
    """The audio for one piece, made once however many browsers ask for it."""
    with room.lock:
        job = room.clips.get(text)
        if job is None:  # a failure is kept too, so one refusal is not repeated by every browser
            job = room.clips[text] = _voice_jobs.submit(_synthesize, container, room, text)
        return job


def _say(container: Container, room: Room, turn: AgentTurn) -> None:
    with room.lock:
        room.say(turn)
        if turn.say and container.voice is not None:
            for part in pieces(room.line):  # start now, before any browser asks
                _clip(container, room, part)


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
        "parts": pieces(room.line),
        "steps": room.steps,
        "speaker": speaker,
        "captions": room.captions[-40:],
        "members": [
            {"id": m.id, "name": m.name, "host": m.host, "talking": time.monotonic() < m.talking_until, "muted": m.muted}
            for m in room.members.values()
        ],
        "you": {"id": me.id, "name": me.name, "host": me.host, "your_turn": speaker == me.name},
    }


class JoinIn(BaseModel):
    participant_id: int
    password: str = Field(default="", max_length=200)
    client_id: str = Field(default="", max_length=64)
    room: str = Field(default="", max_length=40, pattern=r"^[a-z0-9-]*$")


@router.get("/config")
def config(container: Container = Depends(get_container), db: Session = Depends(get_db)):
    people = db.scalars(select(Participant).where(Participant.active.is_(True)).order_by(Participant.id))
    return {
        "password_required": bool(container.settings.room_code or parse_users(container.settings.user_passwords)),
        "people": [{"id": p.id, "display_name": p.display_name} for p in people],
    }


@router.post("/join")
def join(data: JoinIn, request: Request, container: Container = Depends(get_container),
         db: Session = Depends(get_db)):
    person = db.get(Participant, data.participant_id)
    if person is None or not person.active:
        raise HTTPException(status_code=404, detail="Participant not found.")
    users = parse_users(container.settings.user_passwords)
    code = container.settings.room_code
    expected = users.get(person.display_name) or code
    if (users or code) and not request.app.state.auth.check(person.display_name, data.password, expected):
        log.info("[room] wrong password for %s", person.display_name)
        raise HTTPException(status_code=403, detail="Wrong password.")
    name = data.room or MAIN_ROOM
    with _rooms_lock:
        rooms = _rooms(request.app)
        for key, other in list(rooms.items()):  # forget rooms that everyone has left
            with other.lock:
                other.prune()
                if key != name and not other.members:
                    del rooms[key]
        room = rooms.get(name)
        if room is None:
            if len(rooms) >= MAX_ROOMS:
                raise HTTPException(status_code=429, detail="Too many rooms are open. Try again later.")
            room = rooms[name] = Room(name)
        return _enter(container, room, person, data.client_id)


def _enter(container: Container, room: Room, person: Participant, client_id: str) -> dict:
    host_user = _named_host(container, room)
    with room.lock:
        room.prune()
        if room.phase == "done":
            room.reset()
        # A tab that was closed or reloaded may be replaced; one that is still active may not.
        previous = [t for t, m in room.members.items() if m.participant_id == person.id]
        now = time.monotonic()
        same_tab = bool(client_id) and all(room.members[t].client_id == client_id for t in previous)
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
        room.members[token] = Member(person.id, person.display_name, host, client_id=client_id)
        log.info("[room %s] %s joined%s (%d in room)", room.name, person.display_name, " as host" if host else "", len(room.members))
    return {"token": token}


@router.get("")
def state(x_room_token: str = Header(), container: Container = Depends(get_container), room: Room = Depends(get_room)):
    with room.lock:
        room.member(x_room_token)
        room.prune()
        if not _named_host(container, room):
            room.ensure_host()
        return _view(container, room, x_room_token)


def _relay_voice(room: Room, speaker: Member, frame: bytes) -> None:
    """Pass a piece of someone's voice to everyone else. It is not read or stored."""
    if not frame or len(frame) > MAX_VOICE_FRAME:
        return
    packet = speaker.id.encode("ascii") + frame
    for member in room.members.values():
        if member is speaker or member.voice is None:
            continue
        if member.voice.full():
            member.voice.get_nowait()  # old sound is worth less than new
        member.voice.put_nowait(packet)


@ws_router.websocket("/ws/room")
async def live_room(websocket: WebSocket):
    """One open connection per browser: room changes go out, "my mic hears speech" comes in,
    and voice goes both ways as binary messages.

    The token is the first message, not part of the address, so it never appears in access logs.
    """
    container: Container = websocket.app.state.container
    await websocket.accept()
    try:
        token = str((await websocket.receive_json()).get("token", ""))
        room = _find_room(websocket.app, token) or Room()  # an empty room answers "gone"

        sending = asyncio.Lock()  # room changes and voice share the connection
        voice: asyncio.Queue = asyncio.Queue(maxsize=VOICE_BACKLOG)

        async def send_json(data: dict) -> None:
            async with sending:
                await websocket.send_json(data)

        async def send_voice() -> None:
            while True:
                packet = await voice.get()
                async with sending:
                    await websocket.send_bytes(packet)

        async def receive() -> None:
            while True:
                incoming = await websocket.receive()
                if incoming["type"] == "websocket.disconnect":
                    raise WebSocketDisconnect(incoming.get("code", 1000))
                frame = incoming.get("bytes")
                message = None if frame is not None else json.loads(incoming.get("text") or "{}")
                with room.lock:
                    member = room.members.get(token)
                    if not member:
                        continue
                    if frame is not None:
                        _relay_voice(room, member, frame)
                    elif message.get("type") == "talking":
                        # Held briefly so that a short word is still seen.
                        member.talking_until = time.monotonic() + 1.5
                    elif message.get("type") == "muted":
                        member.muted = bool(message.get("muted"))
                        if member.muted:
                            member.talking_until = 0.0

        with room.lock:
            if token in room.members:
                room.members[token].voice = voice
        tasks = [asyncio.create_task(receive()), asyncio.create_task(send_voice())]
        receiver = tasks[0]
        for task in tasks:
            # A browser closing is expected; collect that error so it is not printed as unhandled.
            task.add_done_callback(lambda task: task.cancelled() or task.exception())
        try:
            last, sent_at = None, 0.0
            while not receiver.done():
                with room.lock:
                    if token not in room.members:
                        view = None
                    else:
                        room.member(token)
                        room.prune()
                        if not _named_host(container, room):
                            room.ensure_host()
                        view = _view(container, room, token)
                if view is None:
                    await send_json({"type": "gone"})
                    break
                if view != last:
                    await send_json({"type": "room", "room": view})
                    last, sent_at = view, time.monotonic()
                elif time.monotonic() - sent_at > 15:
                    await send_json({"type": "ping"})  # stops the tunnel closing an idle connection
                    sent_at = time.monotonic()
                await asyncio.sleep(0.25)
        finally:
            for task in tasks:
                task.cancel()
            with room.lock:
                member = room.members.get(token)
                if member and member.voice is voice:  # not already replaced by a reconnect
                    member.voice = None
        await websocket.close()
    except (WebSocketDisconnect, RuntimeError, ValueError, AttributeError):
        pass  # the browser went away or sent something unexpected; it will reconnect


@router.post("/leave", status_code=204)
def leave(request: Request, x_room_token: str = Header()):
    room = _find_room(request.app, x_room_token)
    if room is None:
        return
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
        title = "Team standup" if room.name == MAIN_ROOM else f"Team standup ({room.name})"
        meeting = svc.create_meeting(db, MeetingCreate(title=title, participant_ids=ids))
        with _showing_steps(room):
            turn = svc.start_session(container, db, meeting)
        with room.lock:
            room.meeting_id, room.phase, room.captions = meeting.id, "running", []
        _say(container, room, turn)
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
        _say(container, room, turn)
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

    def answer(me: Member) -> dict:
        session = container.sessions.get(room.meeting_id) if room.meeting_id else None
        if room.phase != "running" or session is None or _speaker(container, room) != me.name:
            raise HTTPException(status_code=409, detail="It is not your turn.")
        with _showing_steps(room):
            progress.step(f"Converting {me.name}'s speech to text")
            try:
                hint = _stt_hint(getattr(session.agent, "known_keys", list)())
                heard = container.transcriber.transcribe(audio, content_type, hint)
            except TranscriptionError as exc:
                progress.result("failed")
                log.warning("%s", exc)
                raise HTTPException(status_code=502, detail=str(exc)) from exc
            if not heard or _is_ticket_noise(heard):
                progress.result("no speech recognised")
                log.info("[room %s] %s: no speech recognised", room.name, me.name)
                return {"heard": False}
            with room.lock:
                room.captions.append({"who": me.name, "text": heard})  # in memory, for the room's captions
            try:
                turn = svc.handle_utterance(container, db, svc.get_meeting(db, room.meeting_id), me.name, heard)
            except ConflictError as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc
            if clip_id:
                with room.lock:
                    room.answered = [*room.answered[-50:], clip_id]
            _say(container, room, turn)
        log.info("[room %s] %s answered; next: %s", room.name, me.name, turn.current_speaker or "standup complete")
        return {"heard": True}

    def run() -> dict:
        with room.lock:
            room.member(x_room_token)
            if clip_id and clip_id in room.answered:  # a retry of a recording that did arrive
                return {"heard": True}
            job = room.pending.get(clip_id) if clip_id else None
            first = job is None
            if first:
                me = _claim(room, x_room_token)
                job = Future()
                if clip_id:
                    room.pending[clip_id] = job
        if not first:  # a retry while we are still working: wait for that result, do not refuse it
            return job.result(timeout=60)
        try:
            result = answer(me)
        except BaseException as exc:
            job.set_exception(exc)
            raise
        else:
            job.set_result(result)
            return result
        finally:
            with room.lock:
                room.busy = False
                room.pending.pop(clip_id, None)

    result = await run_in_threadpool(run)
    with room.lock:  # the new state goes back with the answer, without waiting for the live connection
        if x_room_token in room.members:
            result = {**result, "room": _view(container, room, x_room_token)}
    return result


class TextAnswerIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


@router.post("/text")
async def reply_text(
    data: TextAnswerIn,
    request: Request,
    x_room_token: str = Header(),
    container: Container = Depends(get_container),
    room: Room = Depends(get_room),
    db: Session = Depends(get_db),
):
    """Typed reply for the current speaker, when a microphone is unavailable or muted."""
    text = data.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Please type a reply before sending.")
    clip_id = request.headers.get("x-clip-id", "")[:80]

    def answer(me: Member) -> dict:
        session = container.sessions.get(room.meeting_id) if room.meeting_id else None
        if room.phase != "running" or session is None or _speaker(container, room) != me.name:
            raise HTTPException(status_code=409, detail="It is not your turn.")
        with _showing_steps(room):
            with room.lock:
                room.captions.append({"who": me.name, "text": text})
            try:
                turn = svc.handle_utterance(container, db, svc.get_meeting(db, room.meeting_id), me.name, text)
            except ConflictError as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc
            if clip_id:
                with room.lock:
                    room.answered = [*room.answered[-50:], clip_id]
            _say(container, room, turn)
        log.info("[room %s] %s typed reply; next: %s", room.name, me.name, turn.current_speaker or "standup complete")
        return {"heard": True}

    def run() -> dict:
        with room.lock:
            room.member(x_room_token)
            if clip_id and clip_id in room.answered:
                return {"heard": True}
            job = room.pending.get(clip_id) if clip_id else None
            first = job is None
            if first:
                me = _claim(room, x_room_token)
                job = Future()
                if clip_id:
                    room.pending[clip_id] = job
        if not first:
            return job.result(timeout=60)
        try:
            result = answer(me)
        except BaseException as exc:
            job.set_exception(exc)
            raise
        else:
            job.set_result(result)
            return result
        finally:
            with room.lock:
                room.busy = False
                room.pending.pop(clip_id, None)

    result = await run_in_threadpool(run)
    with room.lock:
        if x_room_token in room.members:
            result = {**result, "room": _view(container, room, x_room_token)}
    return result


class SpeakIn(BaseModel):
    text: str = Field(min_length=1, max_length=200)


@router.post("/speak")
def speak(data: SpeakIn, x_room_token: str = Header(), container: Container = Depends(get_container),
          room: Room = Depends(get_room)):
    """Audio for the assistant's line. Any failure makes the page use the browser's voice instead."""
    with room.lock:
        room.member(x_room_token)
    # Only text the assistant has just said, so this is not a general speech service.
    if data.text not in room.line and data.text not in pieces(room.line):
        raise HTTPException(status_code=409, detail="The assistant has moved on.")
    # "No content" tells the page to use the browser's voice. It is an expected case, not an error.
    audio = _clip(container, room, data.text).result() if container.voice is not None else None
    return Response(audio, media_type="audio/wav") if audio else Response(status_code=204)
