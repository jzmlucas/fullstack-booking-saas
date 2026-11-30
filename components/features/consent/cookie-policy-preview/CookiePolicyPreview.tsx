"use client";

import { useCallback, useEffect, useState } from "react";
import {
  clearFunctionalStorage,
  COOKIE_CONSENT_EVENT,
  readCookieConsent,
  saveCookieConsent,
  type CookieChoice,
} from "@/lib/cookie-consent";
import { Cookie, LockKeyhole, Settings2, ShieldCheck } from "lucide-react";
import { OPEN_COOKIE_SETTINGS_EVENT } from "@/components/features/consent/cookie-events";

export function CookiePolicyPreview() {
  const [visible, setVisible] = useState(false);
  const [manage, setManage] = useState(false);
  const [functional, setFunctional] = useState(false);

  const sync = useCallback(() => {
    const consent = readCookieConsent();
    setVisible(!consent);
    setFunctional(consent?.functional === true);
  }, []);

  useEffect(() => {
    try {
      // A versão antiga marcava qualquer fechamento como aceitação. Ela não
      // representa uma escolha válida e não é migrada para a nova preferência.
      window.localStorage.removeItem("hdm_cookie_notice_v1");
    } catch {}
    if (!readCookieConsent()) clearFunctionalStorage();
    sync();
    const openSettings = () => {
      setFunctional(readCookieConsent()?.functional === true);
      setManage(true);
      setVisible(true);
    };
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, openSettings);
    window.addEventListener(COOKIE_CONSENT_EVENT, sync);
    return () => {
      window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, openSettings);
      window.removeEventListener(COOKIE_CONSENT_EVENT, sync);
    };
  }, [sync]);

  const choose = (choice: CookieChoice, enableFunctional: boolean) => {
    saveCookieConsent(choice, enableFunctional);
    setVisible(false);
    setManage(false);
  };

  const closeWithoutSaving = () => setVisible(false);

  if (!visible) return null;

  return (
    <section
      aria-label="Preferências de cookies e armazenamento local"
      aria-describedby="cookie-consent-description"
      className="fixed inset-x-3 bottom-3 z-[80] mx-auto max-h-[min(88vh,760px)] w-auto max-w-4xl overflow-y-auto rounded-[1.5rem] border border-brand/20 bg-white shadow-[0_24px_80px_rgba(24,26,32,.22)] sm:inset-x-5 sm:bottom-5"
    >
      <div className="h-1.5 bg-gradient-to-r from-brand to-brand-dark" />
      <div className="p-5 sm:p-7">
        <div className="flex items-start gap-3.5">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand-dark">
            <Cookie aria-hidden="true" className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold tracking-tight text-ink sm:text-xl">Como o FolhaAgenda usa cookies e armazenamento</h2>
              </div>
              <button
                type="button"
                onClick={closeWithoutSaving}
                aria-label="Fechar sem salvar preferência"
                title="Fechar sem salvar preferência"
                className="-mr-1 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-canvas hover:text-ink"
              >
                <span aria-hidden="true" className="text-xl leading-none">×</span>
              </button>
            </div>
            <p id="cookie-consent-description" className="mt-2 max-w-3xl text-sm leading-6 text-muted">
              Usamos cookies necessários para manter sessões e proteger ações. Com sua autorização, também podemos guardar preferências neste navegador, como o e-mail lembrado e a visualização do painel. Hoje, análise e publicidade não estão ativadas.
            </p>
          </div>
        </div>

        {manage && (
          <div className="mt-5 space-y-3" aria-label="Categorias de armazenamento">
            <div className="flex items-start gap-3 rounded-2xl border border-line bg-canvas/70 p-4">
              <LockKeyhole aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-brand-dark" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-ink">Necessários <span className="font-medium text-muted">· sempre ativos</span></h3>
                  <span className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-bold text-brand-dark">Essenciais</span>
                </div>
                <p className="mt-1 text-sm leading-5 text-muted">Autenticação, segurança e funcionamento de sessões de negócio e de clientes. Não podem ser desativados pelo painel.</p>
              </div>
            </div>
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line p-4 transition hover:border-brand/40">
              <input
                type="checkbox"
                checked={functional}
                onChange={(event) => setFunctional(event.target.checked)}
                className="mt-1 h-4 w-4 accent-[#087F66]"
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center justify-between gap-2 font-bold text-ink">Preferências funcionais <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">Opcional</span></span>
                <span className="mt-1 block text-sm leading-5 text-muted">Lembrar o e-mail de acesso, a largura do menu, o progresso do guia do painel e exemplos editados na prévia de mensagens.</span>
              </span>
            </label>
            <div className="rounded-2xl border border-dashed border-line p-4">
              <div className="flex items-center gap-2 font-bold text-ink"><ShieldCheck aria-hidden="true" className="h-4 w-4 text-muted" />Análise e publicidade</div>
              <p className="mt-1 text-sm leading-5 text-muted">Não encontramos ferramentas de análise de audiência ou publicidade ativadas no código atual. Essas categorias não armazenam dados pelo painel.</p>
            </div>
            <p className="text-xs leading-5 text-muted">O Turnstile da Cloudflare pode ser carregado em etapas de cadastro e agendamento para proteção contra abuso, conforme a configuração do serviço.</p>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <button type="button" onClick={() => choose("all", true)} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-extrabold text-ink transition hover:bg-brand-dark hover:text-white">Aceitar todos</button>
          <button type="button" onClick={() => choose("recommended", true)} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-brand/30 bg-brand-soft px-4 py-2.5 text-sm font-bold text-brand-dark transition hover:border-brand">Aceitar recomendados</button>
          <button type="button" onClick={() => choose("essential", false)} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-bold text-ink transition hover:bg-canvas">Somente essenciais</button>
          {manage && <button type="button" onClick={() => choose("custom", functional)} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-bold text-ink transition hover:bg-canvas">Salvar minha escolha</button>}
        </div>
        <div className="mt-4 flex flex-col gap-2 border-t border-line pt-4 text-xs leading-5 text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>“Todos” e “recomendados” incluem as preferências funcionais disponíveis hoje. Você pode alterá-las depois.</p>
          <div className="flex shrink-0 items-center gap-4">
            <button type="button" onClick={() => setManage((current) => !current)} className="inline-flex items-center gap-1.5 font-bold text-brand-dark underline underline-offset-4 hover:text-brand">
              <Settings2 aria-hidden="true" className="h-4 w-4" />{manage ? "Ocultar detalhes" : "Personalizar"}
            </button>
            <a href="/cookies" className="font-bold text-brand-dark underline underline-offset-4 hover:text-brand">Ler política</a>
          </div>
        </div>
      </div>
    </section>
  );
}
