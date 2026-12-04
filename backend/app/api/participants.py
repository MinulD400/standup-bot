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
    participant = db.scalar(select(Participant).where(Participant.display_name == data.display_name))
    if participant is None:
        participant = Participant(**data.model_dump())
        db.add(participant)
    elif participant.active:
        raise HTTPException(status_code=409, detail="A participant with that name already exists.")
    else:  # added again after being removed
        for field, value in data.model_dump().items():
            setattr(participant, field, value)
        participant.active = True
    db.commit()
    db.refresh(participant)
    return participant


@router.put("/{participant_id}", response_model=ParticipantOut)
def update_participant(participant_id: int, data: ParticipantIn, db: Session = Depends(get_db)):
    participant = db.get(Participant, participant_id)
    if participant is None or not participant.active:
        raise HTTPException(status_code=404, detail="Participant not found.")
    other = db.scalar(select(Participant).where(Participant.display_name == data.display_name))
    if other is not None and other.id != participant_id:
        detail = "A participant with that name already exists." if other.active else "A removed member has that name. Add them again instead."
        raise HTTPException(status_code=409, detail=detail)
    for field, value in data.model_dump().items():
        setattr(participant, field, value)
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
