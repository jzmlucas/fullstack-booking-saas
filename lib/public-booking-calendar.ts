export type BookingCalendarEvent = {
  id: string;
  service: string;
  establishment: string;
  professional?: string | null;
  startAt: string;
  endAt: string;
  address?: string;
  reminderOffsetMinutes?: 30 | 60 | 120 | 1440 | null;
};

function validDates(event: BookingCalendarEvent): { start: Date; end: Date } | null {
  const start = new Date(event.startAt);
  const end = new Date(event.endAt);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) return null;
  return { start, end };
}

export function bookingCalendarLinks(event: BookingCalendarEvent): { google: string; outlook: string } | null {
  const dates = validDates(event);
  if (!dates) return null;

  const title = `${event.service} — ${event.establishment}`;
  const description = event.professional ? `Profissional: ${event.professional}` : "";
  const google = new URL("https://calendar.google.com/calendar/render");
  google.searchParams.set("action", "TEMPLATE");
  google.searchParams.set("text", title);
  google.searchParams.set("dates", `${dates.start.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}/${dates.end.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`);
  if (description) google.searchParams.set("details", description);
  if (event.address) google.searchParams.set("location", event.address);

  const outlook = new URL("https://outlook.live.com/calendar/0/deeplink/compose");
  outlook.searchParams.set("subject", title);
  outlook.searchParams.set("startdt", dates.start.toISOString());
  outlook.searchParams.set("enddt", dates.end.toISOString());
  outlook.searchParams.set("allday", "false");
  if (description) outlook.searchParams.set("body", description);
  if (event.address) outlook.searchParams.set("location", event.address);

  return { google: google.toString(), outlook: outlook.toString() };
}

function escapeIcs(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

export function bookingCalendarIcs(event: BookingCalendarEvent): string | null {
  const dates = validDates(event);
  if (!dates) return null;
  const timestamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//FolhaAgenda//Agendamento//PT-BR", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT", `UID:${escapeIcs(event.id)}@folhaagenda`, `DTSTAMP:${timestamp(new Date())}`,
    `DTSTART:${timestamp(dates.start)}`, `DTEND:${timestamp(dates.end)}`,
    `SUMMARY:${escapeIcs(`${event.service} — ${event.establishment}`)}`,
  ];
  if (event.professional) lines.push(`DESCRIPTION:${escapeIcs(`Profissional: ${event.professional}`)}`);
  if (event.address) lines.push(`LOCATION:${escapeIcs(event.address)}`);
  if (event.reminderOffsetMinutes && [30, 60, 120, 1440].includes(event.reminderOffsetMinutes)) {
    lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `TRIGGER:-PT${event.reminderOffsetMinutes}M`,
      `DESCRIPTION:${escapeIcs(`Lembrete: ${event.service} — ${event.establishment}`)}`, "END:VALARM");
  }
  lines.push("END:VEVENT", "END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

export type PublicAddress = {
  street?: string | null;
  number?: string | null;
  complement?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

export function publicAddressDetails(address?: PublicAddress | null): { label: string; mapUrl: string | null } {
  if (!address) return { label: "Endereço não informado pelo estabelecimento.", mapUrl: null };
  const label = [address.street, address.number, address.complement, address.neighborhood,
    [address.city, address.state].filter(Boolean).join(" - ")].filter(Boolean).join(", ");
  const coordinatesValid = typeof address.latitude === "number" && Number.isFinite(address.latitude)
    && address.latitude >= -90 && address.latitude <= 90 && typeof address.longitude === "number"
    && Number.isFinite(address.longitude) && address.longitude >= -180 && address.longitude <= 180;
  if (coordinatesValid) {
    return { label: label || "Localização marcada pelo estabelecimento.", mapUrl: `https://www.google.com/maps/dir/?api=1&destination=${address.latitude},${address.longitude}` };
  }
  if (address.street && address.city) {
    return { label, mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([address.street, address.number, address.neighborhood, address.city, address.state].filter(Boolean).join(", "))}` };
  }
  return { label: label || "Endereço não informado pelo estabelecimento.", mapUrl: null };
}
