export default function PainelLoading() {
  return (
    <div className="rounded-3xl border border-line bg-white p-8" aria-busy="true" aria-live="polite">
      <div className="h-5 w-40 animate-pulse rounded bg-slate-100" />
      <div className="mt-3 h-4 w-64 animate-pulse rounded bg-slate-100" />
      <div className="mt-8 h-48 animate-pulse rounded-2xl bg-slate-50" />
    </div>
  );
}
