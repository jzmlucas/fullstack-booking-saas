"use client";

import { usePanelPath } from "@/lib/panel-client";
import Link from "next/link";
import type { ReactNode } from "react";

type PaymentStatusProps = {
  icon: ReactNode;
  title: string;
  description: string;
  actionLabel: string;
};

export function PaymentStatus({ icon, title, description, actionLabel }: PaymentStatusProps) {
  const panelPath = usePanelPath();

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl items-center px-4 py-10">
      <section className="w-full rounded-3xl border border-line bg-white p-8 text-center shadow-sm">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-soft text-brand-ink">
          {icon}
        </div>
        <h1 className="mt-5 text-2xl font-bold text-ink">{title}</h1>
        <p className="mt-3 text-sm leading-6 text-muted">{description}</p>
        <Link
          href={panelPath("/painel/plano")}
          className="mt-6 inline-flex rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-ink shadow-brand"
        >
          {actionLabel}
        </Link>
      </section>
    </main>
  );
}
