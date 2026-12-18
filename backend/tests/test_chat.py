import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select

from app.models.chat_history import ChatHistory
from app.services.llm_adapter import LLMError, LLMStreamReset

_DEFAULT = object()


class FakeStream:
    def __init__(self, parts, *, tool_results=None, error=None):
        self.parts = parts
        self.tool_results = tool_results or []
        self.error = error

    def __aiter__(self):
        return self._iterate()

    async def _iterate(self):
        for part in self.parts:
            yield part
        if self.error is not None:
            raise self.error


def _sse_events(response) -> list[dict]:
    return [
        json.loads(line.removeprefix("data: "))
        for line in response.text.splitlines()
        if line.startswith("data: ")
    ]


def _tokens(events: list[dict]) -> str:
    return "".join(event["token"] for event in events if "token" in event)


async def _post_chat(client, headers, message, *, assistance=_DEFAULT, **extra):
    payload = {"message": message, **extra}
    if assistance is not _DEFAULT:
        payload["assistance"] = assistance
    return await client.post("/api/chat", headers=headers, json=payload)


@pytest.mark.asyncio
async def test_chat_returns_sse_stream(client, test_user, db_session):
    user, headers = test_user

    from tests.conftest import make_study_plan

    _ = await make_study_plan(
        db_session,
        user_id=user.id,
        cefr_level="A1",
        target_language="en-US",
        goals=["grammar"],
        duration_weeks=4,
        days_per_week=4,
        current_unit="",
        generated_plan={},
        is_active=True,
    )

    class FakeChunk:
        class Choice:
            class Delta:
                content = "Hello"

            delta = Delta()

        choices = [Choice()]

    async def fake_stream():
        yield FakeChunk()

    with patch(
        "app.routers.chat.llm_adapter.chat",
        new_callable=AsyncMock,
        return_value=fake_stream(),
    ):
        response = await client.post(
            "/api/chat",
            headers=headers,
            json={"message": "Hi"},
        )
        assert response.status_code == 200
        body = response.text
        assert "token" in body or "Hello" in body


