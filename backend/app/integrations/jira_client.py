"""Read-only Jira Cloud REST API v3 client.

Authentication here is email + API token (fine for a test project). For a production
integration, switch to OAuth 2.0 (3LO) with minimal scopes and keep tokens on the backend.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

ISSUE_FIELDS = ["summary", "status", "assignee", "priority", "description", "updated", "issuetype"]
_ISSUE_KEY = re.compile(r"^[A-Z][A-Z0-9_]+-\d+$")
_ACCOUNT_ID = re.compile(r"^[A-Za-z0-9:_\-]+$")


class JiraError(Exception):
    """Base class for Jira failures."""


class JiraNotConfigured(JiraError):
    pass


class JiraNotFound(JiraError):
    pass


@dataclass(frozen=True)
class JiraIssue:
    key: str
    summary: str
    status: str
    status_category: str  # "new" | "indeterminate" | "done"
    assignee: str | None = None
    priority: str | None = None
    issue_type: str | None = None
    updated: str | None = None
    description: str | None = None

    def brief(self) -> dict[str, Any]:
        return {
            "key": self.key,
            "summary": self.summary,
            "status": self.status,
            "status_category": self.status_category,
            "assignee": self.assignee,
            "priority": self.priority,
            "issue_type": self.issue_type,
            "updated": self.updated,
        }


@dataclass(frozen=True)
class IssueVerification:
    issue_key: str
    found: bool
    jira_status: str | None
    jira_status_category: str | None
    matches: bool | None  # None when nothing was claimed or the issue was not found
    reason: str


class JiraSource(Protocol):
    """What the conversation engine needs from Jira (lets tests substitute a fake)."""

    def get_user_issues(self, account_id: str, max_results: int = 20) -> list[JiraIssue]: ...

    def get_issue(self, issue_key: str) -> JiraIssue: ...


def adf_to_text(node: Any) -> str:
    """Flatten an Atlassian Document Format tree to plain text."""
    if node is None:
        return ""
    if isinstance(node, str):
        return node
    if isinstance(node, list):
        return " ".join(t for t in (adf_to_text(n) for n in node) if t)
    if isinstance(node, dict):
        if node.get("type") == "text":
            return str(node.get("text", ""))
        return adf_to_text(node.get("content"))
    return ""


def status_matches(claimed: str, issue: JiraIssue) -> bool:
    """Does a claimed status ('done' | 'in_review' | 'in_progress') agree with the Jira issue?"""
    name = issue.status.lower()
    if claimed == "done":
        return issue.status_category == "done" or name in {"done", "closed", "resolved"}
    if claimed == "in_review":
        return issue.status_category == "done" or any(w in name for w in ("review", "qa", "test", "verify"))
    if claimed == "in_progress":
        return issue.status_category == "indeterminate"
    return True


def _parse_issue(raw: dict[str, Any]) -> JiraIssue:
    fields = raw.get("fields") or {}
    status = fields.get("status") or {}
    return JiraIssue(
        key=raw.get("key", ""),
        summary=fields.get("summary") or "",
        status=status.get("name") or "Unknown",
        status_category=((status.get("statusCategory") or {}).get("key")) or "indeterminate",
        assignee=(fields.get("assignee") or {}).get("displayName"),
        priority=(fields.get("priority") or {}).get("name"),
        issue_type=(fields.get("issuetype") or {}).get("name"),
        updated=fields.get("updated"),
        description=adf_to_text(fields.get("description")) or None,
    )


class JiraClient:
    def __init__(
        self,
        base_url: str,
        email: str,
        api_token: str,
        transport: httpx.BaseTransport | None = None,
        timeout: float = 15.0,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._email = email
        self._token = api_token
        self._transport = transport
        self._timeout = timeout

    @property
    def configured(self) -> bool:
        return bool(self._base_url and self._email and self._token)

    def _request(self, method: str, path: str, **kwargs: Any) -> Any:
        if not self.configured:
            raise JiraNotConfigured("Jira is not configured (set JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN).")
        try:
            with httpx.Client(
                base_url=self._base_url,
                auth=(self._email, self._token),
                headers={"Accept": "application/json"},
                transport=self._transport,
                timeout=self._timeout,
            ) as client:
                response = client.request(method, path, **kwargs)
        except httpx.HTTPError as exc:
            raise JiraError(f"Could not reach Jira: {exc}") from exc
        if response.status_code == 404:
            raise JiraNotFound("Jira resource not found.")
        if response.status_code >= 400:
            raise JiraError(f"Jira returned HTTP {response.status_code}.")
        return response.json() if response.content else {}

    def _search(self, jql: str, max_results: int) -> list[JiraIssue]:
        data = self._request(
            "POST",
            "/rest/api/3/search/jql",
            json={"jql": jql, "fields": ISSUE_FIELDS, "maxResults": max_results},
        )
        return [_parse_issue(item) for item in data.get("issues", [])]

    def get_user_issues(self, account_id: str, max_results: int = 20) -> list[JiraIssue]:
        if not _ACCOUNT_ID.match(account_id or ""):
            raise JiraError("Invalid Jira account id.")
        jql = f'assignee = "{account_id}" AND statusCategory != Done ORDER BY updated DESC'
        return self._search(jql, max_results)

    def get_issue(self, issue_key: str) -> JiraIssue:
        key = (issue_key or "").strip().upper()
        if not _ISSUE_KEY.match(key):
            raise JiraError("Invalid Jira issue key.")
        data = self._request("GET", f"/rest/api/3/issue/{key}", params={"fields": ",".join(ISSUE_FIELDS)})
        return _parse_issue(data)

    def get_sprint_issues(self, board_id: int, max_results: int = 50) -> list[JiraIssue]:
        """Issues in the board's active sprint (Jira Software / agile API)."""
        sprints = self._request("GET", f"/rest/agile/1.0/board/{int(board_id)}/sprint", params={"state": "active"})
        values = sprints.get("values", [])
        if not values:
            return []
        data = self._request(
            "GET",
            f"/rest/agile/1.0/sprint/{values[0]['id']}/issue",
            params={"fields": ",".join(ISSUE_FIELDS), "maxResults": max_results},
        )
        return [_parse_issue(item) for item in data.get("issues", [])]

    def verify_issue_status(self, issue_key: str, reported_status: str | None = None) -> IssueVerification:
        key = (issue_key or "").strip().upper()
        try:
            issue = self.get_issue(key)
        except JiraNotFound:
            return IssueVerification(key, False, None, None, None, f"{key} was not found in Jira.")
        if not reported_status:
            return IssueVerification(key, True, issue.status, issue.status_category, None, "Issue exists.")
        ok = status_matches(reported_status, issue)
        reason = "Matches Jira." if ok else f"Reported '{reported_status}' but Jira shows '{issue.status}'."
        return IssueVerification(key, True, issue.status, issue.status_category, ok, reason)
