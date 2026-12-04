from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import get_container
from app.integrations.jira_client import JiraError, JiraNotConfigured, JiraNotFound
from app.services.container import Container

router = APIRouter(prefix="/api/jira", tags=["jira"])


def _call(fn, *args):
    try:
        return fn(*args)
    except JiraNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except JiraNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except JiraError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/status")
def jira_status(container: Container = Depends(get_container)):
    return {"configured": container.settings.jira_configured, "read_only": True}


@router.get("/issues/{key}")
def get_issue(key: str, container: Container = Depends(get_container)):
    return _call(container.jira.get_issue, key).brief()


@router.get("/users/{account_id}/issues")
def get_user_issues(account_id: str, container: Container = Depends(get_container)):
    return [i.brief() for i in _call(container.jira.get_user_issues, account_id)]


@router.get("/sprints/{board_id}/issues")
def get_sprint_issues(board_id: int, container: Container = Depends(get_container)):
    getter = getattr(container.jira, "get_sprint_issues", None)
    if getter is None:
        raise HTTPException(status_code=501, detail="Sprint lookups are not supported by this Jira source.")
    return [i.brief() for i in _call(getter, board_id)]
