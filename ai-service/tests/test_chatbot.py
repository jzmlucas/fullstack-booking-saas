import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

from fastapi import HTTPException
from app.main import ChatRequest, Decision, action_request, chat, embed_texts, retrieve, settings


class ChatbotBoundaryTests(unittest.IsolatedAsyncioTestCase):
    async def test_embedding_request_uses_schema_dimensions_and_rejects_wrong_response(self):
        response = MagicMock()
        response.is_success = True
        response.json.return_value = {"embeddings": [{"values": [0.1] * 768}]}
        client = MagicMock()
        client.post = AsyncMock(return_value=response)
        client_context = MagicMock()
        client_context.__aenter__ = AsyncMock(return_value=client)
        client_context.__aexit__ = AsyncMock(return_value=None)
        with patch.object(settings, "gemini_api_key", "test"), \
                patch("app.main.httpx.AsyncClient", return_value=client_context):
            vectors = await embed_texts(["oi"])
        self.assertEqual(len(vectors[0]), 768)
        payload = client.post.await_args.kwargs["json"]
        self.assertEqual(payload["requests"][0]["outputDimensionality"], 768)

        response.json.return_value = {"embeddings": [{"values": [0.1] * 3072}]}
        with patch.object(settings, "gemini_api_key", "test"), \
                patch("app.main.httpx.AsyncClient", return_value=client_context):
            with self.assertRaises(HTTPException) as error:
                await embed_texts(["oi"])
        self.assertEqual(error.exception.status_code, 502)
        self.assertEqual(error.exception.detail, "embedding provider returned an unexpected vector size")

    def test_embedding_dimension_cannot_drift_from_vector_schema(self):
        from pydantic import ValidationError
        from app.main import Settings

        with self.assertRaises(ValidationError):
            Settings(DATABASE_URL="postgresql://unused", CHATBOT_INTERNAL_TOKEN="x" * 32,
                     CHATBOT_EMBEDDING_DIMENSIONS=3072)

    def test_model_cannot_choose_tenant_operation_or_contact(self):
        tenant_id = uuid4()
        forged = Decision(action="slots", fields={
            "tenantId": str(uuid4()), "action": "cancel", "contact": "5511888888888",
            "serviceId": str(uuid4()), "date": "2026-12-01", "irrelevant": "ignored",
        })
        request = action_request(tenant_id, "5511999999999", forged)
        self.assertEqual(request["tenantId"], str(tenant_id))
        self.assertEqual(request["action"], "slots")
        self.assertNotIn("contact", request)
        self.assertNotIn("irrelevant", request)

        appointment = Decision(action="cancel", fields={"tenantId": str(uuid4()),
            "contact": "5511888888888", "appointmentId": str(uuid4())})
        request = action_request(tenant_id, "5511999999999", appointment)
        self.assertEqual(request["contact"], "5511999999999")
        self.assertEqual(request["tenantId"], str(tenant_id))

    async def test_retrieval_filters_in_postgres_by_tenant_and_model(self):
        tenant_id = uuid4()
        fake_pool = AsyncMock()
        fake_pool.fetch.return_value = [{"title": "Serviços", "content": "Serviço disponível"}]
        with patch("app.main.pool", fake_pool), patch.object(settings, "gemini_api_key", "test"), \
                patch("app.main.embed_texts", new=AsyncMock(return_value=[[0.1] * 768])):
            docs = await retrieve(tenant_id, "Quanto custa o serviço?")
        self.assertEqual(docs, ["Serviços: Serviço disponível"])
        query, queried_tenant, model, vector = fake_pool.fetch.await_args.args
        self.assertIn("WHERE tenant_id=$1 AND embedding_model=$2", query)
        self.assertIn("MATERIALIZED", query)
        self.assertEqual(queried_tenant, tenant_id)
        self.assertEqual(model, settings.embedding_model)
        self.assertEqual(len(vector.strip("[]").split(",")), 768)

    async def test_chat_uses_retrieved_chunks_in_its_prompt(self):
        tenant_id = uuid4()
        fake_pool = AsyncMock()
        fake_pool.fetchrow.side_effect = [{
            "assistant_name": "Atendente", "conversation_style": "acolhedor",
            "audience_notes": "", "average_ticket": None,
            "establishment_name": "Salão Exemplo", "enabled": True,
            "welcome_message": "Olá", "handoff_message": "Vou encaminhar",
        }, None]
        fake_pool.fetch.return_value = []
        fake_model = MagicMock()
        fake_model.with_structured_output.return_value.ainvoke = AsyncMock(return_value=Decision(action="info"))
        fake_model.ainvoke = AsyncMock(return_value=SimpleNamespace(content="O atendimento inclui hidratação."))
        retrieved = AsyncMock(return_value=["Hidratação com produtos do estabelecimento"])
        body = ChatRequest(tenant_id=tenant_id, contact="5511999999999",
                           message="Como funciona a hidratação?", event_id="test-event")
        with patch("app.main.pool", fake_pool), patch.object(settings, "gemini_api_key", "test"), \
                patch.object(settings, "internal_token", "x" * 32), \
                patch("app.main.enforce_contact_rate_limit", new=AsyncMock()), \
                patch("app.main.fetch_establishment_facts", new=AsyncMock(return_value={})), \
                patch("app.main.retrieve", new=retrieved), \
                patch("app.main.store_exchange", new=AsyncMock()), \
                patch("app.main.ChatGoogleGenerativeAI", return_value=fake_model):
            response = await chat(body, "x" * 32)
        self.assertEqual(response["sources"], 1)
        retrieved.assert_awaited_once_with(tenant_id, body.message)
        prompt = fake_model.with_structured_output.return_value.ainvoke.await_args.args[0][0].content
        self.assertIn("Hidratação com produtos do estabelecimento", prompt)


if __name__ == "__main__":
    unittest.main()
