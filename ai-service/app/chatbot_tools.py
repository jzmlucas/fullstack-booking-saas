"""Tenant-bound tools for factual consultation and appointment operations."""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Any, Awaitable, Callable
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

BackendCall = Callable[[dict[str, Any]], Awaitable[dict[str, Any]]]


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
