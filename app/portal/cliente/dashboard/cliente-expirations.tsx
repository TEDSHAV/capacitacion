"use client";

import { useMemo, useState } from "react";
import {
  CalendarClock,
  AlertTriangle,
  Clock,
  CheckCircle2,
  MessageCircle,
  Mail,
  Award,
  IdCard,
  MapPin,
  Lock,
  ArrowRight,
  CalendarDays,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import type {
  ClienteExpirationSummary,
  ClienteExpirationGroup,
  ExpirationBucket,
} from "@/types";

const CONTACT_EMAIL = "mercadeo@shadevenezuela.com.ve";
const CONTACT_WHATSAPP = "584122195393";

interface ClienteExpirationsProps {
  expirations: ClienteExpirationSummary;
  empresaNombre: string;
  userDisplayName?: string;
}

const BUCKET_META: Record<
  ExpirationBucket,
  {
    label: string;
    shortLabel: string;
    description: string;
    pillClass: string;
    cardActiveClass: string;
    dotClass: string;
  }
> = {
  expired_recent: {
    label: "Vencidos recientemente",
    shortLabel: "Vencidos (90d)",
    description: "Últimos 90 días",
    pillClass: "bg-rose-50 text-rose-700 border-rose-200",
    cardActiveClass: "border-rose-400 ring-2 ring-rose-500/15 bg-rose-50/40",
    dotClass: "bg-rose-500",
  },
  urgent_30: {
    label: "Vencimiento inmediato",
    shortLabel: "≤ 30 días",
    description: "Próximos 30 días",
    pillClass: "bg-orange-50 text-orange-700 border-orange-200",
    cardActiveClass: "border-orange-400 ring-2 ring-orange-500/15 bg-orange-50/40",
    dotClass: "bg-orange-500",
  },
  soon_60: {
    label: "Próximo vencimiento",
    shortLabel: "31–60 días",
    description: "Entre 31 y 60 días",
    pillClass: "bg-amber-50 text-amber-800 border-amber-200",
    cardActiveClass: "border-amber-400 ring-2 ring-amber-500/15 bg-amber-50/40",
    dotClass: "bg-amber-500",
  },
  upcoming_90: {
    label: "Planificación",
    shortLabel: "61–90 días",
    description: "Entre 61 y 90 días",
    pillClass: "bg-sky-50 text-sky-700 border-sky-200",
    cardActiveClass: "border-sky-400 ring-2 ring-sky-500/15 bg-sky-50/40",
    dotClass: "bg-sky-500",
  },
};

function buildRenewalMessage(
  empresaNombre: string,
  userDisplayName: string | undefined,
  group?: ClienteExpirationGroup,
  summary?: ClienteExpirationSummary,
): { subject: string; body: string } {
  const sender = userDisplayName ? `${userDisplayName} (${empresaNombre})` : empresaNombre;

  if (group) {
    const docs: string[] = [];
    if (group.certificadosCount > 0) {
      docs.push(
        `${group.certificadosCount} ${group.certificadosCount === 1 ? "certificado" : "certificados"}`,
      );
    }
    if (group.carnetsCount > 0) {
      docs.push(
        `${group.carnetsCount} ${group.carnetsCount === 1 ? "carnet PVC" : "carnets PVC"}`,
      );
    }
    const statusText =
      group.bucket === "expired_recent"
        ? `vencidos en ${group.monthLabel}`
        : `con vencimiento en ${group.monthLabel}`;
    const sedeText = group.sedeName ? ` (Sede: ${group.sedeName})` : "";
    const subject = `Solicitud de renovación — ${group.courseName} — ${empresaNombre}`;
    const body = `Hola, soy ${sender}. Desde el Portal de Clientes veo ${docs.join(" y ")} del curso "${group.courseName}"${sedeText} ${statusText}. Por favor, ¿me pueden facilitar el detalle del personal y la cotización para coordinar la renovación?`;
    return { subject, body };
  }

  const totalCerts = summary?.totalAttentionCerts || 0;
  const totalCarnets = summary?.totalAttentionCarnets || 0;
  const parts: string[] = [];
  if (totalCerts > 0) parts.push(`${totalCerts} certificado(s)`);
  if (totalCarnets > 0) parts.push(`${totalCarnets} carnet(s) PVC`);
  const subject = `Solicitud de listado de renovaciones — ${empresaNombre}`;
  const body = `Hola, soy ${sender}. Desde el Portal de Clientes observo ${parts.join(" y ") || "documentos"} vencidos recientemente o próximos a vencer en los próximos 90 días. Por favor, ¿podemos coordinar el detalle de participantes y la programación de renovaciones?`;
  return { subject, body };
}

function getWhatsAppUrl(text: string): string {
  return `https://wa.me/${CONTACT_WHATSAPP}?text=${encodeURIComponent(text)}`;
}

function getMailtoUrl(subject: string, body: string): string {
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function ClienteExpirations({
  expirations,
  empresaNombre,
  userDisplayName,
}: ClienteExpirationsProps) {
  const [selectedBucket, setSelectedBucket] = useState<ExpirationBucket | "all">("all");

  const filteredGroups = useMemo(() => {
    if (selectedBucket === "all") return expirations.groups;
    return expirations.groups.filter((g) => g.bucket === selectedBucket);
  }, [expirations.groups, selectedBucket]);

  const hasTimelineData = useMemo(
    () => expirations.monthlyTimeline.some((m) => m.certificados > 0 || m.carnets > 0),
    [expirations.monthlyTimeline],
  );

  const globalRenewal = buildRenewalMessage(
    empresaNombre,
    userDisplayName,
    undefined,
    expirations,
  );

  const bucketCards: {
    key: ExpirationBucket;
    certs: number;
    carnets: number;
  }[] = [
    {
      key: "expired_recent",
      certs: expirations.expiredRecent.certs,
      carnets: expirations.expiredRecent.carnets,
    },
    {
      key: "urgent_30",
      certs: expirations.urgent30.certs,
      carnets: expirations.urgent30.carnets,
    },
    {
      key: "soon_60",
      certs: expirations.soon60.certs,
      carnets: expirations.soon60.carnets,
    },
    {
      key: "upcoming_90",
      certs: expirations.upcoming90.certs,
      carnets: expirations.upcoming90.carnets,
    },
  ];

  const totalAttention =
    expirations.totalAttentionCerts + expirations.totalAttentionCarnets;

  return (
    <div className="space-y-6">
      {/* Top Executive Renewal Header + Global CTA */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700">
              <CalendarClock className="w-4 h-4" />
              <span>Radar de Vigencias y Renovaciones</span>
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-slate-900">
              Certificados y carnets próximos a vencer o vencidos recientemente
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              Resumen consolidado por capacitación y mes de vencimiento. Para conocer el detalle de participantes a renovar y recibir una propuesta actualizada, contacta directamente a tu ejecutivo de SHA de Venezuela.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href={getWhatsAppUrl(globalRenewal.body)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Solicitar Renovación por WhatsApp</span>
            </a>
            <a
              href={getMailtoUrl(globalRenewal.subject, globalRenewal.body)}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors"
            >
              <Mail className="w-4 h-4 text-slate-500" />
              <span>Solicitar por Correo</span>
            </a>
          </div>
        </div>

        {/* Privacy / Commercial Notice */}
        <div className="mt-4 pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
          <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>
            Por confidencialidad operativa, este panel muestra cantidades agrupadas por curso sin exponer nombres individuales.
          </span>
        </div>
      </div>

      {/* 4 Urgency Bucket Filter Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {bucketCards.map(({ key, certs, carnets }) => {
          const meta = BUCKET_META[key];
          const total = certs + carnets;
          const isActive = selectedBucket === key;

          return (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedBucket(isActive ? "all" : key)}
              className={`text-left rounded-2xl border p-4.5 transition-all cursor-pointer ${
                isActive
                  ? meta.cardActiveClass
                  : "bg-white border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-slate-300"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                  {meta.shortLabel}
                </span>
                <span className="text-[11px] text-slate-400">{meta.description}</span>
              </div>
              <p className="text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
                {total.toLocaleString("es-VE")}
              </p>
              <div className="mt-2 flex items-center gap-3 text-[11px] text-slate-500 font-mono tabular-nums">
                <span>{certs} cert.</span>
                <span className="text-slate-300">•</span>
                <span>{carnets} carnets</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* 6-Month Forward Projection Chart (Anonymized Volume) */}
      {hasTimelineData && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Proyección de Vencimientos (Próximos 6 meses)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Volumen mensual estimado de certificados y carnets a renovar
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />
                Certificados
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-sky-500" />
                Carnets PVC
              </span>
            </div>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={expirations.monthlyTimeline}
                margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                barGap={4}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis
                  dataKey="monthLabel"
                  tick={{ fill: "#64748b", fontSize: 12 }}
                  axisLine={{ stroke: "#e2e8f0" }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: "#64748b", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "#f1f5f9" }}
                  contentStyle={{
                    backgroundColor: "#ffffff",
                    borderColor: "#e2e8f0",
                    borderRadius: "12px",
                    boxShadow: "0 8px 24px rgba(15,23,42,0.08)",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  dataKey="certificados"
                  name="Certificados"
                  fill="#10b981"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="carnets"
                  name="Carnets PVC"
                  fill="#0ea5e9"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Grouped Course Renewal Table/Cards */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-slate-400" />
            <span>
              Detalle por Capacitación ({filteredGroups.length}{" "}
              {filteredGroups.length === 1 ? "grupo" : "grupos"})
            </span>
          </h3>
          {selectedBucket !== "all" && (
            <button
              type="button"
              onClick={() => setSelectedBucket("all")}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
            >
              Mostrar todos los períodos
            </button>
          )}
        </div>

        {totalAttention === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 py-14 px-6 text-center">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-3.5">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h4 className="text-base font-semibold text-slate-900">
              Todas tus vigencias están al día
            </h4>
            <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-md mx-auto">
              No se registran certificados ni carnets vencidos en los últimos 90 días ni próximos a vencer en los siguientes 90 días.
            </p>
          </div>
        ) : filteredGroups.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 py-12 px-6 text-center">
            <Clock className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
            <p className="text-sm text-slate-500">
              No hay documentos en este rango de vencimiento.
            </p>
          </div>
        ) : (
          <div className="grid gap-3">
            {filteredGroups.map((group) => {
              const meta = BUCKET_META[group.bucket];
              const renewalMsg = buildRenewalMessage(
                empresaNombre,
                userDisplayName,
                group,
              );
              const urgencyLabel =
                group.earliestDaysRemaining < 0
                  ? `Vencido hace ${Math.abs(group.earliestDaysRemaining)} d`
                  : group.earliestDaysRemaining === 0
                    ? "Vence hoy"
                    : `Desde en ${group.earliestDaysRemaining} d`;

              return (
                <div
                  key={group.id}
                  className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-slate-300 p-5 transition-all"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${meta.pillClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                          {meta.shortLabel}
                        </span>
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700 font-mono">
                          {group.monthLabel}
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono">
                          {urgencyLabel}
                        </span>
                      </div>

                      <h4 className="text-base font-semibold text-slate-900 tracking-tight">
                        {group.courseName}
                      </h4>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                        {group.certificadosCount > 0 && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50/70 text-emerald-800 border border-emerald-200/60 font-medium font-mono tabular-nums">
                            <Award className="w-3.5 h-3.5 text-emerald-600" />
                            {group.certificadosCount}{" "}
                            {group.certificadosCount === 1
                              ? "certificado"
                              : "certificados"}
                          </span>
                        )}
                        {group.carnetsCount > 0 && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50/70 text-sky-800 border border-sky-200/60 font-medium font-mono tabular-nums">
                            <IdCard className="w-3.5 h-3.5 text-sky-600" />
                            {group.carnetsCount}{" "}
                            {group.carnetsCount === 1 ? "carnet PVC" : "carnets PVC"}
                          </span>
                        )}
                        {group.sedeName && (
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <MapPin className="w-3.5 h-3.5 text-slate-400" />
                            {group.sedeName}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <a
                        href={getWhatsAppUrl(renewalMsg.body)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors flex-1 sm:flex-initial"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Renovar (WhatsApp)</span>
                      </a>
                      <a
                        href={getMailtoUrl(renewalMsg.subject, renewalMsg.body)}
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors flex-1 sm:flex-initial"
                      >
                        <Mail className="w-3.5 h-3.5 text-slate-500" />
                        <span>Correo</span>
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Compact light architectural spotlight strip displayed inside the
 * Certificados y Carnets view when urgent/expired credentials exist.
 */
export function ClienteExpirationsSpotlight({
  expirations,
  onOpenExpirations,
}: {
  expirations: ClienteExpirationSummary;
  onOpenExpirations: () => void;
}) {
  const expiredTotal =
    expirations.expiredRecent.certs + expirations.expiredRecent.carnets;
  const urgentTotal =
    expirations.urgent30.certs + expirations.urgent30.carnets;
  const totalAttention =
    expirations.totalAttentionCerts + expirations.totalAttentionCarnets;

  if (totalAttention === 0) return null;

  const isUrgent = expiredTotal > 0 || urgentTotal > 0;

  return (
    <div
      className={`rounded-2xl border px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
        isUrgent
          ? "bg-rose-50/50 border-rose-200/80"
          : "bg-amber-50/50 border-amber-200/80"
      }`}
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div
          className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
            isUrgent
              ? "bg-white border-rose-200 text-rose-600"
              : "bg-white border-amber-200 text-amber-600"
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-semibold text-slate-900">
            {expiredTotal > 0
              ? `Tienes ${expiredTotal} documento(s) vencido(s) recientemente y ${totalAttention - expiredTotal} próximo(s) a vencer`
              : `Tienes ${totalAttention} documento(s) próximo(s) a vencer en los siguientes 90 días`}
          </p>
          <p className="text-xs text-slate-600 mt-0.5">
            Revisa el resumen por curso y coordina la renovación con tu ejecutivo comercial.
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onOpenExpirations}
        className={`inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
          isUrgent
            ? "bg-rose-600 hover:bg-rose-700 text-white"
            : "bg-amber-600 hover:bg-amber-700 text-white"
        }`}
      >
        <span>Ver Renovaciones</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
