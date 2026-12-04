from __future__ import annotations

import dataclasses

import pytest
from fastapi.testclient import TestClient

from app.agents.response_extractor import RuleBasedExtractor
from app.config import Settings
from app.database.session import make_engine, make_session_factory
from app.integrations.jira_client import JiraIssue, JiraNotFound
from app.integrations.teams_client import TeamsAdapterClient
from app.main import create_app
from app.services.container import Container

AUTH = JiraIssue("PROJ-124", "Authentication changes", "In Progress", "indeterminate")
DASH = JiraIssue("PROJ-130", "Dashboard", "To Do", "new")
OLD = JiraIssue("PROJ-99", "Old task", "Done", "done")


class FakeJira:
    """In-memory stand-in for Jira so the conversation engine can be tested without network access."""

    def __init__(self) -> None:
        self.issues = {i.key: i for i in (AUTH, DASH, OLD)}
        self.by_user = {"acc-1": [AUTH, DASH]}

    def get_user_issues(self, account_id: str, max_results: int = 20):
        return self.by_user.get(account_id, [])

    def get_issue(self, issue_key: str):
        if issue_key not in self.issues:
            raise JiraNotFound("missing")
        return self.issues[issue_key]


def make_settings(**overrides) -> Settings:
    base = Settings(
        database_url="sqlite://",
        jira_base_url="",
        jira_email="",
        jira_api_token="",
        llm_api_key="",
        llm_model="x",
        llm_base_url="http://llm.invalid/v1",
        teams_adapter_url="",
        adapter_shared_secret="",
        persist_reports=False,
        enable_simulation=True,
        cors_origins=("http://localhost:5173",),
    )
    return dataclasses.replace(base, **overrides)


def make_container(**setting_overrides) -> Container:
    settings = make_settings(**setting_overrides)
    return Container(
        settings=settings,
        jira=FakeJira(),
        extractor=RuleBasedExtractor(),
        adapter=TeamsAdapterClient(settings.teams_adapter_url, settings.adapter_shared_secret),
        session_factory=make_session_factory(make_engine(settings.database_url)),
    )


@pytest.fixture()
def container() -> Container:
    return make_container()


@pytest.fixture()
def client(container: Container):
    with TestClient(create_app(container)) as c:
        yield c
