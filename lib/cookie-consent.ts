export const COOKIE_CONSENT_KEY = "folhaagenda:cookie-consent:v1";
export const COOKIE_CONSENT_EVENT = "folhaagenda:cookie-consent-changed";

export type CookieChoice = "all" | "recommended" | "essential" | "custom";

export type CookieConsent = {
  version: 1;
  choice: CookieChoice;
  essential: true;
  functional: boolean;
  analytics: false;
  advertising: false;
  savedAt: string;
};

export function readCookieConsent(): CookieConsent | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<CookieConsent>;
    if (value.version !== 1 || typeof value.functional !== "boolean") return null;
    if (!["all", "recommended", "essential", "custom"].includes(value.choice || "")) return null;
    return value as CookieConsent;
  } catch {
    return null;
  }
}

export function hasFunctionalStorageConsent(): boolean {
  return readCookieConsent()?.functional === true;
}

export function clearFunctionalStorage(): void {
  if (typeof window === "undefined") return;
  try {
    const keys = Object.keys(window.localStorage);
    for (const key of keys) {
      if (
        key === "folhaagenda:login-email" ||
        key === "folhaagenda:sidebar-collapsed" ||
        key === "folhaagenda:whatsapp-preview-sample:v2" ||
        key.startsWith("folhaagenda:tour:v1:") ||
        key.startsWith("folhaagenda:panel-notifications:v1:")
      ) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // A aplicação continua utilizável se o navegador bloquear o armazenamento.
  }
}

export function saveCookieConsent(choice: CookieChoice, functional: boolean): CookieConsent {
  const consent: CookieConsent = {
    version: 1,
    choice,
    essential: true,
    functional,
    analytics: false,
    advertising: false,
    savedAt: new Date().toISOString(),
  };
  try {
    // Esta preferência guarda a própria escolha e permanece mesmo quando
    // o usuário deixa desativado o armazenamento funcional.
    window.localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify(consent));
    window.localStorage.removeItem("hdm_cookie_notice_v1");
  } catch {
    // Sem armazenamento, a escolha vale apenas até a página ser fechada.
  }
  if (!functional) clearFunctionalStorage();
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_EVENT, { detail: consent }));
  return consent;
}
