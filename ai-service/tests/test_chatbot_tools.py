import unittest
from datetime import datetime, timezone
from unittest.mock import AsyncMock
from uuid import uuid4

from app.chatbot_tools import (AppointmentTools, ConsultationTools, local_time,
                               resolve_requested_date, select_appointment, select_offered_slot)


class ChatbotToolsTests(unittest.IsolatedAsyncioTestCase):
    def test_customer_selects_only_a_recent_offered_slot(self):
        service = str(uuid4())
        first = {"professionalId": str(uuid4()), "startAt": "2026-12-01T14:00:00Z"}
        second = {"professionalId": str(uuid4()), "startAt": "2026-12-01T15:00:00Z"}
        offered = {"serviceId": service, "created_at": datetime.now(timezone.utc).isoformat(),
                   "slots": [first, second]}
        self.assertEqual(select_offered_slot(offered, "a segunda opção", "America/Sao_Paulo"), second)
        self.assertEqual(select_offered_slot(offered, "a primeira opção", "America/Sao_Paulo",
                                             second["startAt"]), first)
        self.assertEqual(select_offered_slot(offered, "às 11:00", "America/Sao_Paulo"), first)
        self.assertIsNone(select_offered_slot(offered, "às 16:00", "America/Sao_Paulo"))
        self.assertIsNone(select_offered_slot(offered, "01/12", "America/Sao_Paulo"))
        self.assertEqual(local_time(first["startAt"], "America/Sao_Paulo"), "01/12/2026 às 11:00")
        offered["created_at"] = "2026-01-01T00:00:00+00:00"
        self.assertIsNone(select_offered_slot(offered, "primeiro", "America/Sao_Paulo"))

    def test_appointment_choice_must_belong_to_tool_result(self):
        rows = [{"id": str(uuid4())}, {"id": str(uuid4())}]
        self.assertEqual(select_appointment(rows, "o segundo"), rows[1])
        self.assertEqual(select_appointment(rows, "o segundo", rows[0]["id"]), rows[1])
        self.assertIsNone(select_appointment(rows, "cancele", str(uuid4())))
        self.assertIsNone(select_appointment(rows, "cancele"))
        long_list = [{"id": str(uuid4())} for _ in range(20)]
        self.assertEqual(select_appointment(long_list, "10"), long_list[9])
        self.assertEqual(select_appointment(long_list, "opção 20"), long_list[19])

    def test_relative_dates_use_establishment_timezone(self):
        instant = datetime(2026, 12, 1, 2, 30, tzinfo=timezone.utc)
        self.assertEqual(resolve_requested_date("horários para amanhã", "America/Sao_Paulo", instant), "2026-12-01")
        self.assertEqual(resolve_requested_date("depois de amanhã", "America/Sao_Paulo", instant), "2026-12-02")
        self.assertEqual(resolve_requested_date("hoje", "America/Sao_Paulo", instant), "2026-11-30")

    async def test_tools_bind_tenant_and_contact_to_backend(self):
        tenant = uuid4()
        call = AsyncMock(return_value={"status": 200, "data": {"slots": []}})
        await ConsultationTools(tenant, call).slots(str(uuid4()), "2026-12-01")
        self.assertEqual(call.await_args.args[0]["tenantId"], str(tenant))
        self.assertEqual(call.await_args.args[0]["action"], "slots")
        self.assertEqual(call.await_args.args[0]["date"], "2026-12-01")
        await AppointmentTools(tenant, "5511999999999", call).appointments()
        self.assertEqual(call.await_args.args[0]["contact"], "5511999999999")
        with self.assertRaises(ValueError):
            await AppointmentTools(tenant, "5511999999999", call).write("catalog", {})
