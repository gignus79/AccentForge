"""Storage of the Anthropic API key in the macOS Keychain, plus log redaction.

The key is never written to files, never returned by the API and never logged (PRD §0, §8).
"""

from __future__ import annotations

import contextlib
import logging
import re
from typing import Protocol

_KEY_PATTERN = re.compile(r"sk-ant-[A-Za-z0-9_\-]+")


class KeyStore(Protocol):
    def get(self) -> str | None: ...
    def set(self, value: str) -> None: ...
    def delete(self) -> None: ...


class KeychainStore:
    def __init__(self, service: str, account: str) -> None:
        self._service = service
        self._account = account

    def get(self) -> str | None:
        import keyring

        return keyring.get_password(self._service, self._account)

    def set(self, value: str) -> None:
        import keyring

        keyring.set_password(self._service, self._account, value)

    def delete(self) -> None:
        import keyring
        from keyring.errors import PasswordDeleteError

        with contextlib.suppress(PasswordDeleteError):  # already absent
            keyring.delete_password(self._service, self._account)


class MemoryKeyStore:
    """In-memory store for tests."""

    def __init__(self, value: str | None = None) -> None:
        self._value = value

    def get(self) -> str | None:
        return self._value

    def set(self, value: str) -> None:
        self._value = value

    def delete(self) -> None:
        self._value = None


def redact(text: str) -> str:
    return _KEY_PATTERN.sub("sk-ant-***", text)


class RedactingFilter(logging.Filter):
    """Masks anything that looks like an Anthropic key in log records."""

    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        clean = redact(message)
        if clean != message:
            record.msg, record.args = clean, None
        return True
