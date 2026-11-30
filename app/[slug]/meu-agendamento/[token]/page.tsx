"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { 
  CalendarCheck, 
  Clock, 
  User, 
  MapPin, 
  AlertCircle, 
  CheckCircle2, 
  XCircle, 
  ArrowLeft,
  Calendar
} from "lucide-react";
import { formatBRL, formatPhone } from "@/lib/utils";

export default function MeuAgendamentoPage({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}) {
  const { slug, token } = use(params);

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [cancelling, setCancelling] = useState(false);
  const [savingPreference, setSavingPreference] = useState(false);
  const [cancelModal, setCancelModal] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    async function fetchAppointment() {
      try {
        setLoading(true);
        const res = await fetch(`/api/public/${slug}/manage?token=${token}`);
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || "Agendamento não encontrado.");
        }
        setData(json);
      } catch (err: any) {
        setMessage({ type: "error", text: err.message });
      } finally {
        setLoading(false);
      }
    }

    fetchAppointment();
  }, [slug, token]);

  const handleCancel = async () => {
    setCancelling(true);
    setMessage(null);

    try {
      const res = await fetch(`/api/public/${slug}/manage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          action: "cancel",
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Erro ao cancelar agendamento.");
      }

      setMessage({ type: "success", text: "Agendamento cancelado com sucesso." });
      setData((prev: any) => ({
        ...prev,
        appointment: { ...prev.appointment, status: "cancelled" },
      }));
      setCancelModal(false);
    } catch (err: any) {
      setMessage({ type: "error", text: err.message });
    } finally {
      setCancelling(false);
    }
  };

  const handleDisableMessages = async () => {
    setSavingPreference(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/public/${slug}/manage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action: "disable_messages" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Não foi possível atualizar esta preferência.");
      setMessage({ type: "success", text: json.message || "Preferência atualizada." });
      setData((prev: any) => ({ ...prev, appointment: { ...prev.appointment, customer_consent_messages: false } }));
    } catch (err: any) {
      setMessage({ type: "error", text: err.message || "Não foi possível atualizar esta preferência." });
    } finally {
      setSavingPreference(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-emerald-500" />
      </div>
    );
  }

  if (!data?.appointment) {
    return (
      <div className="min-h-screen bg-canvas flex flex-col items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-line rounded-3xl p-8 text-center">
          <AlertCircle className="w-12 h-12 text-danger mx-auto mb-4" />
          <h2 className="text-xl font-bold text-ink mb-2">Agendamento não encontrado</h2>
          <p className="text-sm text-muted mb-6">
            O link pode estar expirado ou o agendamento não existe mais.
          </p>
          <Link
            href={`/${slug}`}
            className="px-6 py-3 bg-brand text-ink rounded-xl font-bold text-sm"
          >
            Fazer Novo Agendamento
          </Link>
        </div>
      </div>
    );
  }

  const { appointment, professional, tenant } = data;
  const manageSettings = data.settings || { allowCustomerCancellation: true, allowCustomerReschedule: true };
  const startDate = new Date(appointment.start_at);
  const formattedDate = startDate.toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const isCancelled = appointment.status === "cancelled";

  return (
    <div className="min-h-screen bg-canvas flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-lg w-full mx-auto">
        <div className="mb-6">
          <Link
            href={`/${slug}`}
            className="inline-flex items-center gap-2 text-xs text-muted hover:text-ink transition"
          >
            <ArrowLeft className="w-4 h-4" /> Voltar para a página de {tenant?.name}
          </Link>
          <Link href={`/${slug}/meus-agendamentos`} className="ml-4 inline-flex min-h-11 items-center text-xs font-semibold text-brand-ink">Meus agendamentos</Link>
        </div>

        <div className="bg-white border border-line rounded-3xl p-6 sm:p-8 shadow-2xl">
          {message && (
            <div
              className={`mb-6 p-4 rounded-xl text-sm flex items-center gap-2 ${
                message.type === "success"
                  ? "bg-brand-soft border border-brand/20 text-brand-ink"
                  : "bg-red-50 border border-red-200 text-danger"
              }`}
            >
              {message.type === "success" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              {message.text}
            </div>
          )}

          <div className="flex items-center justify-between pb-6 border-b border-line mb-6">
            <div>
              <span className="text-xs text-muted font-medium">Detalhes do Agendamento</span>
              <h1 className="text-xl font-bold text-ink mt-0.5">{tenant?.name}</h1>
            </div>

            <span
              className={`px-3 py-1 rounded-full text-xs font-semibold capitalize ${
                isCancelled
                  ? "bg-red-50 text-danger border border-red-200"
                  : "bg-brand-soft text-brand-ink border border-brand/20"
              }`}
            >
              {isCancelled ? "Cancelado" : "Confirmado"}
            </span>
          </div>

          <div className="space-y-4 mb-8">
            <div className="p-4 bg-canvas rounded-2xl border border-line space-y-3">
              <div className="flex justify-between items-center text-sm">
                <span className="text-muted">Serviço:</span>
                <span className="text-ink font-semibold">{appointment.service_name}</span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-muted">Profissional:</span>
                <span className="text-ink font-medium">{professional?.name || appointment.professional_name}</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center text-sm gap-1">
                <span className="text-muted">Data e Horário:</span>
                <span className="text-brand-ink font-semibold capitalize text-right sm:text-right">{formattedDate}</span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-muted">Duração:</span>
                <span className="text-ink">{appointment.duration_minutes} minutos</span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-muted">Valor:</span>
                <span className="text-ink font-bold">{formatBRL(appointment.price_cents)}</span>
              </div>
            </div>

            <div className="p-4 bg-canvas rounded-2xl border border-line text-xs text-muted space-y-1">
              <p><b>Nome:</b> {appointment.customer_name}</p>
              <p><b>WhatsApp:</b> {formatPhone(appointment.customer_phone)}</p>
            </div>
          </div>

          {!isCancelled && (
            <div className="space-y-3">
              {manageSettings.allowCustomerReschedule && (
                <>
                  <Link
                    href={`/${slug}`}
                    className="w-full py-3.5 bg-brand hover:bg-brand-dark text-ink font-bold rounded-xl text-sm transition flex items-center justify-center gap-2"
                  >
                    <Calendar className="w-4 h-4" /> Ver outros horários
                  </Link>
                  <p className="text-center text-xs leading-5 text-muted">
                    Escolher outro horário cria uma nova solicitação. Este agendamento continua confirmado até você cancelá-lo.
                  </p>
                </>
              )}
              {manageSettings.allowCustomerCancellation && (
                <button
                  type="button"
                  onClick={() => setCancelModal(true)}
                  className="w-full py-3.5 bg-canvas hover:bg-red-50 hover:text-danger text-muted font-semibold rounded-xl text-sm border border-line transition"
                >
                  Cancelar este Agendamento
                </button>
              )}
              {!manageSettings.allowCustomerReschedule && !manageSettings.allowCustomerCancellation && (
                <p className="rounded-xl border border-line bg-canvas p-4 text-center text-xs text-muted">
                  O estabelecimento não permite alterações pelo cliente neste agendamento.
                </p>
              )}
            </div>
          )}

          {isCancelled && (
            <Link
              href={`/${slug}`}
              className="w-full py-3.5 bg-brand hover:bg-brand-dark text-ink font-bold rounded-xl text-sm transition block text-center"
            >
              Fazer Novo Agendamento
            </Link>
          )}

          {appointment.customer_consent_messages === true && (
            <div className="mt-6 border-t border-line pt-5">
              <p className="text-sm leading-6 text-muted">Você autorizou mensagens sobre agendamentos deste estabelecimento pelo WhatsApp.</p>
              <button type="button" onClick={handleDisableMessages} disabled={savingPreference} className="mt-3 min-h-11 text-sm font-bold text-brand-ink underline underline-offset-4 disabled:opacity-60">
                {savingPreference ? "Salvando…" : "Parar de receber mensagens pelo WhatsApp"}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Cancel Confirmation Modal */}
      {cancelModal && (
        <div className="fixed inset-0 bg-ink/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-line rounded-3xl max-w-sm w-full p-6 text-center shadow-2xl">
            <XCircle className="w-12 h-12 text-danger mx-auto mb-4" />
            <h3 className="text-lg font-bold text-ink mb-2">Deseja realmente cancelar?</h3>
            <p className="text-xs text-muted mb-6">
              O horário será liberado imediatamente para outro cliente poder marcar.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setCancelModal(false)}
                className="flex-1 py-3 border border-line bg-canvas text-ink rounded-xl text-xs font-semibold hover:bg-brand-soft"
              >
                Não, manter
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={handleCancel}
                className="flex-1 py-3 bg-danger hover:brightness-95 text-white rounded-xl text-xs font-bold transition disabled:opacity-50"
              >
                {cancelling ? "Cancelando..." : "Sim, cancelar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
