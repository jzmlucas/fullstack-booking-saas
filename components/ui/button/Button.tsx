import React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger" | "outline" | "ghost";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  className,
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  ...props
}) => {
  const baseStyles =
    "inline-flex items-center justify-center font-semibold rounded-xl transition duration-150 focus:outline-none focus:ring-4 focus:ring-brand/15 disabled:opacity-50 disabled:cursor-not-allowed";

  const sizeStyles = {
    sm: "px-3 py-1.5 text-xs min-h-10",
    md: "px-4 py-2.5 text-sm min-h-11",
    lg: "px-6 py-3.5 text-base min-h-12",
  };

  const variantStyles = {
    primary: "bg-brand text-ink shadow-brand",
    secondary:
      "border border-line bg-white text-ink hover:border-brand/30 hover:bg-brand-soft",
    danger: "bg-danger hover:bg-red-600 text-white",
    outline: "bg-transparent hover:bg-brand-soft text-brand-ink border border-brand/30",
    ghost: "bg-transparent hover:bg-slate-100 text-muted hover:text-ink",
  };

  return (
    <button
      className={cn(baseStyles, sizeStyles[size], variantStyles[variant], className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? (
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
          <span>{children}</span>
        </span>
      ) : (
        children
      )}
    </button>
  );
};
