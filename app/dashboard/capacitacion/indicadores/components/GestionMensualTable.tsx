"use client";

import type { GestionMesIndicadores, GestionMensualResponse, IndicadorOsiItem } from "@/types";
import { isMesTracked } from "@/lib/indicadores-cutoff";

const MESES_FULL = [
  "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
  "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE",
];

interface Props {
  data: GestionMensualResponse;
  /** "YYYY-MM" of the highlighted column. */
  selectedMes: string;
  onSelectMes: (mes: string) => void;
  onSelectDetail?: (info: {
    title: string;
    periodLabel: string;
    items: IndicadorOsiItem[];
    metricKey: string;
  }) => void;
}

type RowDef = {
  key: string;
  label: string;
  get: (m: GestionMesIndicadores) => number;
  /** Renders indented and muted — a breakdown of the row above it. */
  sub?: boolean;
  /** Draws a thicker top border, opening a new block of indicators. */
  groupStart?: boolean;
  /** Footnote marker appended to the label. */
  note?: string;
};

const ROWS: RowDef[] = [
  {
    key: "recibidas",
    label: "OSIs recibidas en el mes",
    get: (m) => m.osisRecibidas,
    note: "1",
  },
  {
    key: "ejecutadasMes",
    label: "OSIs ejecutadas en el mes",
    get: (m) => m.osisEjecutadasMes,
    note: "2",
  },
  {
    key: "arrastradas",
    label: "OSIs pendientes del mes anterior",
    get: (m) => m.osisArrastradas,
    note: "3",
  },
  {
    key: "pendientesProximosMeses",
    label: "OSIs pendientes para próximos meses",
    get: (m) => m.osisPendientesProximosMeses,
    note: "4",
  },
  {
    key: "participantesPlanificados",
    label: "Participantes estimados (SOLPED/OSI)",
    get: (m) => m.participantesPlanificados,
    groupStart: true,
    note: "5",
  },
  {
    key: "participantesLista",
    label: "Participantes certificados",
    get: (m) => m.participantesLista,
  },
  {
    key: "pvc",
    label: "Carnets PVC de los cursos del mes",
    get: (m) => m.pvc,
  },
];