@pytest.mark.asyncio
async def test_chat_requires_auth(client):
    response = await client.post(
        "/api/chat",
        headers={"Authorization": "Bearer invalid"},
        json={"message": "Hi"},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_chat_history_empty(client, test_user_with_plan):
    user, headers = test_user_with_plan

    response = await client.get("/api/chat/history", headers=headers)
    assert response.status_code == 200
    data = response.json()
    assert data["messages"] == []


@pytest.mark.asyncio
async def test_chat_natural_mode_keeps_delimiter_as_plain_text(
    client, test_user_with_plan, db_session
):
    _, headers = test_user_with_plan
    raw = 'Hello\n<<<ASSISTANCE>>>\n{"learner":{"kind":"original"},"reply":{"translation":"Ahoj"}}'
    chat_mock = AsyncMock(return_value=FakeStream([raw]))

    with patch("app.routers.chat.llm_adapter.chat", chat_mock):
        response = await _post_chat(client, headers, "Hi")

    assert response.status_code == 200
    events = _sse_events(response)
    assert _tokens(events) == raw
    assert not any("assistance" in event for event in events)
    assert "response_reset" not in response.text

    history = (await client.get("/api/chat/history", headers=headers)).json()["messages"]
    assert history[-1]["role"] == "assistant"
    assert history[-1]["content"] == raw
    assert history[-1]["assistance"] is None

    prompt = chat_mock.await_args.args[0][0]["content"]
    assert "<<<ASSISTANCE>>>" not in prompt


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "assistance",
    [
        {},
        {"ipa": True},
        {"ipa": "true", "approximate_pronunciation": False},
    ],
)
async def test_chat_rejects_invalid_assistance_payloads(client, test_user_with_plan, assistance):
    _, headers = test_user_with_plan
    response = await _post_chat(client, headers, "Hi", assistance=assistance)
    assert response.status_code == 422


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("ipa", "approximate"),
    [(False, False), (True, False), (False, True), (True, True)],
)
async def test_chat_assistance_toggle_combinations(client, test_user_with_plan, ipa, approximate):
    _, headers = test_user_with_plan
    appendix = {
        "learner": {
            "kind": "correction",
            "text": "I watched a comedy yesterday.",
            "note": "Slovo „yesterday“ odkazuje na minulosť.",
            "ipa": "aɪ wɒtʃt ə ˈkɒmədi ˈjestədeɪ",
            "approximate_pronunciation": "aj vočt e komedi jestrdej",
        },
        "reply": {
            "translation": "Páčilo sa ti to?",
            "ipa": "dɪd ju ɪnˈdʒɔɪ ɪt",
            "approximate_pronunciation": "did ju endžoj it",
        },
    }
    output = "Did you enjoy it?\n<<<ASSISTANCE>>>\n" + json.dumps(appendix, ensure_ascii=False)
    chat_mock = AsyncMock(return_value=FakeStream([output]))

    with patch("app.routers.chat.llm_adapter.chat", chat_mock):
        response = await _post_chat(
            client,
            headers,
            "I watch a comedy yesterday.",
            assistance={
                "ipa": ipa,
                "approximate_pronunciation": approximate,
            },
        )

    assert response.status_code == 200
    events = _sse_events(response)
    assert _tokens(events) == "Did you enjoy it?"
    assert all("<<<ASSISTANCE>>>" not in event.get("token", "") for event in events)

    assistance_events = [event["assistance"] for event in events if "assistance" in event]
    assert len(assistance_events) == 1
    assistance = assistance_events[0]
    assert assistance["learner"]["kind"] == "correction"
    assert assistance["learner"]["text"] == "I watched a comedy yesterday."
    assert assistance["learner"]["note"].startswith("Slovo")
    assert assistance["reply"]["translation"] == "Páčilo sa ti to?"
    assert ("ipa" in assistance["learner"]) is ipa
    assert ("ipa" in assistance["reply"]) is ipa
    assert ("approximate_pronunciation" in assistance["learner"]) is approximate
    assert ("approximate_pronunciation" in assistance["reply"]) is approximate
    if ipa:
        assert assistance["learner"]["ipa"].startswith("aɪ")
        assert assistance["reply"]["ipa"].startswith("dɪd")
    if approximate:
        assert assistance["learner"]["approximate_pronunciation"].startswith("aj")
        assert assistance["reply"]["approximate_pronunciation"].startswith("did")

    assert [event for event in events if "done" in event][-1] is not None
    assistance_index = next(i for i, event in enumerate(events) if "assistance" in event)
    done_index = next(i for i, event in enumerate(events) if event.get("done"))
    assert assistance_index < done_index
    assert events[-1].get("done") is True

    prompt = chat_mock.await_args.args[0][0]["content"]
    fallback_prompt = chat_mock.await_args.kwargs["fallback_messages"][0]["content"]
    for prompt_text in (prompt, fallback_prompt):
        assert "<<<ASSISTANCE>>>" in prompt_text
        assert "reply.translation" in prompt_text
        assert ('"ipa"' in prompt_text) is ipa
        assert ("approximate_pronunciation" in prompt_text) is approximate
    assert "save_user_memory" not in fallback_prompt

    history = (await client.get("/api/chat/history", headers=headers)).json()["messages"]
    assert history[0]["role"] == "user"
    assert history[0]["assistance"] is None
    assert history[1]["role"] == "assistant"
    assert history[1]["content"] == "Did you enjoy it?"
    assert history[1]["assistance"] == assistance


