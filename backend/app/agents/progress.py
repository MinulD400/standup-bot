"""Says what the assistant is doing right now, to whoever is watching the current request.

Step texts name actions and ticket ids only, never what a person said.
"""
from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from typing import Callable, Iterator

_listener: ContextVar[Callable[[str, bool], None] | None] = ContextVar("progress_listener", default=None)


def step(text: str) -> None:
    """A new piece of work has started."""
    listener = _listener.get()
    if listener:
        listener(text, False)


def result(text: str) -> None:
    """How the current piece of work turned out."""
    listener = _listener.get()
    if listener:
        listener(text, True)


@contextmanager
def watch(listener: Callable[[str, bool], None]) -> Iterator[None]:
    token = _listener.set(listener)
    try:
        yield
    finally:
        _listener.reset(token)
