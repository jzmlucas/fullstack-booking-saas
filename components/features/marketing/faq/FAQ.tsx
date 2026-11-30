"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { landingFaqItems } from "./faq-data";

export function FAQ() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="landing-section bg-[#FBFDFC] py-16 sm:py-24" aria-labelledby="faq-title">
      <div className="mx-auto grid max-w-[1240px] gap-8 px-4 sm:px-8 lg:grid-cols-[.72fr_1.28fr] lg:gap-16 lg:px-10">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <h2 id="faq-title" className="landing-heading">Perguntas diretas. Respostas claras.</h2>
          <p className="landing-lead mt-4">Veja como funcionam a agenda, os lembretes, os clubes e o período de teste.</p>
          <Link href="/precos#planos" className="landing-text-link mt-5">Consultar planos <span aria-hidden="true">→</span></Link>
        </div>

        <div className="space-y-2.5">
          {landingFaqItems.map(([question, answer], index) => {
            const expanded = open === index;
            const answerId = `landing-faq-answer-${index}`;
            return <article key={question} className={`overflow-hidden rounded-2xl border bg-white transition-colors ${expanded ? "border-brand/35" : "border-line hover:border-brand/25"}`}>
              <h3>
                <button type="button" aria-expanded={expanded} aria-controls={answerId} onClick={() => setOpen(expanded ? null : index)} className="flex w-full items-center justify-between gap-3 px-4 py-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-brand-dark sm:gap-5 sm:px-5 sm:py-[18px]">
                  <span className="min-w-0 text-xs font-extrabold leading-5 text-ink sm:text-sm">{question}</span>
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition-colors ${expanded ? "bg-brand-dark text-white" : "bg-brand-soft text-brand-ink"}`}><ChevronDown className={`h-4 w-4 transition-transform ${expanded ? "rotate-180" : ""}`} /></span>
                </button>
              </h3>
              <div id={answerId} hidden={!expanded}>
                <p className="max-w-[68ch] px-4 pb-4 text-xs leading-6 text-muted sm:px-5 sm:pb-5 sm:text-sm">{answer}</p>
              </div>
            </article>;
          })}
        </div>
      </div>
    </section>
  );
}
