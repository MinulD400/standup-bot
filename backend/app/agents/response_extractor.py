"""Turns what a participant said into structured items.

Two implementations share one interface:
  * RuleBasedExtractor  - deterministic, offline, no data leaves the machine (default)
  * LLMResponseExtractor - OpenAI-compatible chat API; falls back to the rule-based one on any failure

Both return structured items only. Jira verification happens afterwards in the agent.
"""
from __future__ import annotations

import json
import logging
import re
from typing import Iterable, Protocol

import httpx

from app.schemas.standup import BlockerItem, ClaimedStatus, TodayItem, YesterdayItem

_KEY_RE = re.compile(r"\b([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,6})\b")
_SENTENCE_SPLIT = re.compile(r"(?<=[.!?;])\s+")

_REVIEW_RE = re.compile(r"\b(pull request|ready for review|in review|code review|(?:opened|created|raised) (?:a )?pr)\b", re.I)
_DONE_RE = re.compile(r"\b(complet(?:ed|e)|finish(?:ed)?|done|wrapped up|merged|shipped|closed|resolved)\b", re.I)
_PROGRESS_RE = re.compile(r"\b(started|working on|in progress|continu(?:e|ed|ing)|ongoing|halfway)\b", re.I)
_NO_BLOCKER_RE = re.compile(
    r"^\W*(no|none|nope|nothing|nah|not really|no blockers?|all good|i'?m (?:good|fine)|nothing blocking)\b", re.I
)
_TEAM_RE = re.compile(
    r"(?:\bfrom|\bwaiting (?:on|for)|\bblocked by|\bdepends on)\s+(?:the\s+)?([A-Za-z][A-Za-z ]*?)(?:\s+team)?\s*(?:[.,;]|$)",
    re.I,
)


def find_issue_keys(text: str, known_keys: Iterable[str] = ()) -> list[str]:
    """Find Jira keys like PROJ-124 (also spoken 'proj 124' when the project prefix is known)."""
    known = {k.upper() for k in known_keys}
    found: list[tuple[int, str]] = []
    for match in _KEY_RE.finditer(text):
        key = f"{match.group(1).upper()}-{match.group(2)}"
        # Avoid false positives such as "covid-19": require upper-case in the text or a known key.
        if match.group(1).isupper() or key in known:
            found.append((match.start(), key))
    for prefix in {k.split("-")[0] for k in known}:
        for match in re.finditer(rf"\b{re.escape(prefix)}[\s_]*(\d{{1,6}})\b", text, re.I):
            found.append((match.start(), f"{prefix}-{match.group(1)}"))
    ordered: list[str] = []
    for _, key in sorted(found):
        if key not in ordered:
            ordered.append(key)
    return ordered


def detect_status(text: str) -> ClaimedStatus | None:
    if _REVIEW_RE.search(text):
        return "in_review"
    if _DONE_RE.search(text):
        return "done"
    if _PROGRESS_RE.search(text):
        return "in_progress"
    return None


def _sentences(text: str) -> list[str]:
    return [s.strip() for s in _SENTENCE_SPLIT.split(text.strip()) if s.strip()]


def _split_by_key(text: str, known_keys: Iterable[str]) -> list[tuple[str | None, str]]:
    """Pair each mentioned issue key with the sentences that mention it; leftovers get key=None."""
    keys = find_issue_keys(text, known_keys)
    if not keys:
        return [(None, text.strip())]
    sentences = _sentences(text)
    pairs: list[tuple[str | None, str]] = []
    used: set[int] = set()
    for key in keys:
        idx = [i for i, s in enumerate(sentences) if key in find_issue_keys(s, known_keys)]
        used.update(idx)
        pairs.append((key, " ".join(sentences[i] for i in idx) or text.strip()))
    leftovers = [s for i, s in enumerate(sentences) if i not in used]
    if leftovers:
        pairs.append((None, " ".join(leftovers)))
    return pairs


class ResponseExtractor(Protocol):
    def extract_yesterday(self, text: str, known_keys: list[str]) -> list[YesterdayItem]: ...

    def extract_today(self, text: str, known_keys: list[str]) -> list[TodayItem]: ...

    def extract_blockers(self, text: str) -> list[BlockerItem]: ...


