"use client";

import { Save } from "lucide-react";

type FloatingSaveButtonProps = {
  label?: string;
  onClick?: () => void;
  form?: string;
  disabled?: boolean;
  loading?: boolean;
  type?: "button" | "submit";
  dirty?: boolean;
};

export function FloatingSaveButton({
  label = "Salvar alterações",
  onClick,
  form,
  disabled = false,
  loading = false,
  type = "button",
  dirty,
}: FloatingSaveButtonProps) {
  return (
    <button
      type={type}
      form={form}
      onClick={onClick}
      disabled={disabled || loading}
      aria-busy={loading}
      data-dirty={dirty}
      className="fixed bottom-20 right-4 z-[60] inline-flex min-h-12 items-center gap-2 rounded-full bg-brand px-5 py-3 text-sm font-bold text-ink shadow-brand-lg transition hover:bg-brand-dark disabled:cursor-wait disabled:opacity-60 lg:bottom-5 lg:right-5"
    >
      <Save className="h-4 w-4" />
      {loading ? "Salvando…" : dirty === undefined ? label : dirty ? label : "Tudo salvo"}
    </button>
  );
}
