import assert from "node:assert/strict";
import { bookingCalendarIcs, bookingCalendarLinks, publicAddressDetails } from "../lib/public-booking-calendar.ts";

const event = {
  id: "booking-123",
  service: "Corte, barba; completo",
  establishment: "Salão São José",
  professional: "Ana",
  startAt: "2026-11-01T13:00:00.000Z",
  endAt: "2026-11-01T14:30:00.000Z",
  address: "Rua das Flores, 10, São Paulo - SP",
};
const links = bookingCalendarLinks(event);
assert.ok(links);
const google = new URL(links.google);
const outlook = new URL(links.outlook);
assert.equal(google.searchParams.get("dates"), "20261101T130000Z/20261101T143000Z");
assert.equal(outlook.searchParams.get("startdt"), event.startAt);
assert.equal(outlook.searchParams.get("enddt"), event.endAt);
assert.equal(google.searchParams.get("location"), event.address);
assert.equal(outlook.searchParams.get("location"), event.address);
for (const link of [links.google, links.outlook]) {
  assert.equal(link.includes("cancel_token"), false);
  assert.equal(link.includes("customer_phone"), false);
}

const ics = bookingCalendarIcs(event);
assert.ok(ics);
assert.match(ics, /DTSTART:20261101T130000Z\r\nDTEND:20261101T143000Z/);
assert.match(ics, /SUMMARY:Corte\\, barba\\; completo — Salão São José/);
assert.match(ics, /LOCATION:Rua das Flores\\, 10\\, São Paulo - SP/);
assert.equal(ics.includes("cancel_token"), false);
const reminderIcs = bookingCalendarIcs({ ...event, reminderOffsetMinutes: 60 });
assert.match(reminderIcs, /BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT60M/);
assert.equal(bookingCalendarLinks({ ...event, endAt: event.startAt }), null);
assert.equal(bookingCalendarIcs({ ...event, startAt: "invalid" }), null);
const daylightSaving = bookingCalendarLinks({ ...event, startAt: "2026-03-08T06:30:00Z", endAt: "2026-03-08T07:30:00Z" });
assert.equal(new URL(daylightSaving.google).searchParams.get("dates"), "20260308T063000Z/20260308T073000Z");

const complete = publicAddressDetails({ street: "Rua das Flores", number: "10", city: "São Paulo", state: "SP" });
assert.match(complete.label, /Rua das Flores, 10/);
assert.match(complete.mapUrl, /google.com\/maps\/search/);
assert.equal(publicAddressDetails({ city: "São Paulo", state: "SP" }).mapUrl, null);
assert.match(publicAddressDetails(null).label, /Endereço não informado/);
assert.match(publicAddressDetails({ latitude: -23.5, longitude: -46.6 }).mapUrl, /destination=-23.5,-46.6/);
assert.equal(publicAddressDetails({ latitude: 100, longitude: -46.6 }).mapUrl, null);

console.log("Calendários e endereço da confirmação: OK");
