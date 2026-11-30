type MetricCardProps = {
  label: string;
  value: string;
  hint: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
};

export function MetricCard({ label, value, hint, icon: Icon }: MetricCardProps) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4 sm:p-5">
      <div className="flex items-start justify-between">
        <div className="text-sm font-medium text-muted">{label}</div>
        <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand-ink">
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </div>
      </div>
      <div className="mt-3 text-xl font-bold tracking-tight text-ink sm:mt-4 sm:text-2xl">{value}</div>
      <div className="mt-2 text-xs text-muted">{hint}</div>
    </div>
  );
}
