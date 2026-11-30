"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function FloatingCta() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const updateVisibility = () => {
      const finalCta = document.getElementById("final-cta");
      const finalCtaVisible = finalCta
        ? finalCta.getBoundingClientRect().top < window.innerHeight * 0.85 && finalCta.getBoundingClientRect().bottom > 0
        : false;
      setVisible(window.innerWidth >= 768 && window.scrollY > window.innerHeight * 0.75 && !finalCtaVisible);
    };

    updateVisibility();
    window.addEventListener("scroll", updateVisibility, { passive: true });
    window.addEventListener("resize", updateVisibility);
    return () => {
      window.removeEventListener("scroll", updateVisibility);
      window.removeEventListener("resize", updateVisibility);
    };
  }, []);

  if (!visible) return null;

  return (
    <div className="landing-sticky-cta safe-bottom border-t border-white/15 bg-brand-dark/95 px-4 py-3 text-white shadow-[0_-8px_30px_rgba(0,0,0,.12)] backdrop-blur-xl sm:px-6">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
        <p className="hidden text-sm font-semibold sm:block">14 dias para testar. Só continue se fizer sentido. Sem cartão.</p>
        <Link
          href="/cadastro"
          className="mx-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-white px-5 text-xs font-extrabold text-brand-ink transition hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:mx-0 sm:px-6 sm:text-sm"
        >
          Testar grátis por 14 dias <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
