"""Tenant-bound tools for factual consultation, RAG search, and appointment operations."""
from __future__ import annotations

import calendar
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Awaitable, Callable
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from langchain_core.tools import StructuredTool
from pydantic import BaseModel, Field

BackendCall = Callable[[dict[str, Any]], Awaitable[dict[str, Any]]]
RetrieveFn = Callable[[UUID, str], Awaitable[list[str]]]

WEEKDAYS_PT: dict[str, int] = {
    "segunda": 0,
    "terça": 1,
    "terca": 1,
    "quarta": 2,
    "quinta": 3,
    "sexta": 4,
    "sábado": 5,
    "sabado": 5,
    "domingo": 6,
}


def choice_index(message: str, count: int) -> int | None:
    words = {"primeiro": 0, "primeira": 0, "segundo": 1, "segunda": 1,
             "terceiro": 2, "terceira": 2, "quarto": 3, "quarta": 3,
             "quinto": 4, "quinta": 4}
    normalized = message.casefold()
    for word, index in words.items():
        if re.search(rf"\b{word}\b", normalized) and index < count:
            return index
    match = re.search(r"\b(?:opção|opcao|horário|horario|agendamento|número|numero|o|a)\s*(20|1[0-9]|[1-9])\b", normalized)
    if not match:
        match = re.fullmatch(r"\s*(20|1[0-9]|[1-9])[.!]?\s*", normalized)
    if match and int(match[1]) <= count:
        return int(match[1]) - 1
    return None


def local_time(value: str, timezone_name: str) -> str:
    try:
        zone = ZoneInfo(timezone_name)
    except ZoneInfoNotFoundError:
        zone = ZoneInfo("America/Sao_Paulo")
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(zone).strftime("%d/%m/%Y às %H:%M")


def select_offered_slot(offered: dict[str, Any] | None, message: str, timezone_name: str,
                        proposed_start: str | None = None, proposed_professional: str | None = None) -> dict[str, Any] | None:
    if not offered or not offered.get("serviceId") or not offered.get("created_at"):
        return None
    try:
        age = datetime.now(ZoneInfo("UTC")) - datetime.fromisoformat(offered["created_at"])
        if not 0 <= age.total_seconds() <= 300:
            return None
    except (TypeError, ValueError):
        return None
    slots = offered.get("slots") or []
    if not isinstance(slots, list):
        return None
    index = choice_index(message, len(slots))
    if index is not None:
        return slots[index]
    time_match = re.search(r"\b([01]?\d|2[0-3])(?:[:h]([0-5]\d))\b", message.casefold())
    if time_match:
        hour, minute = int(time_match[1]), int(time_match[2])
        try:
            zone = ZoneInfo(timezone_name)
        except ZoneInfoNotFoundError:
            zone = ZoneInfo("America/Sao_Paulo")
        matches = [slot for slot in slots if datetime.fromisoformat(slot["startAt"].replace("Z", "+00:00"))
                   .astimezone(zone).time().strftime("%H:%M") == f"{hour:02d}:{minute:02d}"]
        if len(matches) == 1:
            return matches[0]
        if len(matches) > 1:
            return None
    if proposed_start:
        try:
            instant = datetime.fromisoformat(proposed_start.replace("Z", "+00:00"))
            if instant.tzinfo is not None:
                matches = [slot for slot in slots if (not proposed_professional or slot.get("professionalId") == proposed_professional)
                           and datetime.fromisoformat(slot["startAt"].replace("Z", "+00:00")) == instant]
                if len(matches) == 1:
                    return matches[0]
        except (KeyError, TypeError, ValueError):
            pass
    selected = offered.get("selectedSlot")
    if selected in slots:
        return selected
    return slots[0] if len(slots) == 1 and re.search(r"\b(?:esse|essa|único|unico)\b", message.casefold()) else None


def select_appointment(rows: list[dict[str, Any]], message: str,
                       proposed_id: str | None = None) -> dict[str, Any] | None:
    index = choice_index(message, len(rows))
    if index is not None:
        return rows[index]
    if proposed_id:
        return next((row for row in rows if str(row.get("id")) == proposed_id), None)
    return rows[0] if len(rows) == 1 else None


