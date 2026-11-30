"use client";

import {
  DEFAULT_TEMPLATES,
  TEMPLATE_DEFINITIONS,
  TEMPLATE_VARIABLES,
  findUnknownVariables,
  renderTemplate,
  type TemplateVariableName,
  type WhatsAppTemplateKey,
} from "@/lib/whatsapp-template";
import { AlertTriangle, CheckCheck, RotateCcw } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { COOKIE_CONSENT_EVENT, hasFunctionalStorageConsent } from "@/lib/cookie-consent";

const MIN_LENGTH = 10;
const MAX_LENGTH = 500;
const STORAGE_KEY = "folhaagenda:whatsapp-preview-sample:v2";

type Sample = {
  nome: string;
  servico: string;
  profissional: string;
  data: string;
  hora: string;
  valor: string;
  dias: string;
  avaliacao: string;
};

const DEFAULT_SAMPLE: Sample = {
  nome: "Maria",
  servico: "Corte de cabelo",
  profissional: "Ana",
  data: "15/10/2026",
  hora: "14:30",
  valor: "R$ 80,00",
  dias: "35",
  avaliacao: "https://g.page/seu-link-de-avaliacao",
};

function loadSample(): Sample {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SAMPLE;
    const parsed = JSON.parse(raw) as Partial<Sample>;
    return {
      nome: typeof parsed.nome === "string" ? parsed.nome.slice(0, 60) : DEFAULT_SAMPLE.nome,
      servico: typeof parsed.servico === "string" ? parsed.servico.slice(0, 80) : DEFAULT_SAMPLE.servico,
      profissional: typeof parsed.profissional === "string" ? parsed.profissional.slice(0, 80) : DEFAULT_SAMPLE.profissional,
      data: typeof parsed.data === "string" ? parsed.data.slice(0, 20) : DEFAULT_SAMPLE.data,
      hora: typeof parsed.hora === "string" ? parsed.hora.slice(0, 10) : DEFAULT_SAMPLE.hora,
      valor: typeof parsed.valor === "string" ? parsed.valor.slice(0, 30) : DEFAULT_SAMPLE.valor,
      dias: typeof parsed.dias === "string" ? parsed.dias.slice(0, 4) : DEFAULT_SAMPLE.dias,
      avaliacao: typeof parsed.avaliacao === "string" ? parsed.avaliacao.slice(0, 300) : DEFAULT_SAMPLE.avaliacao,
    };
  } catch {
    return DEFAULT_SAMPLE;
  }
}

function saveSample(sample: Sample) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sample));
  } catch {}
}

function renderWhatsAppFormatting(text: string) {
  const pattern = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|https?:\/\/[^\s]+)/g;

  return text.split(pattern).map((part, index) => {
    if (!part) return null;
    if (/^https?:\/\//.test(part)) {
      return <span key={index} className="break-all text-sky-700 underline">{part}</span>;
    }
    const inner = part.slice(1, -1);
    if (part.length > 2 && part.startsWith("*") && part.endsWith("*")) return <strong key={index}>{inner}</strong>;
    if (part.length > 2 && part.startsWith("_") && part.endsWith("_")) return <em key={index}>{inner}</em>;
    if (part.length > 2 && part.startsWith("~") && part.endsWith("~")) return <s key={index}>{inner}</s>;
    return <Fragment key={index}>{part}</Fragment>;
  });
}

type Props = {
  templateKey: WhatsAppTemplateKey;
  value: string;
  onChange: (value: string) => void;
  savedValue: string;
  establishmentName: string;
  linkUrl: string;
  reviewUrl?: string;
  defaultTemplate?: string;
  disabled?: boolean;
};