@pytest.mark.asyncio
async def test_chat_assistance_handles_split_delimiter_and_keeps_main_context(
    client, test_user_with_plan, db_session
):
    _, headers = test_user_with_plan
    first_appendix = {
        "learner": {"kind": "translation", "text": "I went to the cinema yesterday."},
        "reply": {"translation": "Včera som bol v kine."},
    }
    first_parts = [
        "Did you ",
        "enjoy it?\n<<<ASS",
        "ISTANCE>>>\n",
        json.dumps(first_appendix, ensure_ascii=False),
    ]
    second_parts = [
        "\n<<<ASS",
        "ISTANCE>>>\n",
        '{"learner":{"kind":"translation","text":"Hi"},"reply":{"translation":"Ahoj"}}',
    ]
    chat_mock = AsyncMock(
        side_effect=[
            FakeStream(first_parts),
            FakeStream(["Hello!", *second_parts]),
        ]
    )

    with patch("app.routers.chat.llm_adapter.chat", chat_mock):
        first = await _post_chat(
            client,
            headers,
            "Včera som bol v kine.",
            assistance={"ipa": False, "approximate_pronunciation": False},
        )
        first_events = _sse_events(first)
        assert _tokens(first_events) == "Did you enjoy it?"
        assert "<<<ASSISTANCE>>>" not in first.text
        conversation_id = first_events[0]["conversation_id"]

        second = await _post_chat(
            client,
            headers,
            "Hello",
            conversation_id=conversation_id,
            assistance={"ipa": False, "approximate_pronunciation": False},
        )
        second_events = _sse_events(second)
        assert _tokens(second_events) == "Hello!"

    second_call_messages = chat_mock.await_args_list[1].args[0]
    prompt_context = [message["content"] for message in second_call_messages[1:]]
    assert "Včera som bol v kine." in prompt_context
    assert "Did you enjoy it?" in prompt_context
    assert "<<<ASSISTANCE>>>" not in "\n".join(prompt_context)
    assert '"learner"' not in "\n".join(prompt_context)

    conversation_history = (
        await client.get(f"/api/chat/conversations/{conversation_id}/messages", headers=headers)
    ).json()["messages"]
    assert [m["role"] for m in conversation_history] == [
        "user",
        "assistant",
        "user",
        "assistant",
    ]
    assert conversation_history[1]["content"] == "Did you enjoy it?"
    assert (
        conversation_history[1]["assistance"]["learner"]["text"]
        == "I went to the cinema yesterday."
    )
    assert conversation_history[3]["content"] == "Hello!"
    assert conversation_history[3]["assistance"]["reply"]["translation"] == "Ahoj"

    all_history = (await client.get("/api/chat/history", headers=headers)).json()["messages"]
    assert all_history[-1]["assistance"]["reply"]["translation"] == "Ahoj"


@pytest.mark.asyncio
async def test_chat_assistance_reset_discards_partial_separator_and_payload(
    client, test_user_with_plan, db_session
):
    _, headers = test_user_with_plan
    final_appendix = {
        "learner": {"kind": "original"},
        "reply": {"translation": "Konečná odpoveď."},
    }
    stream = FakeStream(
        [
            "Partial reply",
            "\n<<<ASSISTANCE>>>\n",
            '{"learner":{"kind":"correction","text":"Partial',
            LLMStreamReset(),
            "Final reply",
            "\n<<<ASS",
            "ISTANCE>>>\n",
            json.dumps(final_appendix, ensure_ascii=False),
        ]
    )
    chat_mock = AsyncMock(return_value=stream)

    with patch("app.routers.chat.llm_adapter.chat", chat_mock):
        response = await _post_chat(
            client,
            headers,
            "Hello",
            assistance={"ipa": False, "approximate_pronunciation": False},
        )

    events = _sse_events(response)
    assert any(event.get("response_reset") for event in events)
    assert _tokens(events) == "Partial replyFinal reply"
    assert any(event.get("done") for event in events)
    assistance = next(event["assistance"] for event in events if "assistance" in event)
    assert assistance["reply"]["translation"] == "Konečná odpoveď."

    history = (await client.get("/api/chat/history", headers=headers)).json()["messages"]
    assert history[-1]["content"] == "Final reply"
    assert history[-1]["assistance"] == assistance


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "output",
    [
        "Readable reply without any appendix.",
        "Readable reply.\n<<<ASSISTANCE>>>\n{not valid json",
        'Readable reply.\n<<<ASSISTANCE>>>\n{"learner":{"kind":"correction"}}',
        'Readable reply.\n<<<ASSISTANCE>>>\n{"learner":{"kind":"unknown"},"reply":{"translation":"Ahoj"}}',
    ],
)
async def test_chat_assistance_bad_or_missing_appendix_keeps_reply(
    client, test_user_with_plan, output
):
    _, headers = test_user_with_plan
    chat_mock = AsyncMock(return_value=FakeStream([output]))

    with patch("app.routers.chat.llm_adapter.chat", chat_mock):
        response = await _post_chat(
            client,
            headers,
            "Hello",
            assistance={"ipa": False, "approximate_pronunciation": False},
        )
        assert chat_mock.await_count == 1

    events = _sse_events(response)
    expected = output.split("\n<<<ASSISTANCE>>>", 1)[0]
    assert _tokens(events) == expected
    assert not any("assistance" in event for event in events)
    assert events[-1].get("done") is True

    history = (await client.get("/api/chat/history", headers=headers)).json()["messages"]
    assert history[-1]["content"] == expected
    assert history[-1]["assistance"] is None


