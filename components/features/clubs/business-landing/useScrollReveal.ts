"use client";

import { useEffect, RefObject } from "react";

interface ScrollRevealOptions {
  revealClass: string;
  isVisibleClass: string;
}

export function useScrollReveal(
  containerRef: RefObject<HTMLElement | null>,
  progressBarRef: RefObject<HTMLDivElement | null>,
  options: ScrollRevealOptions
) {
  useEffect(() => {
    if (typeof window === "undefined") return;

    // Check prefers-reduced-motion
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    const container = containerRef.current;
    if (!container) return;

    // 1. Reading Progress Bar (transform: scaleX)
    const progressBar = progressBarRef.current;
    let ticking = false;

    const updateProgress = () => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = docHeight > 0 ? Math.min(1, Math.max(0, scrollTop / docHeight)) : 0;
      if (progressBar) {
        progressBar.style.transform = `scaleX(${progress})`;
      }
      ticking = false;
    };

    const onScroll = () => {
      if (!ticking) {
        requestAnimationFrame(updateProgress);
        ticking = true;
      }
    };

    if (progressBar) {
      window.addEventListener("scroll", onScroll, { passive: true });
      updateProgress();
    }

    // 2. IntersectionObserver for Reveal Animations
    const elements = container.querySelectorAll<HTMLElement>("[data-reveal]");
    if (elements.length === 0) {
      return () => {
        if (progressBar) window.removeEventListener("scroll", onScroll);
      };
    }

    // Prepare elements by adding initial reveal class and stagger delay
    elements.forEach((el) => {
      el.classList.add(options.revealClass);
      const delay = el.dataset.delay;
      if (delay) {
        el.style.transitionDelay = `${delay}ms`;
      }
    });

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const el = entry.target as HTMLElement;
            el.classList.add(options.isVisibleClass);

            // Clean up will-change after transition finishes
            const onTransitionEnd = (e: TransitionEvent) => {
              if (e.target === el && (e.propertyName === "transform" || e.propertyName === "opacity")) {
                el.style.willChange = "auto";
                el.removeEventListener("transitionend", onTransitionEnd);
              }
            };
            el.addEventListener("transitionend", onTransitionEnd);

            // Unobserve to free resources
            observer.unobserve(el);
          }
        });
      },
      {
        rootMargin: "0px 0px -40px 0px",
        threshold: 0.1,
      }
    );

    elements.forEach((el) => observer.observe(el));

    return () => {
      if (progressBar) window.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [containerRef, progressBarRef, options.revealClass, options.isVisibleClass]);
}