def resolve_requested_date(message: str, timezone_name: str, now: datetime | None = None) -> str | None:
    try:
        zone = ZoneInfo(timezone_name)
    except ZoneInfoNotFoundError:
        zone = ZoneInfo("America/Sao_Paulo")
    today = (now or datetime.now(zone)).astimezone(zone).date()
    text = message.casefold()
    if re.search(r"\bdepois de amanh[ãa]\b", text):
        return (today + timedelta(days=2)).isoformat()
    if re.search(r"\bamanh[ãa]\b", text):
        return (today + timedelta(days=1)).isoformat()
    if re.search(r"\bhoje\b", text):
        return today.isoformat()
    match = re.search(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{4}))?\b", text)
    if match:
        day, month = int(match[1]), int(match[2])
        year = int(match[3]) if match[3] else today.year
        try:
            selected = date(year, month, day)
            if not match[3] and selected < today:
                selected = date(year + 1, month, day)
            return selected.isoformat()
        except ValueError:
            return None
    match = re.search(r"\b\d{4}-\d{2}-\d{2}\b", text)
    if match:
        try:
            return date.fromisoformat(match[0]).isoformat()
        except ValueError:
            return None
    for name, target_wd in WEEKDAYS_PT.items():
        if re.search(rf"\b{name}(?:-feira)?\b", text):
            days_ahead = (target_wd - today.weekday()) % 7
            if days_ahead == 0 and re.search(r"\bpr[óo]xim[oa]\b", text):
                days_ahead = 7
            return (today + timedelta(days=days_ahead)).isoformat()
    day_match = re.search(r"\bdia\s+(\d{1,2})\b", text)
    if day_match:
        day = int(day_match[1])
        if 1 <= day <= 31:
            year, month = today.year, today.month
            for _ in range(2):
                max_day = calendar.monthrange(year, month)[1]
                if day <= max_day:
                    candidate = date(year, month, day)
                    if candidate >= today:
                        return candidate.isoformat()
                month += 1
                if month > 12:
                    month = 1
                    year += 1
    return None


class ConsultationTools:
    def __init__(self, tenant_id: UUID, call: BackendCall):
        self.tenant_id, self.call = tenant_id, call

    async def catalog(self) -> dict[str, Any]:
        return await self.call({"action": "catalog", "tenantId": str(self.tenant_id)})

    async def slots(self, service_id: str, requested_date: str, professional_id: str | None = None) -> dict[str, Any]:
        payload = {"action": "slots", "tenantId": str(self.tenant_id), "serviceId": service_id, "date": requested_date}
        if professional_id:
            payload["professionalId"] = professional_id
        return await self.call(payload)

    async def next_available(self, service_id: str, from_date: str | None = None, professional_id: str | None = None) -> dict[str, Any]:
        payload: dict[str, Any] = {"action": "next_available", "tenantId": str(self.tenant_id), "serviceId": service_id}
        if from_date:
            payload["fromDate"] = from_date
        if professional_id:
            payload["professionalId"] = professional_id
        return await self.call(payload)


class AppointmentTools:
    def __init__(self, tenant_id: UUID, contact: str, call: BackendCall):
        self.tenant_id, self.contact, self.call = tenant_id, contact, call

    async def appointments(self) -> dict[str, Any]:
        return await self.call({"action": "appointments", "tenantId": str(self.tenant_id), "contact": self.contact})

    async def write(self, action: str, fields: dict[str, Any]) -> dict[str, Any]:
        if action not in {"book", "reschedule", "cancel"}:
            raise ValueError("unsupported appointment operation")
        allowed = {"book": ("customerName", "serviceId", "professionalId", "startAt"),
                   "reschedule": ("appointmentId", "startAt"), "cancel": ("appointmentId",)}[action]
        payload = {key: fields[key] for key in allowed if key in fields}
        payload.update({"action": action, "tenantId": str(self.tenant_id), "contact": self.contact})
        return await self.call(payload)


class SearchKnowledgeInput(BaseModel):
    query: str = Field(description="Pergunta ou termos sobre o estabelecimento, formas de pagamento, endereço, preparo ou políticas.")


