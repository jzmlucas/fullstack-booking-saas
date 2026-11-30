import React from "react";
import { Bell, ShieldCheck } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { formatBRL } from "@/lib/utils";

interface HoldTimerModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeHold: any;
  secondsLeft: number;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  usingClubCredit: boolean;
  reminderEnabled: boolean;
  reminderOffsetMinutes: 30 | 60 | 120 | 1440;
  confirming: boolean;
  onNameChange: (val: string) => void;
  onPhoneChange: (val: string) => void;
  onEmailChange: (val: string) => void;
  onReminderEnabledChange: (val: boolean) => void;
  onReminderOffsetChange: (val: 30 | 60 | 120 | 1440) => void;
  onConfirm: (e: React.FormEvent) => void;
  showPrice: boolean;
  collectCustomerEmail: boolean;
  requireCustomerEmail: boolean;
}

export const HoldTimerModal: React.FC<HoldTimerModalProps> = ({
  isOpen,
  onClose,
  activeHold,
  secondsLeft,
  customerName,
  customerPhone,
  customerEmail,
  usingClubCredit,
  reminderEnabled,
  reminderOffsetMinutes,
  confirming,
  onNameChange,
  onPhoneChange,
  onEmailChange,
  onReminderEnabledChange,
  onReminderOffsetChange,
  onConfirm,
  showPrice,
  collectCustomerEmail,
  requireCustomerEmail,
}) => {
  if (!activeHold) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="md" title="Finalize seu agendamento">
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-line">
        <div className="flex items-center gap-2 text-brand-ink text-xs font-semibold">
          <ShieldCheck className="w-4 h-4" />
          Horário reservado para você
        </div>
        <div role="timer" aria-label={`Tempo restante para confirmar: ${Math.floor(secondsLeft / 60)} minutos e ${secondsLeft % 60} segundos`} className="px-3 py-1 rounded-full bg-warning-soft border border-warning/20 text-warning-dark text-xs font-mono font-bold">
          {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
        </div>
      </div>

      <div className="bg-canvas rounded-2xl p-4 border border-line mb-6 text-left">
        <h3 className="font-bold text-ink text-base">
          {activeHold.service_name}
        </h3>
        <p className="text-xs text-muted mt-1">
          Com <b className="text-ink">{activeHold.professionalName || activeHold.professional_name}</b> às{" "}
          <b className="text-ink">{activeHold.slotTime}</b> (
          {usingClubCredit ? "1 crédito do clube" : formatBRL(activeHold.price_cents)})
        </p>
        {usingClubCredit && <p className="mt-2 text-xs text-brand-ink">Seu crédito será reservado ao confirmar o agendamento.</p>}
      </div>

      <form onSubmit={onConfirm} className="space-y-4 text-left">
        <div>
          <label htmlFor="booking-customer-name" className="mb-2 block text-xs font-semibold text-ink">Seu nome completo</label>
          <input
            id="booking-customer-name"
            type="text"
            required
            autoComplete="name"
            placeholder="Ex: Carlos Eduardo"
            value={customerName}
            onChange={(e) => onNameChange(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink outline-none transition placeholder:text-disabled focus:border-brand focus:ring-4 focus:ring-brand/10"
          />
        </div>

        <div>
          <label htmlFor="booking-customer-phone" className="mb-2 block text-xs font-semibold text-ink">Seu WhatsApp (para confirmação)</label>
          <input
            id="booking-customer-phone"
            type="tel"
            required
            autoComplete="tel"
            placeholder="(11) 98765-4321"
            value={customerPhone}
            onChange={(e) => onPhoneChange(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink outline-none transition placeholder:text-disabled focus:border-brand focus:ring-4 focus:ring-brand/10"
          />
        </div>

        {collectCustomerEmail && (
          <div>
            <label htmlFor="booking-customer-email" className="mb-2 block text-xs font-semibold text-ink">E-mail {requireCustomerEmail ? "(obrigatório)" : "(opcional)"}</label>
            <input
              id="booking-customer-email"
              type="email"
              required={requireCustomerEmail}
              autoComplete="email"
              placeholder="seu@email.com"
              value={customerEmail}
              onChange={(e) => onEmailChange(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink outline-none transition placeholder:text-disabled focus:border-brand focus:ring-4 focus:ring-brand/10"
            />
          </div>
        )}

        <div className="rounded-xl border border-line bg-canvas p-3">
          <div className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink"><Bell aria-hidden="true" className="h-4 w-4 text-brand-ink" /><span id="booking-reminder-enabled-label">Lembrar-me antes</span><button type="button" role="switch" aria-checked={reminderEnabled} aria-labelledby="booking-reminder-enabled-label" onClick={() => onReminderEnabledChange(!reminderEnabled)} className={`ml-auto inline-flex h-7 w-12 items-center rounded-full p-1 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${reminderEnabled ? "bg-brand" : "bg-slate-300"}`}><span aria-hidden="true" className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${reminderEnabled ? "translate-x-5" : "translate-x-0"}`} /></button></div>
          {reminderEnabled && <><label htmlFor="booking-reminder-offset" className="mt-2 block text-xs font-medium text-ink">Quando lembrar</label><select id="booking-reminder-offset" value={reminderOffsetMinutes} onChange={(event) => onReminderOffsetChange(Number(event.target.value) as 30 | 60 | 120 | 1440)} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><option value={30}>30 minutos antes</option><option value={60}>1 hora antes</option><option value={120}>2 horas antes</option><option value={1440}>1 dia antes</option></select></>}
        </div>

        <div className="flex gap-3 pt-3">
          <Button type="button" variant="secondary" onClick={onClose} className="flex-1">
            Trocar horário
          </Button>
          <Button type="submit" variant="primary" loading={confirming} className="flex-1">
            Confirmar agora
          </Button>
        </div>
      </form>
    </Modal>
  );
};
