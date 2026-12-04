from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_container, get_db
from app.schemas.api import ReportListItem
from app.schemas.report import ApprovedReport
from app.services import report_service
from app.services.container import Container

router = APIRouter(prefix="/api/reports", tags=["reports"])


@router.get("", response_model=list[ReportListItem])
def list_reports(container: Container = Depends(get_container), db: Session = Depends(get_db)):
    return report_service.list_reports(container, db)


@router.get("/{report_id}", response_model=ApprovedReport)
def get_report(report_id: str, container: Container = Depends(get_container), db: Session = Depends(get_db)):
    return report_service.get_report(container, db, report_id)