class CheckSlotsInput(BaseModel):
    service_id_or_name: str = Field(description="ID ou nome exato do serviço desejado.")
    date_text: str = Field(description="Data no formato YYYY-MM-DD ou expressão como 'hoje', 'amanhã', 'sexta', '15/12'.")
    professional_id_or_name: str | None = Field(default=None, description="ID ou nome do profissional, se o cliente tiver preferência.")


class NextAvailableInput(BaseModel):
    service_id_or_name: str = Field(description="ID ou nome exato do serviço desejado.")
    from_date: str | None = Field(default=None, description="Data inicial opcional (YYYY-MM-DD ou expressão em português).")
    professional_id_or_name: str | None = Field(default=None, description="ID ou nome do profissional, se houver preferência.")


class PrepareBookingInput(BaseModel):
    customer_name: str | None = Field(default=None, description="Nome completo ou primeiro nome do cliente para o agendamento.")
    option_number: int | None = Field(default=None, description="Número da opção escolhida na lista de horários (1 a 8).")
    time_text: str | None = Field(default=None, description="Horário escolhido pelo cliente, ex.: '14:00'.")


class PrepareCancelInput(BaseModel):
    appointment_number: int | None = Field(default=None, description="Número do agendamento na lista retornada por get_customer_appointments.")


class PrepareRescheduleInput(BaseModel):
    appointment_number: int | None = Field(default=None, description="Número do agendamento a remarcar na lista retornada por get_customer_appointments.")
    option_number: int | None = Field(default=None, description="Número da nova opção de horário escolhida (1 a 8).")
    time_text: str | None = Field(default=None, description="Novo horário escolhido, ex.: '15:30'.")


class HandoffInput(BaseModel):
    reason: str = Field(description="Motivo resumido do encaminhamento para atendimento humano.")


def _resolve_service_id(catalog_data: dict[str, Any], value: str) -> str | None:
    services = catalog_data.get("services") or []
    needle = value.strip().casefold()
    for svc in services:
        if str(svc.get("id")) == value.strip() or str(svc.get("name", "")).casefold() == needle:
            return str(svc["id"])
    partial = [svc for svc in services if needle and needle in str(svc.get("name", "")).casefold()]
    return str(partial[0]["id"]) if len(partial) == 1 else None


def _resolve_professional_id(catalog_data: dict[str, Any], value: str | None) -> str | None:
    if not value:
        return None
    professionals = catalog_data.get("professionals") or []
    needle = value.strip().casefold()
    for prof in professionals:
        if str(prof.get("id")) == value.strip() or str(prof.get("name", "")).casefold() == needle:
            return str(prof["id"])
    partial = [prof for prof in professionals if needle and needle in str(prof.get("name", "")).casefold()]
    return str(partial[0]["id"]) if len(partial) == 1 else None


