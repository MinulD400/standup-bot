from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.models import Participant
from app.schemas.api import ParticipantIn, ParticipantOut

router = APIRouter(prefix="/api/participants", tags=["participants"])


@router.get("", response_model=list[ParticipantOut])
def list_participants(db: Session = Depends(get_db)):
    return list(db.scalars(select(Participant).where(Participant.active.is_(True)).order_by(Participant.id)))


@router.post("", response_model=ParticipantOut, status_code=201)
def create_participant(data: ParticipantIn, db: Session = Depends(get_db)):
    if db.scalar(select(Participant).where(Participant.display_name == data.display_name)):
        raise HTTPException(status_code=409, detail="A participant with that name already exists.")
    participant = Participant(**data.model_dump())
    db.add(participant)
    db.commit()
    db.refresh(participant)
    return participant


@router.delete("/{participant_id}", status_code=204)
def delete_participant(participant_id: int, db: Session = Depends(get_db)):
    participant = db.get(Participant, participant_id)
    if participant is None:
        raise HTTPException(status_code=404, detail="Participant not found.")
    participant.active = False
    db.commit()
