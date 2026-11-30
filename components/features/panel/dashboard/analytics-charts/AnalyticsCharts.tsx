"use client";

import dynamic from "next/dynamic";
import type { ApexOptions } from "apexcharts";
import { formatBRL } from "@/lib/utils";

type PeriodPoint = { label: string; date: string; count: number };
type ServiceMetric = { name: string; count: number; revenueCents: number };
type ProfessionalMetric = { id: string; name: string; grossRevenueCents: number };

const Chart = dynamic(() => import("react-apexcharts"), {
  ssr: false,
  loading: () => <div className="h-[250px] animate-pulse rounded-xl bg-canvas" aria-hidden="true" />,
});

const chartBase: ApexOptions = {
  chart: {
    toolbar: { show: false },
    zoom: { enabled: false },
    animations: { enabled: true, speed: 350 },
    fontFamily: "inherit",
    foreColor: "#64748b",
    parentHeightOffset: 0,
  },
  dataLabels: { enabled: false },
  grid: { borderColor: "#e8edf0", strokeDashArray: 4, padding: { left: 8, right: 12 } },
  tooltip: { theme: "light" },
};

function EmptyChart({ children }: { children: string }) {
  return <div className="grid h-[250px] place-items-center rounded-xl bg-canvas/70 px-5 text-center text-sm text-muted">{children}</div>;
}

function ChartCard({ title, description, children, className = "" }: {
  title: string;
  description: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section aria-label={title} className={`min-w-0 rounded-2xl border border-line bg-white p-4 sm:p-5 ${className}`}>
      <div className="mb-3">
        <h2 className="font-semibold text-ink">{title}</h2>
        <p className="mt-1 text-xs text-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}

export function AnalyticsCharts({
  periodSeries,
  services,
  professionals,
}: {
  periodSeries: PeriodPoint[];
  services: ServiceMetric[];
  professionals: ProfessionalMetric[];
}) {
  const totalAppointments = periodSeries.reduce((total, point) => total + point.count, 0);
  const serviceData = services.filter((service) => service.count > 0).slice(0, 6);
  const professionalData = professionals
    .filter((professional) => professional.grossRevenueCents > 0)
    .sort((a, b) => b.grossRevenueCents - a.grossRevenueCents)
    .slice(0, 6);

  const periodOptions: ApexOptions = {
    ...chartBase,
    chart: { ...chartBase.chart, type: "area" },
    colors: ["#0DB88D"],
    stroke: { curve: "smooth", width: 3, lineCap: "round" },
    fill: {
      type: "gradient",
      gradient: { shadeIntensity: 0.4, opacityFrom: 0.32, opacityTo: 0.02, stops: [0, 90, 100] },
    },
    markers: { size: 0, hover: { size: 5, sizeOffset: 3 } },
    xaxis: {
      categories: periodSeries.map((point) => point.label),
      axisBorder: { show: false },
      axisTicks: { show: false },
      labels: { rotate: -35, rotateAlways: false, hideOverlappingLabels: true, trim: true, style: { fontSize: "10px" } },
      tooltip: { enabled: false },
    },
    yaxis: {
      min: 0,
      forceNiceScale: true,
      decimalsInFloat: 0,
      labels: { formatter: (value) => String(Math.round(value)), style: { fontSize: "11px" } },
    },
    tooltip: { ...chartBase.tooltip, x: { show: true }, y: { formatter: (value) => `${value} agendamento${value === 1 ? "" : "s"}` } },
  };

  const serviceOptions: ApexOptions = {
    ...chartBase,
    chart: { ...chartBase.chart, type: "bar" },
    colors: ["#0DB88D"],
    plotOptions: { bar: { horizontal: true, borderRadius: 5, borderRadiusApplication: "end", barHeight: "56%" } },
    xaxis: {
      categories: serviceData.map((service) => service.name),
      min: 0,
      labels: { formatter: (value) => String(Math.round(Number(value))), style: { fontSize: "10px" } },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: { labels: { maxWidth: 130, style: { fontSize: "11px" } } },
    tooltip: {
      ...chartBase.tooltip,
      y: { formatter: (value, options) => {
        const dataPointIndex = options?.dataPointIndex ?? -1;
        const service = serviceData[dataPointIndex];
        return `${value} agendamento${value === 1 ? "" : "s"} · ${formatBRL(service?.revenueCents || 0)} concluídos`;
      } },
    },
  };

  const professionalOptions: ApexOptions = {
    ...chartBase,
    chart: { ...chartBase.chart, type: "bar" },
    colors: ["#087F66"],
    plotOptions: { bar: { horizontal: true, borderRadius: 5, borderRadiusApplication: "end", barHeight: "56%" } },
    xaxis: {
      categories: professionalData.map((professional) => professional.name),
      min: 0,
      labels: { formatter: (value) => {
        const cents = Number(value);
        return cents >= 100000 ? `R$ ${(cents / 100000).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil` : `R$ ${(cents / 100).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
      }, style: { fontSize: "10px" } },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: { labels: { maxWidth: 130, style: { fontSize: "11px" } } },
    tooltip: { ...chartBase.tooltip, y: { formatter: (value) => formatBRL(value) } },
  };

  return (
    <div className="mt-3 grid min-w-0 gap-3 sm:gap-4 xl:grid-cols-2">
      <ChartCard title="Agendamentos no período" description="Confirmados e concluídos por dia, conforme os filtros aplicados." className="xl:col-span-2">
        {totalAppointments === 0 ? <EmptyChart>Sem agendamentos neste período.</EmptyChart> : (
          <div role="img" aria-label={`Gráfico de área com ${totalAppointments} agendamentos no período, distribuídos por dia`}>
            <Chart type="area" height={250} options={periodOptions} series={[{ name: "Agendamentos", data: periodSeries.map((point) => point.count) }]} />
          </div>
        )}
        <p className="mt-2 text-xs text-muted">Total no período: <strong className="text-ink">{totalAppointments}</strong><span className="hidden sm:inline"> · série limitada aos últimos 30 dias do filtro</span></p>
      </ChartCard>

      <ChartCard title="Serviços mais procurados" description="Agendamentos por serviço no período filtrado.">
        {serviceData.length === 0 ? <EmptyChart>Sem serviços com agendamentos neste período.</EmptyChart> : (
          <div role="img" aria-label="Gráfico de barras horizontais com os seis serviços mais procurados">
            <Chart type="bar" height={Math.max(210, serviceData.length * 42)} options={serviceOptions} series={[{ name: "Agendamentos", data: serviceData.map((service) => service.count) }]} />
          </div>
        )}
      </ChartCard>

      <ChartCard title="Valor concluído por profissional" description="Valor estimado dos atendimentos concluídos no período.">
        {professionalData.length === 0 ? <EmptyChart>Sem atendimentos concluídos com valor neste período.</EmptyChart> : (
          <div role="img" aria-label="Gráfico de barras horizontais com valor de atendimentos concluídos por profissional">
            <Chart type="bar" height={Math.max(210, professionalData.length * 42)} options={professionalOptions} series={[{ name: "Valor concluído", data: professionalData.map((professional) => professional.grossRevenueCents) }]} />
          </div>
        )}
      </ChartCard>
    </div>
  );
}
