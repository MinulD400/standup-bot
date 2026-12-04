"""Dependency container: wires settings, Jira, AI extractor, Teams adapter, sessions and events."""
from __future__ import annotations

from dataclasses import dataclass, field

from sqlalchemy.orm import Session, sessionmaker

from app.agents.response_extractor import LLMResponseExtractor, ResponseExtractor, RuleBasedExtractor
from app.config import Settings
from app.database.session import make_engine, make_session_factory
from app.integrations.jira_client import JiraClient, JiraSource
from app.integrations.recall_client import RecallClient
from app.integrations.teams_client import TeamsAdapterClient
from app.schemas.report import ApprovedReport
from app.services.events import EventHub
from app.services.session_service import SessionStore


@dataclass
class Container:
    settings: Settings
    jira: JiraSource
    extractor: ResponseExtractor
    adapter: TeamsAdapterClient | RecallClient
    session_factory: sessionmaker[Session]
    sessions: SessionStore = field(default_factory=SessionStore)
    hub: EventHub = field(default_factory=EventHub)
    memory_reports: dict[str, ApprovedReport] = field(default_factory=dict)


def build_container(settings: Settings) -> Container:
    extractor: ResponseExtractor = (
        LLMResponseExtractor(settings.llm_api_key, settings.llm_model, settings.llm_base_url)
        if settings.llm_api_key
        else RuleBasedExtractor()
    )
    return Container(
        settings=settings,
        jira=JiraClient(settings.jira_base_url, settings.jira_email, settings.jira_api_token),
        extractor=extractor,
        adapter=(
            RecallClient(settings.recall_api_key, settings.recall_region)
            if settings.recall_api_key and settings.recall_region
            else TeamsAdapterClient(settings.teams_adapter_url, settings.adapter_shared_secret)
        ),
        session_factory=make_session_factory(make_engine(settings.database_url)),
    )
