"use client";

import { motion } from "framer-motion";
import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";

const assurances = [
  "Sem cartão de crédito",
  "14 dias para testar",
  "Só continue se fizer sentido",
];

const ease = [0.16, 1, 0.3, 1] as const;

export function CallToAction() {
  return (
    <section
      aria-labelledby="cta-title"
      className="px-5 pb-12 sm:px-8 sm:pb-16"
    >
      <motion.div
        initial={{ opacity: 0, y: 28 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-80px" }}
        transition={{ duration: 0.8, ease }}
        className="relative mx-auto max-w-[1280px] overflow-hidden rounded-[2rem] border border-brand/20 bg-gradient-to-br from-brand-soft via-emerald-100/60 to-brand-soft px-6 py-14 shadow-[0_30px_90px_-30px_rgba(13,184,141,0.3)] sm:rounded-[2.5rem] sm:px-12 sm:py-20 lg:px-16"
      >
        {/* Decorative background */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full border-[40px] border-brand/10 blur-xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-brand/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-50"
          style={{
            backgroundImage:
              "radial-gradient(rgba(13,184,141,.22) 1px, transparent 1px)",
            backgroundSize: "24px 24px",
            maskImage:
              "radial-gradient(ellipse 60% 70% at 50% 50%, #000 20%, transparent 75%)",
            WebkitMaskImage:
              "radial-gradient(ellipse 60% 70% at 50% 50%, #000 20%, transparent 75%)",
          }}
        />

        <div className="relative mx-auto flex max-w-3xl flex-col items-center text-center">
          <h2
            id="cta-title"
            className="text-balance text-[2rem] font-extrabold leading-[1.08] tracking-[-0.045em] text-ink sm:text-5xl"
          >
            Pare de marcar horário por mensagem.{" "}
            <span className="text-brand">Comece pelo seu link.</span>
          </h2>

          <p className="mt-5 max-w-xl text-balance text-base leading-relaxed text-muted sm:text-lg">
            Cadastre serviços, compartilhe o link e organize agenda, equipe e
            clientes. Teste por 14 dias, grátis e sem cartão; só continue se
            fizer sentido.
          </p>

          <div className="mt-9 flex w-full flex-col items-center gap-3 sm:w-auto sm:flex-row">
            <Link
              href="/cadastro"
              className="group relative inline-flex h-16 w-full items-center justify-center gap-3 overflow-hidden rounded-2xl bg-brand px-9 text-base font-extrabold text-white shadow-[0_20px_45px_-12px_rgba(13,184,141,0.7)] transition-all duration-300 hover:-translate-y-0.5 hover:bg-brand-dark hover:shadow-[0_25px_55px_-10px_rgba(13,184,141,0.85)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:w-auto"
            >
              <span className="relative z-10 flex items-center gap-3">
                Testar grátis por 14 dias
                <ArrowRight className="h-5 w-5 transition-transform duration-300 group-hover:translate-x-1" />
              </span>
              <span
                aria-hidden="true"
                className="absolute inset-0 -translate-x-full bg-gradient-to-r from-white/0 via-white/25 to-white/0 transition-transform duration-1000 group-hover:translate-x-full"
              />
            </Link>

            <a
              href="#como-funciona"
              className="inline-flex h-16 w-full items-center justify-center rounded-2xl border border-black/10 bg-white/80 px-7 text-[15px] font-bold text-ink shadow-sm backdrop-blur transition-all duration-300 hover:-translate-y-0.5 hover:border-brand/40 hover:bg-white hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:w-auto"
            >
              Ver como funciona
            </a>
          </div>

          <ul className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2.5 text-[13px] font-semibold text-muted">
            {assurances.map((item) => (
              <li key={item} className="inline-flex items-center gap-2">
                <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-brand text-white shadow-sm">
                  <Check className="h-3 w-3" strokeWidth={3.5} />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>
      </motion.div>
    </section>
  );
}
