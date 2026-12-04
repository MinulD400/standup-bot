from __future__ import annotations


class NotFoundError(Exception):
    pass


class ConflictError(Exception):
    pass


class ServiceUnavailableError(Exception):
    pass
