"use client";

import { useEffect, useRef, type ReactNode } from "react";

type RevealVariant = "fade-up" | "fade-left" | "fade-right" | "scale-in" | "blur-in";

const revealFrames: Record<RevealVariant, Keyframe[]> = {
  "fade-up": [{ opacity: 0, transform: "translateY(var(--reveal-distance, 20px))" }, { opacity: 1, transform: "translateY(0)" }],
  "fade-left": [{ opacity: 0, transform: "translateX(24px)" }, { opacity: 1, transform: "translateX(0)" }],
  "fade-right": [{ opacity: 0, transform: "translateX(-24px)" }, { opacity: 1, transform: "translateX(0)" }],
  "scale-in": [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "scale(1)" }],
  "blur-in": [{ opacity: 0, filter: "blur(6px)" }, { opacity: 1, filter: "blur(0)" }],
};

export function ScrollReveal({
  children,
  className = "",
  variant = "fade-up",
  stagger = false,
}: {
  children: ReactNode;
  className?: string;
  variant?: RevealVariant;
  stagger?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!element || !("IntersectionObserver" in window) || preference.matches) return;

    let animations: Animation[] = [];
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      if (!preference.matches && !element.contains(document.activeElement)) {
        const desktop = window.matchMedia("(min-width: 1024px)").matches;
        const targets = stagger && element.children.length > 1 ? Array.from(element.children) : [element];
        animations = targets.map((target, index) => target.animate(
          revealFrames[variant],
          {
            duration: desktop ? 650 : 520,
            delay: stagger ? index * (desktop ? 75 : 55) : 0,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          },
        ));
      }
      observer.unobserve(element);
    }, { threshold: 0, rootMargin: "0px 0px -24px 0px" });

    const stopMotion = () => {
      if (preference.matches) {
        animations.forEach((animation) => animation.cancel());
        observer.disconnect();
      }
    };
    const showFocusedContent = () => animations.forEach((animation) => animation.cancel());
    observer.observe(element);
    preference.addEventListener("change", stopMotion);
    element.addEventListener("focusin", showFocusedContent);
    return () => {
      animations.forEach((animation) => animation.cancel());
      observer.disconnect();
      preference.removeEventListener("change", stopMotion);
      element.removeEventListener("focusin", showFocusedContent);
    };
  }, [stagger, variant]);

  return <div ref={ref} className={className}>{children}</div>;
}
