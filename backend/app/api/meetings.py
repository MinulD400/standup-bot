from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from app.api.deps import get_container, get_db, require_adapter_key
from app.schemas.api import AdapterEventIn, ApproveIn, MeetingCreate, MeetingOut, UtteranceIn, UtteranceOut
from app.schemas.report import ApprovedReport
from app.schemas.standup import ParticipantUpdate
from app.services import meeting_service as svc
from app.services import report_service
from app.services.container import Container

router = APIRouter(prefix="/api/meetings", tags=["meetings"])
ws_router = APIRouter(tags=["live"])


def _out(container: Container, meeting) -> MeetingOut:
    out = MeetingOut.model_validate(meeting)
    out.session = svc.session_snapshot(container, meeting.id)
    return out


@router.post("", response_model=MeetingOut, status_code=201)
def create_meeting(data: MeetingCreate, container: Container = Depends(get_container), db: Session = Depends(get_db)):
    return _out(container, svc.create_meeting(db, data))


@router.get("", response_model=list[MeetingOut])
def list_meetings(container: Container = Depends(get_container), db: Session = Depends(get_db)):
    return [_out(container, m) for m in svc.list_meetings(db)]


@router.delete("", status_code=204)
def clear_meetings(container: Container = Depends(get_container), db: Session = Depends(get_db)):
    """Remove all standup sessions and reports while keeping participants."""
    svc.clear_meetings(container, db)


@router.get("/{meeting_id}", response_model=MeetingOut)
def get_meeting(meeting_id: str, container: Container = Depends(get_container), db: Session = Depends(get_db)):
    return _out(container, svc.get_meeting(db, meeting_id))


@router.delete("/{meeting_id}", status_code=204)
def delete_meeting(meeting_id: str, container: Container = Depends(get_container), db: Session = Depends(get_db)):
    svc.delete_meeting(container, db, meeting_id)


@router.post("/{meeting_id}/join", response_model=MeetingOut)
def join_meeting(meeting_id: str, container: Container = Depends(get_container), db: Session = Depends(get_db)):
    """Ask the Teams adapter to join the (explicitly provided) meeting URL."""
    return _out(container, svc.request_join(container, db, svc.get_meeting(db, meeting_id)))


@router.post("/{meeting_id}/start", response_model=UtteranceOut)
def start_standup(meeting_id: str, container: Container = Depends(get_container), db: Session = Depends(get_db)):
    meeting = svc.get_meeting(db, meeting_id)
    return svc.start_session(container, db, meeting)


@router.post("/{meeting_id}/utterances", response_model=UtteranceOut, dependencies=[Depends(require_adapter_key)])
def adapter_utterance(
    meeting_id: str, data: UtteranceIn, container: Container = Depends(get_container), db: Session = Depends(get_db)
):
    """Called by the Teams adapter with recognised speech; the reply is what the bot should say."""
    meeting = svc.get_meeting(db, meeting_id)
    return svc.handle_utterance(container, db, meeting, data.speaker, data.text)


@router.post("/{meeting_id}/simulate", response_model=UtteranceOut)
def simulate_utterance(
    meeting_id: str, data: UtteranceIn, container: Container = Depends(get_container), db: Session = Depends(get_db)
):
    """Dashboard-driven typed input for rehearsing a standup without Teams."""
    if not container.settings.enable_simulation:
        raise HTTPException(status_code=403, detail="Simulation is disabled.")
    meeting = svc.get_meeting(db, meeting_id)
    turn = svc.handle_utterance(container, db, meeting, data.speaker, data.text)
    # If a bot is in a meeting, say the reply there too (does nothing otherwise).
    svc.speak_turn(container, meeting, turn)
    return turn


@router.post("/{meeting_id}/heard", response_model=UtteranceOut, dependencies=[Depends(require_adapter_key)])
def heard_in_meeting(
    meeting_id: str, data: UtteranceIn, container: Container = Depends(get_container), db: Session = Depends(get_db)
):
    """Called by the listener with one finished turn of speech; the reply is spoken in the meeting."""
    meeting = svc.get_meeting(db, meeting_id)
    session = container.sessions.get(meeting_id)
    # With a single participant their Teams display name need not match the name in the app.
    alone = session is not None and len(session.agent.participants) == 1
    svc.publish_turn(container, meeting.id, "thinking")
    turn = svc.handle_utterance(container, db, meeting, None if alone else data.speaker, data.text)
    svc.speak_turn(container, meeting, turn)
    return turn


@router.post("/{meeting_id}/user-speaking", status_code=204, dependencies=[Depends(require_adapter_key)])
def user_speaking(meeting_id: str, container: Container = Depends(get_container), db: Session = Depends(get_db)):
    svc.user_started_speaking(container, svc.get_meeting(db, meeting_id))


@router.post("/{meeting_id}/adapter-events", response_model=MeetingOut, dependencies=[Depends(require_adapter_key)])
def adapter_event(
    meeting_id: str, data: AdapterEventIn, container: Container = Depends(get_container), db: Session = Depends(get_db)
):
    return _out(container, svc.apply_adapter_event(container, db, svc.get_meeting(db, meeting_id), data))


@router.get("/{meeting_id}/updates", response_model=list[ParticipantUpdate])
def get_updates(meeting_id: str, container: Container = Depends(get_container), db: Session = Depends(get_db)):
    svc.get_meeting(db, meeting_id)
    return svc.get_updates(container, meeting_id)


@router.put("/{meeting_id}/updates/{participant}", response_model=ParticipantUpdate)
def correct_update(
    meeting_id: str,
    participant: str,
    data: ParticipantUpdate,
    container: Container = Depends(get_container),
    db: Session = Depends(get_db),
):
    """Organiser corrections before approval."""
    svc.get_meeting(db, meeting_id)
    return svc.replace_update(container, meeting_id, participant, data)


@router.post("/{meeting_id}/approve", response_model=ApprovedReport)
def approve(meeting_id: str, data: ApproveIn, container: Container = Depends(get_container), db: Session = Depends(get_db)):
    meeting = svc.get_meeting(db, meeting_id)
    return report_service.approve(container, db, meeting, data.approved_by, data.organiser_notes)


@ws_router.websocket("/ws/meetings/{meeting_id}")
async def live_events(websocket: WebSocket, meeting_id: str):
    container: Container = websocket.app.state.container
    await websocket.accept()
    sub = container.hub.subscribe(meeting_id)
    try:
        await websocket.send_json({"type": "connected"})
        snapshot = svc.session_snapshot(container, meeting_id)
        if snapshot:
            await websocket.send_json({"type": "state", **snapshot})
        while True:
            await websocket.send_json(await sub.queue.get())
    except WebSocketDisconnect:
        pass
    finally:
        container.hub.unsubscribe(meeting_id, sub)