export function WhatsAppMessageEditor({
  templateKey,
  value,
  onChange,
  savedValue,
  establishmentName,
  linkUrl,
  reviewUrl = "",
  defaultTemplate = DEFAULT_TEMPLATES[templateKey],
  disabled,
}: Props) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const definition = TEMPLATE_DEFINITIONS.find((item) => item.key === templateKey)!;
  const [sample, setSample] = useState<Sample>(DEFAULT_SAMPLE);
  const [sampleLoaded, setSampleLoaded] = useState(false);
  const [functionalStorage, setFunctionalStorage] = useState(false);

  useEffect(() => {
    const syncPreference = () => {
      const allowed = hasFunctionalStorageConsent();
      setFunctionalStorage(allowed);
      setSample(allowed ? loadSample() : DEFAULT_SAMPLE);
      setSampleLoaded(true);
    };
    syncPreference();
    window.addEventListener(COOKIE_CONSENT_EVENT, syncPreference);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, syncPreference);
  }, []);

  useEffect(() => {
    if (sampleLoaded && functionalStorage) saveSample(sample);
  }, [sample, sampleLoaded, functionalStorage]);

  const unknownVariables = useMemo(() => findUnknownVariables(value), [value]);
  const rendered = useMemo(
    () =>
      renderTemplate(value, {
        nome: sample.nome.trim() || DEFAULT_SAMPLE.nome,
        dias: sample.dias.trim() || DEFAULT_SAMPLE.dias,
        avaliacao: reviewUrl || sample.avaliacao.trim() || DEFAULT_SAMPLE.avaliacao,
        servico: sample.servico.trim() || DEFAULT_SAMPLE.servico,
        profissional: sample.profissional.trim() || DEFAULT_SAMPLE.profissional,
        estabelecimento: establishmentName || "Seu estabelecimento",
        data: sample.data.trim() || DEFAULT_SAMPLE.data,
        hora: sample.hora.trim() || DEFAULT_SAMPLE.hora,
        valor: sample.valor.trim() || DEFAULT_SAMPLE.valor,
        link: linkUrl || "https://seu-agendamento.exemplo",
      }),
    [value, sample, establishmentName, linkUrl, reviewUrl],
  );

  const tooShort = value.trim().length < MIN_LENGTH;
  const tooLong = value.length > MAX_LENGTH;
  const dirty = value !== savedValue;

  function insertVariable(name: TemplateVariableName) {
    const token = `{{${name}}}`;
    const element = textareaRef.current;
    if (!element) {
      onChange(`${value}${token}`);
      return;
    }
    const start = element.selectionStart ?? value.length;
    const end = element.selectionEnd ?? value.length;
    onChange(`${value.slice(0, start)}${token}${value.slice(end)}`);
    window.requestAnimationFrame(() => {
      element.focus();
      const position = start + token.length;
      element.setSelectionRange(position, position);
    });
  }

  const availableVariables = TEMPLATE_VARIABLES.filter((variable) =>
    definition.variables.includes(variable.name),
  );

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <label htmlFor={`wa-template-${templateKey}`} className="text-sm font-medium">
              Mensagem
            </label>
            <p className="mt-0.5 text-[11px] text-muted">{definition.description}</p>
          </div>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            dirty ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"
          }`}>
            {dirty ? "Alterações não salvas" : "Salva"}
          </span>
        </div>

        <textarea
          id={`wa-template-${templateKey}`}
          ref={textareaRef}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          rows={9}
          maxLength={MAX_LENGTH + 100}
          className="w-full rounded-xl border border-line px-3 py-2 text-sm disabled:bg-slate-50"
          aria-describedby={`wa-template-help-${templateKey}`}
        />

        <div id={`wa-template-help-${templateKey}`} className="flex items-center justify-between text-[11px] text-muted">
          <span>Use <code>*negrito*</code>, <code>_itálico_</code> e <code>~tachado~</code>.</span>
          <span className={tooLong || tooShort ? "font-bold text-red-600" : ""}>{value.length}/{MAX_LENGTH}</span>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold text-ink">Placeholders disponíveis</p>
          <div className="flex flex-wrap gap-1.5">
            {availableVariables.map((variable) => (
              <button
                key={variable.name}
                type="button"
                disabled={disabled}
                title={variable.description}
                onClick={() => insertVariable(variable.name)}
                className="rounded-full border border-line bg-white px-2.5 py-1 text-xs font-semibold text-ink transition hover:bg-slate-50 disabled:opacity-50"
              >
                {`{{${variable.name}}}`}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted">
            Clique em um placeholder para inseri-lo no ponto atual do cursor.
          </p>
        </div>

        {unknownVariables.length > 0 && (
          <div role="alert" className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Variável não reconhecida:{" "}
              {unknownVariables.map((name) => (
                <code key={name} className="mx-0.5 font-bold">{`{{${name}}}`}</code>
              ))}
            </span>
          </div>
        )}

        {tooShort && <p className="text-xs font-semibold text-red-600">A mensagem precisa ter pelo menos {MIN_LENGTH} caracteres.</p>}
        {tooLong && <p className="text-xs font-semibold text-red-600">A mensagem passa de {MAX_LENGTH} caracteres e não poderá ser salva.</p>}

        <button
          type="button"
          disabled={disabled || value === defaultTemplate}
          onClick={() => onChange(defaultTemplate)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-40"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Restaurar mensagem padrão
        </button>
      </div>

      <div className="space-y-3">
        <p className="text-sm font-medium">Demonstração no WhatsApp</p>
        <div className="rounded-2xl p-4" style={{ backgroundColor: "#e7ded3" }} aria-live="polite">
          <div className="ml-auto max-w-[92%] rounded-xl rounded-tr-sm bg-[#d9fdd3] px-3 py-2 text-[13px] leading-5 text-slate-900 shadow-sm">
            <p className="whitespace-pre-wrap break-words">{renderWhatsAppFormatting(rendered)}</p>
            <p className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-500">
              09:41 <CheckCheck className="h-3.5 w-3.5 text-sky-500" />
            </p>
          </div>
        </div>

        <details className="rounded-xl border border-line p-3 text-xs">
          <summary className="cursor-pointer font-semibold text-ink">Dados de exemplo da demonstração</summary>
          <p className="mt-2 text-muted">Servem apenas para a visualização e ficam salvos neste navegador.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {([
              ["nome", "Nome do cliente", "nome"],
              ["servico", "Serviço", "servico"],
              ["profissional", "Profissional", "profissional"],
              ["data", "Data", "data"],
              ["hora", "Horário", "hora"],
              ["valor", "Valor", "valor"],
              ["dias", "Dias sem vir", "dias"],
            ] as const).map(([field, label, key]) => (
              <label key={field} className="font-medium">
                {label}
                <input
                  value={sample[field]}
                  maxLength={80}
                  onChange={(event) => setSample((current) => ({ ...current, [field]: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-line px-2 py-1.5"
                />
              </label>
            ))}
          </div>
          <p className="mt-3 text-muted">
            <strong>{`{{estabelecimento}}`}</strong> usa o nome real do estabelecimento.{" "}
            <strong>{`{{link}}`}</strong> mostra um link de demonstração; nos agendamentos reais ele aponta para a tela de reagendamento/cancelamento.
          </p>
        </details>
      </div>
    </div>
  );
}