@pytest.mark.asyncio
async def test_chat_assistance_only_payload_is_not_a_success(
    client, test_user_with_plan, db_session
):
    _, headers = test_user_with_plan
    output = (
        "<<<ASSISTANCE>>>\n"
        '{"learner":{"kind":"translation","text":"Hi"},"reply":{"translation":"Ahoj"}}'
    )
    chat_mock = AsyncMock(return_value=FakeStream([output]))

    with (
        patch("app.routers.chat.llm_adapter.chat", chat_mock),
        patch(
            "app.services.freemium_service.maybe_record_freemium_usage", new_callable=AsyncMock
        ) as record_usage,
    ):
        response = await _post_chat(
            client,
            headers,
            "Ahoj",
            assistance={"ipa": False, "approximate_pronunciation": False},
        )
        assert chat_mock.await_count == 1
        record_usage.assert_not_awaited()

    events = _sse_events(response)
    assert any("error" in event for event in events)
    assert not any("done" in event for event in events)
    assert not any("assistance" in event for event in events)

    rows = (
        (await db_session.execute(select(ChatHistory).where(ChatHistory.role == "assistant")))
        .scalars()
        .all()
    )
    assert rows == []


@pytest.mark.asyncio
async def test_chat_assistance_interrupted_stream_reports_error_without_saving(
    client, test_user_with_plan, db_session
):
    _, headers = test_user_with_plan
    stream = FakeStream(
        [
            "Partial reply\n<<<ASSISTANCE>>>\n",
            '{"learner":{"kind":"translation","text":"Hi"},',
        ],
        error=LLMError("connection dropped"),
    )
    chat_mock = AsyncMock(return_value=stream)

    with patch("app.routers.chat.llm_adapter.chat", chat_mock):
        response = await _post_chat(
            client,
            headers,
            "Ahoj",
            assistance={"ipa": True, "approximate_pronunciation": True},
        )
        assert chat_mock.await_count == 1

    events = _sse_events(response)
    assert any("error" in event for event in events)
    assert not any("done" in event for event in events)
    assert not any("assistance" in event for event in events)

    assistant_rows = (
        (await db_session.execute(select(ChatHistory).where(ChatHistory.role == "assistant")))
        .scalars()
        .all()
    )
    assert assistant_rows == []


@pytest.mark.asyncio
async def test_chat_assistance_keeps_memory_update_event_and_natural_fallback_mode(
    client, test_user_with_plan, db_session
):
    _, headers = test_user_with_plan
    appendix = {
        "learner": {"kind": "original"},
        "reply": {"translation": "Odpoveď."},
    }
    output = "Reply.\n<<<ASSISTANCE>>>\n" + json.dumps(appendix)
    stream = FakeStream([output], tool_results=[SimpleNamespace(content={"saved": True})])
    chat_mock = AsyncMock(return_value=stream)

    with patch("app.routers.chat.llm_adapter.chat", chat_mock):
        response = await _post_chat(
            client,
            headers,
            "Hello",
            assistance={"ipa": False, "approximate_pronunciation": False},
        )

    events = _sse_events(response)
    assert any(event.get("memory_updated") for event in events)
    assert any(event.get("done") for event in events)
    assert _tokens(events) == "Reply."
    assert any(
        event.get("assistance", {}).get("reply", {}).get("translation") == "Odpoveď."
        for event in events
    )

    rows = (
        (
            await db_session.execute(
                select(ChatHistory).where(ChatHistory.role == "assistant").order_by(ChatHistory.id)
            )
        )
        .scalars()
        .all()
    )
    assert len(rows) == 1
    assert rows[0].content == "Reply."
    assert rows[0].assistance == appendix

    natural_call = AsyncMock(return_value=FakeStream(["Plain reply"]))
    with patch("app.routers.chat.llm_adapter.chat", natural_call):
        natural_response = await _post_chat(
            client,
            headers,
            "Again",
            assistance=None,
        )
    natural_events = _sse_events(natural_response)
    assert _tokens(natural_events) == "Plain reply"
    assert not any("assistance" in event for event in natural_events)
    natural_prompt = natural_call.await_args.args[0][0]["content"]
    assert "<<<ASSISTANCE>>>" not in natural_prompt