def build_agent_tools(
    *,
    tenant_id: UUID,
    contact: str,
    timezone_name: str,
    backend_call: BackendCall,
    retrieve_fn: RetrieveFn,
    state: dict[str, Any],
    persist_offered_slots: Callable[[dict[str, Any]], Awaitable[None]],
    persist_pending_action: Callable[[dict[str, Any]], Awaitable[None]],
    persist_handoff: Callable[[], Awaitable[None]],
) -> list[StructuredTool]:
    """Build tenant-bound and contact-bound tools for the LangChain secretary agent."""
    consultation = ConsultationTools(tenant_id, backend_call)
    appt_tools = AppointmentTools(tenant_id, contact, backend_call)

    async def _ensure_catalog() -> dict[str, Any]:
        if "catalog" not in state:
            res = await consultation.catalog()
            if res.get("status") == 200:
                state["catalog"] = res["data"]
            else:
                return {}
        return state["catalog"]

    async def _ensure_appointments() -> dict[str, Any]:
        if "appointments_data" not in state:
            res = await appt_tools.appointments()
            if res.get("status") == 200:
                state["appointments_data"] = res["data"]
                if res["data"].get("customerName"):
                    state["customer_name"] = res["data"]["customerName"]
            else:
                return {}
        return state["appointments_data"]

    async def get_establishment_catalog() -> str:
        """Consulta catálogo ao vivo: serviços, preços, durações, profissionais, expediente, endereço e políticas."""
        data = await _ensure_catalog()
        if not data:
            return "Não foi possível consultar o catálogo do estabelecimento no momento."
        est = data.get("establishment") or {}
        policies = data.get("policies") or {}
        services = data.get("services") or []
        professionals = data.get("professionals") or []
        prof_services = data.get("professionalServices") or []
        hours = data.get("businessHours") or []

        lines: list[str] = []
        if est.get("name"):
            lines.append(f"Estabelecimento: {est['name']}")
        if est.get("description"):
            lines.append(f"Sobre: {est['description']}")
        addr = ", ".join(str(est[k]) for k in (
            "address_street", "address_number", "address_complement",
            "address_neighborhood", "address_city", "address_state"
        ) if est.get(k))
        if addr:
            lines.append(f"Endereço: {addr}")
        if est.get("contact_phone"):
            lines.append(f"Telefone: {est['contact_phone']}")
        lines.append(
            f"Políticas: agendamento online={'sim' if policies.get('online_booking_enabled', True) else 'não'}, "
            f"cancelamento pelo cliente={'permitido' if policies.get('allow_customer_cancellation', True) else 'não permitido'}, "
            f"remarcação pelo cliente={'permitida' if policies.get('allow_customer_reschedule', True) else 'não permitida'}."
        )
        if services:
            lines.append("Serviços ativos:")
            for svc in services[:30]:
                price = f"R$ {int(svc['price_cents']) / 100:.2f}".replace(".", ",")
                per_prof = [ps for ps in prof_services if str(ps.get("service_id")) == str(svc["id"])]
                profs_txt = ", ".join(ps["professional_name"] for ps in per_prof) if per_prof else "qualquer profissional habilitado"
                desc = f" — {svc['description']}" if svc.get("description") else ""
                lines.append(f"- {svc['name']}{desc} | {price} | {svc['duration_minutes']} min | Profissionais: {profs_txt} (service_ref={svc['id']})")
        else:
            lines.append("Nenhum serviço ativo cadastrado.")
        if professionals:
            lines.append("Profissionais: " + "; ".join(
                f"{p['name']}" + (f" ({p['bio']})" if p.get("bio") else "")
                for p in professionals[:20]
            ))
        day_names = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"]
        if hours:
            lines.append("Expediente:")
            for h in hours[:7]:
                d_name = day_names[h["day_of_week"]] if 0 <= int(h["day_of_week"]) <= 6 else f"Dia {h['day_of_week']}"
                if h.get("is_open"):
                    br = f" (intervalo {h['break_start_time']}-{h['break_end_time']})" if h.get("break_start_time") and h.get("break_end_time") else ""
                    lines.append(f"- {d_name}: {h['open_time']} às {h['close_time']}{br}")
                else:
                    lines.append(f"- {d_name}: fechado")
        return "\n".join(lines)

    async def search_knowledge_base(query: str) -> str:
        """Busca semântica na base de conhecimento (RAG) do estabelecimento para responder dúvidas, FAQ, regras e informações gerais."""
        docs = await retrieve_fn(tenant_id, query)
        state["rag_sources_count"] = len(docs)
        if not docs:
            return "Nenhum trecho específico encontrado na base de conhecimento para essa pergunta."
        return "Trechos encontrados na base de conhecimento:\n" + "\n".join(f"[{i}] {doc}" for i, doc in enumerate(docs, 1))

    async def check_available_slots(service_id_or_name: str, date_text: str, professional_id_or_name: str | None = None) -> str:
        """Consulta horários disponíveis para um serviço em uma data específica e registra as opções para o cliente escolher."""
        catalog_data = await _ensure_catalog()
        service_id = _resolve_service_id(catalog_data, service_id_or_name)
        if not service_id:
            names = ", ".join(s["name"] for s in (catalog_data.get("services") or [])[:10])
            return f"Serviço não identificado. Serviços disponíveis: {names or 'nenhum cadastrado'}."
        resolved_date = resolve_requested_date(date_text, timezone_name)
        if not resolved_date:
            return "Não entendi a data informada. Peça ao cliente uma data clara (ex.: hoje, amanhã, sexta ou DD/MM)."
        professional_id = _resolve_professional_id(catalog_data, professional_id_or_name)
        res = await consultation.slots(service_id, resolved_date, professional_id)
        if res.get("status", 500) >= 400:
            return "Não foi possível consultar os horários agora."
        slots = (res.get("data") or {}).get("slots", [])[:8]
        if not slots:
            return f"Não há horários disponíveis para {resolved_date}. Você pode usar find_next_available_slots para achar a próxima data livre."
        offered = {
            "serviceId": service_id,
            "requestedDate": resolved_date,
            "slots": slots,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        if state.get("reschedule_appointment_id"):
            offered["appointmentId"] = state["reschedule_appointment_id"]
        state["offered_slots"] = offered
        await persist_offered_slots(offered)
        formatted = "\n".join(
            f"{idx}. {slot['professionalName']}: {local_time(slot['startAt'], timezone_name)}"
            for idx, slot in enumerate(slots, 1)
        )
        return f"Horários disponíveis em {resolved_date} (registrados por 5 minutos):\n{formatted}"

    async def find_next_available_slots(service_id_or_name: str, from_date: str | None = None, professional_id_or_name: str | None = None) -> str:
        """Encontra a próxima data com horários livres para um serviço quando o cliente pergunta 'quando tem vaga' ou a data pedida está lotada."""
        catalog_data = await _ensure_catalog()
        service_id = _resolve_service_id(catalog_data, service_id_or_name)
        if not service_id:
            names = ", ".join(s["name"] for s in (catalog_data.get("services") or [])[:10])
            return f"Serviço não identificado. Serviços disponíveis: {names or 'nenhum cadastrado'}."
        resolved_from = resolve_requested_date(from_date, timezone_name) if from_date else None
        professional_id = _resolve_professional_id(catalog_data, professional_id_or_name)
        res = await consultation.next_available(service_id, resolved_from, professional_id)
        if res.get("status", 500) >= 400:
            return "Não foi possível buscar a próxima disponibilidade agora."
        data = res.get("data") or {}
        slots = data.get("slots", [])[:8]
        found_date = data.get("date")
        if not found_date or not slots:
            return "Não há horários disponíveis nos próximos dias."
        offered = {
            "serviceId": service_id,
            "requestedDate": found_date,
            "slots": slots,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        if state.get("reschedule_appointment_id"):
            offered["appointmentId"] = state["reschedule_appointment_id"]
        state["offered_slots"] = offered
        await persist_offered_slots(offered)
        formatted = "\n".join(
            f"{idx}. {slot['professionalName']}: {local_time(slot['startAt'], timezone_name)}"
            for idx, slot in enumerate(slots, 1)
        )
        return f"Próxima data disponível: {found_date} (opções registradas por 5 minutos):\n{formatted}"

    async def get_customer_appointments() -> str:
        """Consulta os agendamentos futuros confirmados associados ao telefone deste cliente e as políticas de cancelamento/remarcação."""
        data = await _ensure_appointments()
        if not data:
            return "Não foi possível consultar seus agendamentos no momento."
        rows = data.get("appointments") or []
        policies = data.get("policies") or {}
        customer_name = data.get("customerName")
        header = f"Cliente identificado: {customer_name}. " if customer_name else ""
        policy_txt = (
            f"Políticas: cancelamento={'permitido' if policies.get('allowCancellation') else 'não permitido pelo autoatendimento'}, "
            f"remarcação={'permitida' if policies.get('allowReschedule') else 'não permitida pelo autoatendimento'}."
        )
        if not rows:
            return f"{header}Não há agendamentos futuros confirmados para este número. {policy_txt}"
        lines = [
            f"{idx}. {row['service_name']} com {row['professional_name']} em {local_time(row['start_at'], timezone_name)}"
            for idx, row in enumerate(rows[:20], 1)
        ]
        return f"{header}{policy_txt}\nAgendamentos futuros:\n" + "\n".join(lines)

    async def prepare_booking(
        customer_name: str | None = None,
        option_number: int | None = None,
        time_text: str | None = None,
    ) -> str:
        """Prepara um novo agendamento usando um dos horários recentemente oferecidos e solicita confirmação explícita (sim/não) do cliente."""
        offered = state.get("offered_slots")
        if not offered or not offered.get("slots"):
            return "Nenhum horário foi oferecido recentemente. Consulte os horários disponíveis primeiro com check_available_slots."
        hint = f"opção {option_number}" if option_number else (time_text or "")
        slot = select_offered_slot(offered, hint, timezone_name)
        if not slot and len(offered["slots"]) == 1 and not hint:
            slot = offered["slots"][0]
        if not slot:
            return "Não foi possível identificar qual opção de horário o cliente escolheu. Pergunte o número da opção ou o horário desejado."
        final_name = (customer_name or state.get("customer_name") or "").strip()
        if len(final_name) < 2:
            offered["selectedSlot"] = slot
            state["offered_slots"] = offered
            await persist_offered_slots(offered)
            return "Falta o nome do cliente para concluir o agendamento. Pergunte o nome antes de preparar a confirmação."
        pending = {
            "request": {
                "action": "book",
                "tenantId": str(tenant_id),
                "contact": contact,
                "customerName": final_name[:120],
                "serviceId": offered["serviceId"],
                "professionalId": slot["professionalId"],
                "startAt": slot["startAt"],
            },
            "timezone": timezone_name,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        state["pending_action"] = pending
        await persist_pending_action(pending)
        catalog_data = await _ensure_catalog()
        svc = next((s for s in (catalog_data.get("services") or []) if str(s["id"]) == str(offered["serviceId"])), None)
        svc_name = svc["name"] if svc else "serviço"
        return (
            f"Agendamento preparado para confirmação (NÃO confirmado ainda): {svc_name} com {slot.get('professionalName', 'profissional')} "
            f"em {local_time(slot['startAt'], timezone_name)} para {final_name}. "
            f"Peça ao cliente para responder 'sim' para confirmar ou 'não' para cancelar."
        )

    async def prepare_cancellation(appointment_number: int | None = None) -> str:
        """Prepara o cancelamento de um agendamento futuro do cliente e solicita confirmação explícita (sim/não)."""
        data = await _ensure_appointments()
        if not data:
            return "Não foi possível consultar os agendamentos para cancelamento."
        if not (data.get("policies") or {}).get("allowCancellation", False):
            return "O cancelamento automático pelo cliente está desativado nas configurações deste estabelecimento. Ofereça encaminhar para a equipe humana."
        rows = data.get("appointments") or []
        if not rows:
            return "Não há agendamentos futuros confirmados para cancelar."
        hint = f"opção {appointment_number}" if appointment_number else ""
        appointment = select_appointment(rows, hint)
        if not appointment:
            return "O cliente possui mais de um agendamento. Peça para ele informar o número do agendamento que deseja cancelar."
        pending = {
            "request": {
                "action": "cancel",
                "tenantId": str(tenant_id),
                "contact": contact,
                "appointmentId": str(appointment["id"]),
            },
            "timezone": timezone_name,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        state["pending_action"] = pending
        await persist_pending_action(pending)
        return (
            f"Cancelamento preparado para confirmação (NÃO cancelado ainda): {appointment['service_name']} com "
            f"{appointment['professional_name']} em {local_time(appointment['start_at'], timezone_name)}. "
            f"Peça ao cliente para responder 'sim' para confirmar o cancelamento ou 'não' para desistir."
        )

    async def prepare_reschedule(
        appointment_number: int | None = None,
        option_number: int | None = None,
        time_text: str | None = None,
    ) -> str:
        """Prepara a remarcação de um agendamento futuro do cliente para um novo horário já oferecido e solicita confirmação (sim/não)."""
        data = await _ensure_appointments()
        if not data:
            return "Não foi possível consultar os agendamentos para remarcação."
        if not (data.get("policies") or {}).get("allowReschedule", False):
            return "A remarcação automática pelo cliente está desativada nas configurações deste estabelecimento. Ofereça encaminhar para a equipe humana."
        rows = data.get("appointments") or []
        if not rows:
            return "Não há agendamentos futuros confirmados para remarcar."
        offered = state.get("offered_slots") or {}
        hint_appt = f"opção {appointment_number}" if appointment_number else ""
        appointment = select_appointment(rows, hint_appt, offered.get("appointmentId"))
        if not appointment:
            return "O cliente possui mais de um agendamento. Peça para ele informar o número do agendamento que deseja remarcar."
        state["reschedule_appointment_id"] = str(appointment["id"])
        hint_slot = f"opção {option_number}" if option_number else (time_text or "")
        slot = select_offered_slot(offered, hint_slot, timezone_name, proposed_professional=appointment.get("professional_id"))
        if not slot or offered.get("serviceId") != appointment.get("service_id") or slot.get("professionalId") != appointment.get("professional_id"):
            return (
                f"Agendamento selecionado: {appointment['service_name']} com {appointment['professional_name']} "
                f"(service_ref={appointment['service_id']}, professional_ref={appointment['professional_id']}). "
                f"Agora consulte novos horários disponíveis para esse mesmo serviço e profissional antes de preparar a remarcação."
            )
        pending = {
            "request": {
                "action": "reschedule",
                "tenantId": str(tenant_id),
                "contact": contact,
                "appointmentId": str(appointment["id"]),
                "startAt": slot["startAt"],
            },
            "timezone": timezone_name,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        state["pending_action"] = pending
        await persist_pending_action(pending)
        return (
            f"Remarcação preparada para confirmação (NÃO remarcada ainda): {appointment['service_name']} com "
            f"{appointment['professional_name']} para o novo horário {local_time(slot['startAt'], timezone_name)}. "
            f"Peça ao cliente para responder 'sim' para confirmar ou 'não' para cancelar."
        )

    async def handoff_to_human(reason: str) -> str:
        """Encaminha a conversa para atendimento humano da equipe do estabelecimento e pausa o bot para este contato."""
        state["handoff"] = True
        await persist_handoff()
        return f"Conversa encaminhada para atendimento humano (motivo: {reason}). Informe ao cliente com a mensagem de encaminhamento."

    return [
        StructuredTool.from_function(coroutine=get_establishment_catalog, name="get_establishment_catalog",
                                     description="Consulta catálogo atualizado do estabelecimento: serviços, preços, durações, profissionais, expediente, endereço e políticas."),
        StructuredTool.from_function(coroutine=search_knowledge_base, name="search_knowledge_base", args_schema=SearchKnowledgeInput,
                                     description="Busca na base de conhecimento (RAG) informações, FAQ, formas de pagamento, regras e políticas do estabelecimento."),
        StructuredTool.from_function(coroutine=check_available_slots, name="check_available_slots", args_schema=CheckSlotsInput,
                                     description="Consulta horários disponíveis para um serviço em uma data específica e registra as opções para agendamento ou remarcação."),
        StructuredTool.from_function(coroutine=find_next_available_slots, name="find_next_available_slots", args_schema=NextAvailableInput,
                                     description="Busca a próxima data com horários livres para um serviço quando o cliente pergunta quando há vaga ou a data está cheia."),
        StructuredTool.from_function(coroutine=get_customer_appointments, name="get_customer_appointments",
                                     description="Consulta os agendamentos futuros do cliente atual (vinculado ao telefone) e verifica se cancelamento/remarcação são permitidos."),
        StructuredTool.from_function(coroutine=prepare_booking, name="prepare_booking", args_schema=PrepareBookingInput,
                                     description="Prepara um agendamento a partir de um horário já oferecido e cria pedido de confirmação (sim/não)."),
        StructuredTool.from_function(coroutine=prepare_cancellation, name="prepare_cancellation", args_schema=PrepareCancelInput,
                                     description="Prepara o cancelamento de um agendamento do cliente e cria pedido de confirmação (sim/não)."),
        StructuredTool.from_function(coroutine=prepare_reschedule, name="prepare_reschedule", args_schema=PrepareRescheduleInput,
                                     description="Prepara a remarcação de um agendamento do cliente para um novo horário já oferecido e cria pedido de confirmação (sim/não)."),
        StructuredTool.from_function(coroutine=handoff_to_human, name="handoff_to_human", args_schema=HandoffInput,
                                     description="Encaminha o atendimento para um humano da equipe quando solicitado ou quando o assunto exigir intervenção humana."),
    ]
