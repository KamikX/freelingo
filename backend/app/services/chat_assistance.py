"""Split and validate the optional assisted-chat payload appended to a reply."""

from __future__ import annotations

import json
from typing import Any

from pydantic import ValidationError

from app.schemas.chat import ChatAssistance, ChatAssistanceRequest

ASSISTANCE_DELIMITER = "<<<ASSISTANCE>>>"

_DELIMITER_PATTERNS = (
    ASSISTANCE_DELIMITER,
    f"\n{ASSISTANCE_DELIMITER}",
    f"\r\n{ASSISTANCE_DELIMITER}",
)


class AssistanceStreamSplitter:
    """Emit only the visible reply while holding a possible delimiter prefix."""

    def __init__(self) -> None:
        self._pending = ""
        self._appendix_parts: list[str] = []
        self.delimiter_found = False

    def feed(self, text: str) -> str:
        if not text:
            return ""
        if self.delimiter_found:
            self._appendix_parts.append(text)
            return ""

        self._pending += text
        index = self._pending.find(ASSISTANCE_DELIMITER)
        if index != -1:
            before = self._pending[:index]
            if before.endswith("\r\n"):
                before = before[:-2]
            elif before.endswith("\n"):
                before = before[:-1]
            remainder = self._pending[index + len(ASSISTANCE_DELIMITER) :]
            self._pending = ""
            self.delimiter_found = True
            self._appendix_parts.append(remainder)
            return before

        return self._emit_safe_prefix()

    def _emit_safe_prefix(self) -> str:
        keep = 0
        for pattern in _DELIMITER_PATTERNS:
            upper = min(len(self._pending), len(pattern) - 1)
            for length in range(upper, keep, -1):
                if pattern.startswith(self._pending[-length:]):
                    keep = length
                    break
        if keep:
            safe = self._pending[:-keep]
            self._pending = self._pending[-keep:]
            return safe
        safe = self._pending
        self._pending = ""
        return safe

    def finish(self) -> str:
        if self.delimiter_found:
            return ""
        remainder = self._pending
        self._pending = ""
        return remainder

    @property
    def appendix(self) -> str:
        return "".join(self._appendix_parts)


def parse_assistance_payload(raw: str, options: ChatAssistanceRequest) -> ChatAssistance | None:
    """Validate the JSON appendix and drop aids that were not requested."""
    if not raw.strip():
        return None
    try:
        data: Any = json.loads(raw)
    except json.JSONDecodeError, TypeError:
        return None
    if not isinstance(data, dict):
        return None

    learner = data.get("learner")
    reply = data.get("reply")
    if isinstance(learner, dict):
        learner = dict(learner)
        if not options.ipa:
            learner.pop("ipa", None)
        if not options.approximate_pronunciation:
            learner.pop("approximate_pronunciation", None)
    if isinstance(reply, dict):
        reply = dict(reply)
        if not options.ipa:
            reply.pop("ipa", None)
        if not options.approximate_pronunciation:
            reply.pop("approximate_pronunciation", None)

    try:
        return ChatAssistance.model_validate({"learner": learner, "reply": reply})
    except ValidationError:
        return None
