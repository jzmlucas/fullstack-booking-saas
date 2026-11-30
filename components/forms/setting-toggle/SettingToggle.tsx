import { SwitchControl } from "@/components/forms/switch-control";
import { Lock } from "lucide-react";

type SettingToggleProps = {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  lockedLabel?: string;
  onChange: (value: boolean) => void;
};

export function SettingToggle({
  label,
  description,
  checked,
  disabled,
  lockedLabel,
  onChange,
}: SettingToggleProps) {
  return (
    <div className={`flex items-center justify-between gap-4 rounded-2xl border p-4 ${disabled ? "border-line bg-slate-50/80" : "border-line bg-white"}`}>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className={`text-sm font-bold ${disabled ? "text-muted" : "text-ink"}`}>{label}</p>
          {disabled && <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-muted"><Lock className="h-2.5 w-2.5" /> {lockedLabel || "Bloqueado pelo plano"}</span>}
        </div>
        <p className="mt-1 max-w-xl text-xs leading-5 text-muted">{description}</p>
      </div>
      <SwitchControl checked={checked} disabled={disabled} ariaLabel={label} onChange={onChange} />
    </div>
  );
}
