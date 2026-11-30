"use client";

import { ArrowRight, BadgePercent, CreditCard, IdCard, QrCode, ScanLine, UsersRound } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import Image from "next/image";
import Link from "next/link";

const highlights = [
  { icon: CreditCard, title: "Uma oferta recorrente", description: "Crie planos e acompanhe assinaturas e pagamentos conforme a cobrança habilitada." },
  { icon: BadgePercent, title: "Benefícios com regras claras", description: "Organize créditos, descontos e serviços incluídos em cada plano." },
  { icon: QrCode, title: "Divulgação que leva ao clube", description: "Use links, QR Code e NFC para apresentar a página do clube aos clientes." },
  { icon: ScanLine, title: "Uso acompanhado", description: "Consulte assinaturas e utilização dos benefícios no fluxo do clube." },
  { icon: IdCard, title: "Carteirinha digital", description: "Assinantes elegíveis exibem um QR temporário e de uso único no portal do clube." },
];

export function ClubsSection() {
  const reduceMotion = useReducedMotion();
  const start = reduceMotion ? false : { opacity: 0, y: 24 };
  const visible = { opacity: 1, y: 0 };
  const viewport = { once: true, amount: 0.2 } as const;

  return (
    <section id="clubes" aria-labelledby="clubes-title" className="scroll-mt-24 bg-white py-10 sm:py-14">
      <div className="mx-auto grid max-w-[1280px] items-center gap-6 px-5 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-10 lg:px-10">
        <motion.div
          initial={reduceMotion ? false : { opacity: 0, x: -24, scale: 0.97 }}
          whileInView={{ opacity: 1, x: 0, scale: 1 }}
          viewport={viewport}
          transition={{ duration: 0.65, ease: "easeOut" }}
          className="relative"
        >
          <Image
            src="/images/folhaagenda-clubes.png"
            alt="Cliente usando o celular para acompanhar benefícios e pagamentos de um clube de assinatura"
            width={1536}
            height={1024}
            sizes="(min-width: 1024px) 48vw, 100vw"
            className="h-auto w-full"
            style={{ maskImage: "radial-gradient(ellipse 78% 76% at center, black 64%, transparent 100%)" }}
          />
        </motion.div>

        <div>
          <motion.div initial={start} whileInView={visible} viewport={viewport} transition={{ duration: 0.55, ease: "easeOut" }}>
            <h2 id="clubes-title" className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl xl:text-[2.7rem]">
              Organize planos e benefícios para clientes recorrentes.
            </h2>
            <p className="mt-3 text-base leading-7 text-muted">
              Crie clubes, defina benefícios e acompanhe assinaturas e créditos em todos os planos. O Essencial permite 1 clube; os demais limites variam por plano. Para receber pagamentos online, configure a cobrança disponível no painel.
            </p>
          </motion.div>

          <div className="mt-6 grid gap-x-5 gap-y-4 sm:grid-cols-2">
            {highlights.map(({ icon: Icon, title, description }, index) => (
              <motion.div
                key={title}
                initial={start}
                whileInView={visible}
                viewport={viewport}
                transition={{ duration: 0.5, delay: reduceMotion ? 0 : index * 0.07, ease: "easeOut" }}
                className="flex gap-3"
              >
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-brand-ink" aria-hidden="true" />
                <div><h3 className="font-extrabold text-ink">{title}</h3><p className="mt-1 text-sm leading-5 text-muted">{description}</p></div>
              </motion.div>
            ))}
          </div>

          <motion.div initial={start} whileInView={visible} viewport={viewport} transition={{ duration: 0.55, delay: reduceMotion ? 0 : 0.2, ease: "easeOut" }}>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href="/clubes-para-negocios" className="inline-flex min-h-12 items-center gap-2 rounded-full bg-brand px-6 py-3 text-sm font-extrabold text-white shadow-brand transition hover:bg-brand-dark">
                Conhecer clubes para o meu negócio <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/cadastro?plano=profissional" className="inline-flex min-h-12 items-center gap-2 rounded-full border border-black/10 bg-white px-6 py-3 text-sm font-extrabold text-ink transition hover:bg-brand-soft hover:border-brand/30">
                Testar Profissional por 14 dias
              </Link>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
