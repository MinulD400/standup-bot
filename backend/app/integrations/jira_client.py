"""Read-only Jira Cloud REST API v3 client.

Authentication here is email + API token (fine for a test project). For a production
integration, switch to OAuth 2.0 (3LO) with minimal scopes and keep tokens on the backend.
"""
from __future__ import annotations

import os
import re
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from app.integrations.http import kept_open

# "Start date" is a custom field whose id can differ between Jira sites.
START_FIELD = os.environ.get("JIRA_START_FIELD", "").strip() or "customfield_10015"
# The CapEx code is the "Project Code" list on this site.
CAPEX_FIELD = os.environ.get("JIRA_CAPEX_FIELD", "").strip() or "customfield_10741"
ISSUE_FIELDS = ["summary", "status", "assignee", "priority", "description", "updated", "issuetype",
                "labels", "duedate", "timespent", START_FIELD, CAPEX_FIELD]
REQUIRED_LABEL = os.environ.get("JIRA_REQUIRED_LABEL", "").strip() or "agent"  # finished work needs a label containing this
_NO_WORK_LOG = {"story", "epic"}  # time is logged on their tasks and sub-tasks instead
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
    labels: tuple[str, ...] = ()
    start_date: str | None = None
    due_date: str | None = None
    time_spent: int = 0  # seconds logged
    assignee_id: str | None = None
    capex_code: str | None = None

    @property
    def takes_work_logs(self) -> bool:
        return (self.issue_type or "").lower() not in _NO_WORK_LOG

    @property
    def started(self) -> bool:
        """Some workflows file a review status under "To Do", though the work is already under way."""
        return self.status_category != "new" or "review" in self.status.lower()

    @property
    def has_required_label(self) -> bool:
        return any(REQUIRED_LABEL.lower() in label.lower() for label in self.labels)

    def spoken_facts(self) -> str:
        """What is on the ticket now, in words to read aloud. Never left to the model."""
        label = ", ".join(self.labels)
        fields = [(f"labels {label}", "labels", bool(self.labels)),
                  ("a start date", "start date", bool(self.start_date)),
                  ("an end date", "end date", bool(self.due_date))]
        if self.takes_work_logs:
            fields.append((f"{round(self.time_spent / 3600, 1):g} hours logged", "work log", bool(self.time_spent)))
        if self.status_category == "done" and self.labels and not self.has_required_label:
            fields.append(("", f"'{REQUIRED_LABEL}' label", False))
        have = [text for text, _, filled in fields if filled]
        lack = [name for _, name, filled in fields if not filled]
        words = f"Jira shows {self.key} as {self.status}."
        if have:
            words += f" It has {', '.join(have)}."
        words += f" Missing: {', '.join(lack)}." if lack else " Nothing is missing."
        if not self.takes_work_logs:
            words += f" It is {'an epic' if (self.issue_type or '').lower() == 'epic' else 'a story'}, so log time on its tasks."
        return words

    def missing(self) -> list[str]:
        """What is still to be filled in: less for current work than for finished work."""
        if not self.started:
            return []
        done = self.status_category == "done"
        gaps = []
        if done and not self.has_required_label:
            gaps.append(f"'{REQUIRED_LABEL}' label")
        if not self.start_date:
            gaps.append("start date")
        if not done:
            return gaps
        if not self.due_date:
            gaps.append("end date")
        if self.takes_work_logs and not self.time_spent:
            gaps.append("work log")
        return gaps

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
        labels=tuple(fields.get("labels") or ()),
        start_date=fields.get(START_FIELD),
        due_date=fields.get("duedate"),
        time_spent=fields.get("timespent") or 0,
        assignee_id=(fields.get("assignee") or {}).get("accountId"),
        capex_code=(fields.get(CAPEX_FIELD) or {}).get("value"),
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
        self._api_url = self._base_url  # replaced when the token turns out to be a scoped one
        self._address_checked = False
        # Kept open, so each request does not set up a new secure connection.
        self._http = kept_open(timeout, transport)

    @property
    def configured(self) -> bool:
        return bool(self._base_url and self._email and self._token)

    def _request(self, method: str, path: str, **kwargs: Any) -> Any:
        if not self.configured:
            raise JiraNotConfigured("Jira is not configured (set JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN).")
        response = self._send(method, path, **kwargs)
        # "Scoped" API tokens work only through api.atlassian.com. The site address treats them as anonymous,
        # answering 401, or 404 for a ticket.
        on_site = self._api_url == self._base_url and self._base_url.endswith(".atlassian.net")
        if on_site and response.status_code in (401, 404):
            gateway = self._gateway_url()
            if gateway:
                self._api_url = gateway
                retried = self._send(method, path, **kwargs)
                if retried.status_code == 401:
                    self._api_url = self._base_url
                else:
                    response = retried
        # A search sent to the site address with a scoped token answers 200 with nothing in it. When that
        # happens, make one call that does fail there, and repeat the search if it moved us to the gateway.
        empty = path.endswith(("/search", "/search/jql")) and response.status_code == 200 and (
            response.content.strip() == b"[]" or b'"issues":[]' in response.content.replace(b" ", b"")
        )
        if empty and not self._address_checked and self._api_url == self._base_url and self._base_url.endswith(".atlassian.net"):
            self._address_checked = True
            try:
                self._request("GET", "/rest/api/3/myself")
            except JiraError:
                self._address_checked = False  # try again next time
            if self._api_url != self._base_url:
                response = self._send(method, path, **kwargs)
        if response.status_code == 404:
            raise JiraNotFound("Jira resource not found.")
        if response.status_code >= 400:
            raise JiraError(f"Jira returned HTTP {response.status_code}.")
        return response.json() if response.content else {}

    def _gateway_url(self) -> str | None:
        try:
            with httpx.Client(transport=self._transport, timeout=self._timeout) as client:
                cloud_id = client.get(f"{self._base_url}/_edge/tenant_info").json()["cloudId"]
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            return None
        return f"https://api.atlassian.com/ex/jira/{cloud_id}"

    def _send(self, method: str, path: str, **kwargs: Any) -> httpx.Response:
        try:
            return self._http.request(
                method,
                self._api_url + path,
                auth=(self._email, self._token),
                headers={"Accept": "application/json"},
                **kwargs,
            )
        except httpx.HTTPError as exc:
            raise JiraError(f"Could not reach Jira: {exc}") from exc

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

    def get_recently_done(self, account_id: str) -> list[JiraIssue]:
        if not _ACCOUNT_ID.match(account_id or ""):
            raise JiraError("Invalid Jira account id.")
        return self._search(f'assignee = "{account_id}" AND statusCategory = Done AND updated >= -14d', 20)

    def get_statuses(self, project_key: str) -> list[str]:
        """The status names of this project's own workflow."""
        if not re.match(r"^[A-Z][A-Z0-9_]+$", project_key or ""):
            raise JiraError("Invalid Jira project key.")
        types = self._request("GET", f"/rest/api/3/project/{project_key}/statuses")
        names = [s.get("name") for t in (types if isinstance(types, list) else []) for s in t.get("statuses", [])]
        return list(dict.fromkeys(n for n in names if n))

    def find_account_id(self, name: str) -> str | None:
        """The account of the one Jira user whose name matches; None when there is no single match."""
        wanted = set(name.lower().split())
        if not wanted:
            return None
        users = self._request("GET", "/rest/api/3/user/search", params={"query": name, "maxResults": 20})
        matches = []
        for user in users if isinstance(users, list) else []:
            words = set(str(user.get("displayName", "")).lower().split())
            if user.get("active") and user.get("accountType") == "atlassian" and words:
                if wanted <= words or words <= wanted:
                    matches.append(user.get("accountId"))
        return matches[0] if len(matches) == 1 else None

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
