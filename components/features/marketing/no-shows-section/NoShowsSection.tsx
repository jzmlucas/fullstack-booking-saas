"use client";

import { motion } from "framer-motion";
import {
  CheckCircle2,
  ShieldCheck,
} from "lucide-react";

export function NoShowsSection() {
  return (
    <section id="automacoes" className="scroll-mt-24 relative overflow-hidden bg-[#E8F8F3] py-10 sm:py-14">
      <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-10">
        <div className="grid items-center gap-6 lg:grid-cols-2 lg:gap-10">
          {/* Left Column: Visual WhatsApp Confirmation & Security Meter */}
          <div className="relative">
            {/* Glow Aura */}
            <div className="absolute -inset-4 rounded-[3rem] bg-emerald-500/10 blur-3xl pointer-events-none" />

            {/* Simulated Phone Frame with WhatsApp Reminder Flow */}
            <motion.div
              initial={{ opacity: 0, y: 30, scale: 0.95 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="relative mx-auto max-w-[420px] rounded-[2.5rem] border-4 border-slate-900 bg-slate-950 p-4 shadow-2xl"
            >
              {/* Phone Speaker Notch */}
              <div className="mx-auto h-4 w-28 rounded-full bg-slate-900 mb-4" />

              {/* Simulated Screen Header */}
              <div className="flex items-center justify-between border-b border-slate-800 pb-3 px-2">
                <div className="flex items-center gap-2.5">
                  <div className="grid h-9 w-9 place-items-center rounded-full bg-emerald-500 text-white font-extrabold text-xs shadow-sm">
                    FA
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-white">FolhaAgenda • Lembretes</p>
                    <p className="text-[10px] text-emerald-400 font-medium">Exemplo ilustrativo</p>
                  </div>
                </div>
                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400">
                  Exemplo
                </span>
              </div>

              {/* Chat Message Box */}
              <div className="mt-4 space-y-3 px-1">
                <motion.div
                  initial={{ opacity: 0, x: -15 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.2, duration: 0.4 }}
                  className="rounded-2xl rounded-tl-none bg-slate-800/90 p-3.5 text-xs text-slate-200 border border-slate-700/50"
                >
                  <p className="font-semibold text-white">Olá, Mariana.</p>
                  <p className="mt-1 leading-relaxed">
                    Seu agendamento de <strong>Design de Sobrancelha</strong> é hoje às <strong>14:30</strong> no <em>Studio M</em>.
                  </p>
                  <p className="mt-2 text-xs text-slate-300">Responda a esta mensagem com uma opção:</p>
                  <p className="mt-2 whitespace-pre-line text-xs leading-5 text-slate-200">1 - Confirmar<br />2 - Reagendar<br />3 - Cancelar</p>
                </motion.div>

                {/* Status Indicator Card */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.9 }}
                  whileInView={{ opacity: 1, scale: 1 }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.4, duration: 0.4 }}
                  className="rounded-2xl border border-emerald-500/30 bg-emerald-950/40 p-4 backdrop-blur-md"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="grid h-8 w-8 place-items-center rounded-full bg-emerald-500 text-slate-950">
                        <CheckCircle2 className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-xs font-extrabold text-white">Exemplo de resposta</p>
                        <p className="text-[10px] text-emerald-300">Cliente respondeu: 1 - Confirmar</p>
                      </div>
                    </div>
                    <span className="text-xs font-black text-emerald-400">Exemplo</span>
                  </div>
                </motion.div>
              </div>

              {/* Confirmation status summary */}
              <div className="mt-5 rounded-2xl bg-slate-900/90 p-4 border border-slate-800">
                <div className="flex items-center justify-between text-xs font-extrabold text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-400" /> Status disponível no painel
                  </span>
                  <span className="text-emerald-400 font-black">Acompanhe as confirmações</span>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Right Column: Key Benefits & Statistics */}
          <div>
            <h2 className="text-3xl font-extrabold leading-[1.04] tracking-[-0.05em] text-ink sm:text-5xl">
              Organize confirmações antes do horário marcado.
            </h2>

            <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">
              Com o WhatsApp conectado, configure lembretes e confirmações disponíveis no seu plano. O cliente consulta os detalhes do horário e as opções habilitadas; você acompanha as respostas no painel. Cada envio depende da integração, das configurações e do limite de mensagens.
            </p>

            {/* Metrics Grid */}
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-black/[0.06] bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-soft text-brand-ink">
                    <CheckCircle2 className="h-5 w-5" />
                  </span>
                  <span className="text-xs font-bold text-brand-ink">
                    Mensagens por plano
                  </span>
                </div>
                <p className="mt-4 text-3xl font-extrabold text-ink">
                  Confirmações
                </p>
                <p className="mt-1 text-xs text-muted font-medium">Veja quem confirmou e acompanhe os agendamentos</p>
              </div>

              <div className="rounded-2xl border border-black/[0.06] bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-soft text-brand-ink">
                    <ShieldCheck className="h-5 w-5" />
                  </span>
                  <span className="text-xs font-bold text-brand-ink">
                    Gestão da agenda
                  </span>
                </div>
                <p className="mt-4 text-3xl font-extrabold text-ink">
                  Visão centralizada
                </p>
                <p className="mt-1 text-xs text-muted font-medium">Veja os horários em um só lugar</p>
              </div>
            </div>

            <div className="mt-8 space-y-3 text-sm font-semibold text-ink">
              <div className="flex items-center gap-3">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-white text-xs font-bold">✓</span>
                Configure lembretes com informações do cliente e do serviço.
              </div>
              <div className="flex items-center gap-3">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-white text-xs font-bold">✓</span>
                Link para consultar os detalhes e as opções do agendamento.
              </div>
              <div className="flex items-center gap-3">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-white text-xs font-bold">✓</span>
                O cliente pode solicitar reagendamento pela página segura do horário.
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