export default function GestionMensualTable({
  data,
  selectedMes,
  onSelectMes,
  onSelectDetail,
}: Props) {
  return (
    <div className="bg-white rounded-xl border border-gray-200">
      <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">
            Matriz mensual · {data.year}
          </h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Clic en un mes para ver sus tarjetas arriba · Clic en cualquier número para ver el detalle de la OSI
          </p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-gray-50">
              <th className="sticky left-0 z-10 bg-gray-50 text-left px-4 py-2.5 text-xs font-semibold text-gray-500 uppercase tracking-wide min-w-[240px]">
                Indicador
              </th>
              {data.meses.map((m) => {
                const active = m.mes === selectedMes;
                return (
                  <th key={m.mes} className="px-1 py-1.5">
                    <button
                      onClick={() => onSelectMes(m.mes)}
                      className={`w-full px-2 py-1 rounded-md text-xs font-semibold transition-colors ${
                        active
                          ? "bg-sky-600 text-white"
                          : "text-gray-500 hover:bg-gray-200"
                      }`}
                    >
                      {m.label}
                    </button>
                  </th>
                );
              })}
              <th className="px-4 py-2.5 text-right text-xs font-semibold text-gray-700 uppercase tracking-wide border-l border-gray-200">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr
                key={row.key}
                className={`border-t ${
                  row.groupStart ? "border-gray-300" : "border-gray-100"
                }`}
              >
                <th
                  scope="row"
                  className={`sticky left-0 z-10 bg-white text-left px-4 py-2 font-medium ${
                    row.sub
                      ? "pl-8 text-xs text-gray-500 font-normal"
                      : "text-gray-700"
                  }`}
                >
                  {row.sub && <span className="text-gray-300 mr-1.5">↳</span>}
                  {row.label}
                  {row.note && (
                    <sup className="text-gray-400 ml-0.5">{row.note}</sup>
                  )}
                </th>
                {data.meses.map((m) => {
                  const value = row.get(m);
                  const active = m.mes === selectedMes;
                  const cellKey = `${row.key}_${m.mes}`;
                  const items = data.metricOsis?.[cellKey] ?? [];
                  const isClickable = value > 0 && items.length > 0 && Boolean(onSelectDetail);

                  return (
                    <td
                      key={m.mes}
                      className={`px-1 py-1.5 text-center tabular-nums ${
                        active ? "bg-sky-50 font-semibold text-gray-900" : ""
                      } ${value === 0 ? "text-gray-300" : "text-gray-700"}`}
                    >
                      {isClickable ? (
                        <button
                          type="button"
                          onClick={() =>
                            onSelectDetail?.({
                              title: row.label,
                              periodLabel: `${m.label} ${data.year}`,
                              items,
                              metricKey: row.key,
                            })
                          }
                          className="w-full py-0.5 px-1 rounded hover:bg-sky-100 text-sky-700 hover:text-sky-900 font-semibold underline decoration-dotted underline-offset-2 transition-colors cursor-pointer"
                          title={`Ver ${items.length} OSI asociadas a este valor`}
                        >
                          {value}
                        </button>
                      ) : (
                        <span className="py-0.5 px-1 block">{value}</span>
                      )}
                    </td>
                  );
                })}
                {(() => {
                  const totalValue = row.get(data.total);
                  const totalKey = `${row.key}_total`;
                  const totalItems = data.metricOsis?.[totalKey] ?? [];
                  const isTotalClickable =
                    totalValue > 0 && totalItems.length > 0 && Boolean(onSelectDetail);

                  return (
                    <td className="px-2 py-1.5 text-right tabular-nums font-semibold text-gray-900 border-l border-gray-200">
                      {isTotalClickable ? (
                        <button
                          type="button"
                          onClick={() =>
                            onSelectDetail?.({
                              title: row.label,
                              periodLabel: `Total Anual ${data.year}`,
                              items: totalItems,
                              metricKey: row.key,
                            })
                          }
                          className="py-0.5 px-1.5 rounded hover:bg-sky-100 text-sky-800 hover:text-sky-950 font-bold underline decoration-dotted underline-offset-2 transition-colors cursor-pointer inline-block"
                          title={`Ver ${totalItems.length} OSI asociadas al total anual`}
                        >
                          {totalValue}
                        </button>
                      ) : (
                        <span>{totalValue}</span>
                      )}
                    </td>
                  );
                })()}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(() => {
        const m = data.meses.find((x) => x.mes === selectedMes);
        if (!m) return null;
        const execItems = data.metricOsis?.[`ejecutadasMes_${m.mes}`];
        const pendItems = data.metricOsis?.[`pendientesProximosMeses_${m.mes}`];
        if (!execItems && !pendItems) return null;

        const periodLabel = `${m.label} ${data.year}`;
        const renderNum = (
          count: number,
          items: IndicadorOsiItem[],
          title: string,
          metricKey: string
        ) => {
          if (count <= 0 || items.length === 0 || !onSelectDetail) {
            return <span>{count}</span>;
          }
          return (
            <button
              type="button"
              onClick={() =>
                onSelectDetail({
                  title,
                  periodLabel,
                  items,
                  metricKey,
                })
              }
              className="px-1 py-0.5 rounded hover:bg-sky-200/70 text-sky-700 hover:text-sky-950 font-bold underline decoration-dotted underline-offset-2 transition-colors cursor-pointer"
              title={`Ver ${items.length} OSI (${title})`}
            >
              {count}
            </button>
          );
        };

        const hasExec = Boolean(execItems && execItems.length > 0);
        const hasPend = Boolean(pendItems && pendItems.length > 0);
        if (!hasExec && !hasPend) return null;

        const delMesItems = execItems?.filter((x) => x.fechaEmision?.slice(0, 7) === m.mes) ?? [];
        const anterioresItems = execItems?.filter((x) => x.fechaEmision?.slice(0, 7) !== m.mes) ?? [];

        const futurasItems =
          pendItems?.filter((x) => x.fechaPlanificada && x.fechaPlanificada.slice(0, 7) > m.mes) ?? [];
        const sinFechaItems = pendItems?.filter((x) => !x.fechaPlanificada) ?? [];
        const arrastradasSigItems =
          pendItems?.filter((x) => {
            const mp = x.fechaPlanificada?.slice(0, 7);
            return !!mp && isMesTracked(mp) && mp <= m.mes;
          }) ?? [];
        const prevUntrackedItems =
          pendItems?.filter((x) => {
            const mp = x.fechaPlanificada?.slice(0, 7);
            return !!mp && !isMesTracked(mp) && mp <= m.mes;
          }) ?? [];

        const [y, mm] = m.mes.split("-");
        const fullLabel = `${MESES_FULL[parseInt(mm, 10) - 1] || m.label.toUpperCase()} ${y}`;

        return (
          <div className="px-5 py-2.5 bg-sky-50/70 border-t border-sky-100 text-xs text-sky-900 font-medium leading-relaxed">
            <span className="font-bold">Desglose {fullLabel}:</span>{" "}
            {hasExec && execItems && (
              <span>
                De las {renderNum(m.osisEjecutadasMes, execItems, "OSIs ejecutadas en el mes", "ejecutadasMes")} ejecutadas:{" "}
                {renderNum(delMesItems.length, delMesItems, "Ejecutadas · Emitidas en el mes", "ejecutadasMes")} fueron emitidas en el mes y{" "}
                {renderNum(anterioresItems.length, anterioresItems, "Ejecutadas · De meses anteriores", "ejecutadasMes")} venían de meses anteriores.{" "}
              </span>
            )}
            {hasPend && pendItems && (
              <span>
                De las {renderNum(m.osisPendientesProximosMeses, pendItems, "OSIs pendientes para próximos meses", "pendientesProximosMeses")} pend. próx. mes:{" "}
                {renderNum(arrastradasSigItems.length, arrastradasSigItems, "Pendientes · Pasan al mes siguiente", "pendientesProximosMeses")} pasan como pendiente del mes anterior al mes siguiente,{" "}
                {renderNum(futurasItems.length, futurasItems, "Pendientes · Planificadas para meses posteriores", "pendientesProximosMeses")} están planificadas para meses posteriores,{" "}
                {renderNum(sinFechaItems.length, sinFechaItems, "Pendientes · Sin fecha planificada", "pendientesProximosMeses")} no tienen fecha planificada
                {prevUntrackedItems.length > 0 && (
                  <>
                    , {renderNum(prevUntrackedItems.length, prevUntrackedItems, "Pendientes · Previas al seguimiento", "pendientesProximosMeses")} provienen de meses previos al seguimiento
                  </>
                )}
                .
              </span>
            )}
          </div>
        );
      })()}
      <div className="px-5 py-3 text-[11px] text-gray-400 border-t border-gray-100 space-y-0.5">
        <p>
          <sup>1</sup> OSIs recibidas de Negocios según su fecha de emisión dentro del mes.
        </p>
        <p>
          <sup>2</sup> Todas las OSIs cuya ejecución culminó durante el mes (incluye OSIs pendientes de meses anteriores).
        </p>
        <p>
          <sup>3</sup> OSIs planificadas en meses anteriores que seguían pendientes al iniciar el mes. El total anual muestra OSIs únicas pendientes del mes anterior en el año.
        </p>
        <p>
          <sup>4</sup> OSIs abiertas al cierre del mes (planificadas para meses posteriores o pendientes por reprogramar). El total anual refleja el cierre del último mes.
        </p>
        <p>
          <sup>5</sup> Participantes estimados (SOLPED/OSI), certificados y carnets PVC corresponden a las OSIs ejecutadas en el mes.
        </p>
      </div>
    </div>
  );
}
