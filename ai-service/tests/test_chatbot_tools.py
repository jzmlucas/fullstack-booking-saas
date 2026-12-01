import unittest
from datetime import datetime, timezone
from unittest.mock import AsyncMock
from uuid import uuid4

from app.chatbot_tools import (AppointmentTools, ConsultationTools, build_agent_tools, local_time,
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
        # 2026-11-30 is Monday; sexta = 2026-12-04; próxima segunda = 2026-12-07
        self.assertEqual(resolve_requested_date("na sexta", "America/Sao_Paulo", instant), "2026-12-04")
        self.assertEqual(resolve_requested_date("próxima segunda", "America/Sao_Paulo", instant), "2026-12-07")
        self.assertEqual(resolve_requested_date("dia 15", "America/Sao_Paulo", instant), "2026-12-15")

    async def test_tools_bind_tenant_and_contact_to_backend(self):
        tenant = uuid4()
        call = AsyncMock(return_value={"status": 200, "data": {"slots": []}})
        await ConsultationTools(tenant, call).slots(str(uuid4()), "2026-12-01")
        self.assertEqual(call.await_args.args[0]["tenantId"], str(tenant))
        self.assertEqual(call.await_args.args[0]["action"], "slots")
        self.assertEqual(call.await_args.args[0]["date"], "2026-12-01")
        await ConsultationTools(tenant, call).next_available(str(uuid4()), "2026-12-01")
        self.assertEqual(call.await_args.args[0]["action"], "next_available")
        await AppointmentTools(tenant, "5511999999999", call).appointments()
        self.assertEqual(call.await_args.args[0]["contact"], "5511999999999")
        with self.assertRaises(ValueError):
            await AppointmentTools(tenant, "5511999999999", call).write("catalog", {})

    async def test_agent_tools_enforce_policies_and_offered_slots(self):
        tenant = uuid4()
        service_id, prof_id, appt_id = str(uuid4()), str(uuid4()), str(uuid4())
        state = {
            "offered_slots": {
                "serviceId": service_id,
                "created_at": datetime.now(timezone.utc).isoformat(),
                "slots": [{"professionalId": prof_id, "professionalName": "Ana", "startAt": "2026-12-01T14:00:00Z"}],
            }
        }
        call = AsyncMock(return_value={
            "status": 200,
            "data": {
                "appointments": [{"id": appt_id, "service_id": service_id, "professional_id": prof_id,
                                  "service_name": "Corte", "professional_name": "Ana", "start_at": "2026-12-02T14:00:00Z"}],
                "policies": {"allowCancellation": False, "allowReschedule": True},
                "customerName": "Maria",
            },
        })
        persist_pending = AsyncMock()
        tools = {t.name: t for t in build_agent_tools(
            tenant_id=tenant,
            contact="5511999999999",
            timezone_name="America/Sao_Paulo",
            backend_call=call,
            retrieve_fn=AsyncMock(return_value=["FAQ: Aceitamos Pix"]),
            state=state,
            persist_offered_slots=AsyncMock(),
            persist_pending_action=persist_pending,
            persist_handoff=AsyncMock(),
        )}
        cancel_msg = await tools["prepare_cancellation"].ainvoke({})
        self.assertIn("desativado", cancel_msg)
        persist_pending.assert_not_awaited()

        resched_msg = await tools["prepare_reschedule"].ainvoke({"option_number": 1})
        self.assertIn("Remarcação preparada", resched_msg)
        persist_pending.assert_awaited_once()
        self.assertEqual(state["pending_action"]["request"]["appointmentId"], appt_id)
        self.assertEqual(state["pending_action"]["request"]["contact"], "5511999999999")