class RuleBasedExtractor:
    def extract_yesterday(self, text: str, known_keys: list[str]) -> list[YesterdayItem]:
        return [
            YesterdayItem(issue_key=key, reported_update=segment, claimed_status=detect_status(segment) if key else None)
            for key, segment in _split_by_key(text, known_keys)
            if segment
        ]

    def extract_today(self, text: str, known_keys: list[str]) -> list[TodayItem]:
        return [TodayItem(issue_key=key, reported_plan=segment) for key, segment in _split_by_key(text, known_keys) if segment]

    def extract_blockers(self, text: str) -> list[BlockerItem]:
        cleaned = text.strip()
        if not cleaned or _NO_BLOCKER_RE.match(cleaned):
            return []
        team = _TEAM_RE.search(cleaned)
        return [BlockerItem(description=cleaned, related_team=team.group(1).strip() if team else None)]


_SYSTEM_PROMPT = (
    "You extract structured daily-standup data from one participant's spoken answer. "
    "Return ONLY JSON. Never invent Jira keys; only use keys that appear in the answer. "
    "claimed_status must be one of: done, in_review, in_progress, or null."
)


class LLMResponseExtractor:
    """Structured extraction through an OpenAI-compatible chat completions API.

    Privacy: this sends the participant's utterance to the configured LLM provider. Only enable it
    (DSA_LLM_API_KEY) once that is approved for your organisation.
    """

    def __init__(
        self,
        api_key: str,
        model: str,
        base_url: str,
        fallback: ResponseExtractor | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._base_url = base_url.rstrip("/")
        self._fallback = fallback or RuleBasedExtractor()
        self._transport = transport

    def _complete_json(self, instruction: str, text: str) -> dict:
        try:
            return self._request_json(instruction, text)
        except Exception as exc:
            # Log the kind of failure only, never what the participant said.
            status = getattr(getattr(exc, "response", None), "status_code", "")
            logging.getLogger("dsa.llm").warning(
                "AI extraction failed (%s %s); using rules.", type(exc).__name__, status
            )
            raise

    def _request_json(self, instruction: str, text: str) -> dict:
        with httpx.Client(timeout=30.0, transport=self._transport) as client:
            response = client.post(
                f"{self._base_url}/chat/completions",
                headers={"Authorization": f"Bearer {self._api_key}"},
                json={
                    "model": self._model,
                    "temperature": 0,
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {"role": "system", "content": _SYSTEM_PROMPT},
                        {"role": "user", "content": f"{instruction}\n\nAnswer: {text}"},
                    ],
                },
            )
            response.raise_for_status()
            return json.loads(response.json()["choices"][0]["message"]["content"])

    def extract_yesterday(self, text: str, known_keys: list[str]) -> list[YesterdayItem]:
        try:
            data = self._complete_json(
                'Return {"items":[{"issue_key":str|null,"reported_update":str,"claimed_status":str|null}]} '
                "describing what the person completed or worked on yesterday.",
                text,
            )
            return [YesterdayItem(**item) for item in data.get("items", [])] or self._fallback.extract_yesterday(text, known_keys)
        except Exception:
            return self._fallback.extract_yesterday(text, known_keys)

    def extract_today(self, text: str, known_keys: list[str]) -> list[TodayItem]:
        try:
            data = self._complete_json(
                'Return {"items":[{"issue_key":str|null,"reported_plan":str}]} describing today\'s plan.', text
            )
            return [TodayItem(**item) for item in data.get("items", [])] or self._fallback.extract_today(text, known_keys)
        except Exception:
            return self._fallback.extract_today(text, known_keys)

    def extract_blockers(self, text: str) -> list[BlockerItem]:
        try:
            data = self._complete_json(
                'Return {"blockers":[{"description":str,"related_team":str|null}]}; empty list if none.', text
            )
            return [BlockerItem(**item) for item in data.get("blockers", [])]
        except Exception:
            return self._fallback.extract_blockers(text)
