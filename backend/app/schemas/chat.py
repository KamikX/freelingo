from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, StrictBool, field_serializer, field_validator


class ChatAssistanceRequest(BaseModel):
    ipa: StrictBool
    approximate_pronunciation: StrictBool


class LearnerAssistance(BaseModel):
    kind: Literal["translation", "correction", "mixed", "original"]
    text: str | None = None
    note: str | None = None
    ipa: str | None = None
    approximate_pronunciation: str | None = None

    @field_validator("text", "note", "ipa", "approximate_pronunciation")
    @classmethod
    def clean_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class ReplyAssistance(BaseModel):
    translation: str
    ipa: str | None = None
    approximate_pronunciation: str | None = None

    @field_validator("translation")
    @classmethod
    def clean_translation(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("translation must not be empty")
        return cleaned

    @field_validator("ipa", "approximate_pronunciation")
    @classmethod
    def clean_pronunciation(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class ChatAssistance(BaseModel):
    learner: LearnerAssistance
    reply: ReplyAssistance

    @field_serializer("learner")
    def serialize_learner(self, learner: LearnerAssistance) -> dict:
        return learner.model_dump(exclude_none=True)

    @field_serializer("reply")
    def serialize_reply(self, reply: ReplyAssistance) -> dict:
        return reply.model_dump(exclude_none=True)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=5000)
    conversation_id: int | None = None
    assistance: ChatAssistanceRequest | None = None


class ChatHistoryItem(BaseModel):
    role: str
    content: str
    assistance: ChatAssistance | None = None


class ChatHistoryResponse(BaseModel):
    messages: list[ChatHistoryItem]


class ConversationCreate(BaseModel):
    title: str | None = None


class ConversationResponse(BaseModel):
    id: int
    title: str
    source: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
