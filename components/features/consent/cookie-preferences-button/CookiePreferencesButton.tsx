"use client";

import { OPEN_COOKIE_SETTINGS_EVENT } from "@/components/features/consent/cookie-events";

export function CookiePreferencesButton({ className = "" }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT))}
      className={className || "text-left text-sm font-semibold text-brand-ink underline underline-offset-4 hover:text-brand-dark"}
    >
      Gerenciar preferências de cookies
    </button>
  );
}
