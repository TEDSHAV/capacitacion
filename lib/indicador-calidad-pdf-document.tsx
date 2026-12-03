import {
  Document,
  Page,
  View,
  Text,
  Image,
  StyleSheet,
  Svg,
  Line,
  Polyline,
  Circle,
  Text as SvgText,
} from "@react-pdf/renderer";
import type { GestionMensualResponse, GestionMesIndicadores, IndicadoresAggregates } from "@/types";
import { INDICADORES_START_MES, isMesTracked, trackedMonthIndicesForYear } from "@/lib/indicadores-cutoff";
import { sumMeses } from "@/lib/indicadores-range";

interface Props {
  data: GestionMensualResponse;
  selectedMes: string;
  mesHasta?: string;
  selectedMesLabel: string;
  metaPorcentaje?: number;
  observaciones?: string;
  aggregates72h?: IndicadoresAggregates | null;
  monthlyCompliance72h?: Record<string, number | null>;
  generatedBy?: string;
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 18,
    paddingBottom: 42,
    paddingHorizontal: 24,
    fontSize: 8.5,
    fontFamily: "Helvetica",
    color: "#1e293b",
    backgroundColor: "#ffffff",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 6,
    marginBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#cbd5e1",
  },
  headerLogoCell: {
    width: "26%",
    justifyContent: "center",
    alignItems: "flex-start",
  },
  logoImage: {
    width: 96,
  },
  headerTitleCell: {
    width: "48%",
    justifyContent: "center",
    alignItems: "center",
  },
  docTitle: {
    fontSize: 13.5,
    fontFamily: "Helvetica-Bold",
    color: "#0f172a",
    textAlign: "center",
  },
  docScopeTitle: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: "#0369a1",
    textAlign: "center",
    marginTop: 2,
  },
  headerMetaCell: {
    width: "26%",
    alignItems: "flex-end",
    justifyContent: "center",
  },
  headerMetaText: {
    fontSize: 7.5,
    color: "#0f172a",
    textAlign: "right",
    lineHeight: 1.35,
  },
  scopeBox: {
    borderWidth: 1,
    borderColor: "#0f172a",
    padding: 4,
    marginBottom: 6,
    backgroundColor: "#f8fafc",
  },
  scopeText: {
    fontSize: 6,
    textAlign: "center",
    color: "#334155",
    lineHeight: 1.3,
  },
  statusBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    backgroundColor: "#0369a1",
    color: "#ffffff",
    paddingVertical: 3.5,
    paddingHorizontal: 8,
    fontFamily: "Helvetica-Bold",
    fontSize: 8.5,
    marginBottom: 6,
    borderRadius: 2,
  },
  sectionTitleBox: {
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#0f172a",
    paddingVertical: 3,
    alignItems: "center",
    marginBottom: 0,
  },
  sectionTitle: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: "#0f172a",
    textTransform: "uppercase",
  },
  table: {
    borderLeftWidth: 1,
    borderTopWidth: 1,
    borderColor: "#0f172a",
    marginBottom: 6,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: "#0f172a",
  },
  tableRowHighlighted: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: "#0f172a",
    backgroundColor: "#e0f2fe",
  },
  tableRowTotal: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: "#0f172a",
    backgroundColor: "#f8fafc",
  },
  thSuper: {
    borderRightWidth: 1,
    borderColor: "#0f172a",
    paddingVertical: 2.5,
    fontFamily: "Helvetica-Bold",
    fontSize: 7.5,
    textAlign: "center",
  },
  thSub: {
    borderRightWidth: 1,
    borderColor: "#0f172a",
    padding: 3,
    fontFamily: "Helvetica-Bold",
    fontSize: 7,
    textAlign: "center",
    backgroundColor: "#f1f5f9",
    justifyContent: "center",
  },
  tdMes: {
    width: "12%",
    borderRightWidth: 1,
    borderColor: "#0f172a",
    padding: 3,
    fontSize: 7.5,
    fontFamily: "Helvetica-Bold",
    textAlign: "left",
  },
  tdNum: {
    width: "11%",
    borderRightWidth: 1,
    borderColor: "#0f172a",
    padding: 3,
    fontSize: 7.5,
    textAlign: "center",
  },
  tdTotalMes: {
    width: "12%",
    borderRightWidth: 1,
    borderColor: "#0f172a",
    padding: 3,
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    textAlign: "left",
  },
  tdTotalNum: {
    width: "11%",
    borderRightWidth: 1,
    borderColor: "#0f172a",
    padding: 3,
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    textAlign: "center",
  },
  table2Row: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: "#0f172a",
  },
  td2Mes: {
    width: "14%",
    borderRightWidth: 1,
    borderColor: "#0f172a",
    padding: 3,
    fontSize: 7.5,
    fontFamily: "Helvetica-Bold",
  },
  td2Pct: {
    width: "16.5%",
    borderRightWidth: 1,
    borderColor: "#0f172a",
    padding: 3,
    fontSize: 7.5,
    textAlign: "center",
  },
  td2Meta: {
    width: "20%",
    borderRightWidth: 1,
    borderColor: "#0f172a",
    padding: 3,
    fontSize: 7.5,
    fontFamily: "Helvetica-Bold",
    textAlign: "center",
  },
  obsBox: {
    borderWidth: 1,
    borderColor: "#0f172a",
    marginBottom: 6,
  },
  obsHeader: {
    backgroundColor: "#f1f5f9",
    borderBottomWidth: 1,
    borderColor: "#0f172a",
    paddingVertical: 3,
    paddingHorizontal: 4,
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    textAlign: "center",
    color: "#0f172a",
  },
  obsContent: {
    padding: 5,
    fontSize: 8,
    color: "#1e293b",
    lineHeight: 1.35,
    minHeight: 34,
  },
  summaryPillsRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 6,
  },
  summaryPill: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 3,
    padding: 5,
    backgroundColor: "#f8fafc",
    alignItems: "center",
  },
  summaryPillLabel: {
    fontSize: 7,
    color: "#64748b",
    marginBottom: 1.5,
    textTransform: "uppercase",
  },
  summaryPillValue: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    color: "#0f172a",
  },
  summaryPillSub: {
    fontSize: 6.5,
    color: "#0284c7",
    marginTop: 1.5,
  },
  cumplimiento72Box: {
    flexDirection: "row",
    borderWidth: 1,
    borderColor: "#0f172a",
    backgroundColor: "#f8fafc",
    marginBottom: 5,
  },
  cumplimiento72Col: {
    flex: 1,
    borderRightWidth: 1,
    borderColor: "#cbd5e1",
    paddingVertical: 4,
    paddingHorizontal: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  cumplimiento72Label: {
    fontSize: 6.5,
    fontFamily: "Helvetica-Bold",
    color: "#64748b",
    marginBottom: 1.5,
    textAlign: "center",
  },
  cumplimiento72Val: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: "#0f172a",
    textAlign: "center",
  },
  chartBox: {
    borderWidth: 1,
    borderColor: "#0f172a",
    paddingVertical: 5,
    paddingHorizontal: 8,
    marginBottom: 6,
    backgroundColor: "#ffffff",
  },
  chartTitle: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: "#334155",
    textAlign: "center",
    marginBottom: 2,
  },
  chartLegendRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 16,
    marginTop: 2,
  },
  chartLegendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  chartLegendLine: {
    width: 14,
    height: 2,
  },
  chartLegendText: {
    fontSize: 7,
    fontFamily: "Helvetica-Bold",
    color: "#475569",
  },
  footer: {
    position: "absolute",
    bottom: 12,
    left: 24,
    right: 24,
    alignItems: "center",
  },
  footerImage: {
    width: "100%",
    height: "auto",
  },
});

const MESES_NOMBRES = [
  "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
  "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE",
];

function formatFullMesYear(mesKey: string | undefined, fallback: string): string {
  if (mesKey) {
    const [y, m] = mesKey.split("-");
    const idx = parseInt(m, 10) - 1;
    if (y && MESES_NOMBRES[idx]) {
      return `${MESES_NOMBRES[idx]} ${y}`;
    }
  }
  return fallback.toUpperCase();
}

function ComplianceLineChart({
  year,
  rangeTo,
  metaPorcentaje,
  monthlyCompliance72h,
  fallbackCurrentPct,
}: {
  year: number;
  rangeTo: string;
  metaPorcentaje: number;
  monthlyCompliance72h?: Record<string, number | null>;
  fallbackCurrentPct: number | null;
}) {
  const svgW = 528;
  const svgH = 120;
  const padL = 28;
  const padR = 14;
  const padT = 8;
  const padB = 18;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const yForPct = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    return padT + plotH * (1 - clamped / 100);
  };

  const xForIdx = (idx: number) => padL + (plotW * idx) / 11;

  const yTicks = [0, 20, 40, 60, 80, 100];
  const metaY = yForPct(metaPorcentaje);
  const metaPoints = MESES_NOMBRES.map((_, idx) => `${xForIdx(idx).toFixed(1)},${metaY.toFixed(1)}`).join(" ");

  const complianceCoords: { x: number; y: number; pct: number; idx: number }[] = [];
  for (let idx = 0; idx < 12; idx++) {
    const mesKey = `${year}-${String(idx + 1).padStart(2, "0")}`;
    if (mesKey > rangeTo) break;

    let pct: number | null = null;
    if (mesKey < INDICADORES_START_MES) {
      pct = 0;
    } else if (monthlyCompliance72h && mesKey in monthlyCompliance72h) {
      pct = monthlyCompliance72h[mesKey];
    } else if (mesKey === rangeTo) {
      pct = fallbackCurrentPct;
    }

    if (pct != null && Number.isFinite(pct)) {
      complianceCoords.push({
        x: xForIdx(idx),
        y: yForPct(pct),
        pct,
        idx,
      });
    }
  }

  const compliancePoints = complianceCoords
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");

  return (
    <>
      <View style={styles.sectionTitleBox} wrap={false}>
        <Text style={styles.sectionTitle}>Gráfico</Text>
      </View>
      <View style={styles.chartBox} wrap={false}>
        <Text style={styles.chartTitle}>% DE CUMPLIMIENTO DEL TIEMPO DE ENTREGA</Text>
        <Svg width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`}>
          {yTicks.map((tick) => {
            const y = yForPct(tick);
            return (
              <Line
                key={`grid-${tick}`}
                x1={padL}
                y1={y}
                x2={svgW - padR}
                y2={y}
                stroke="#e2e8f0"
                strokeWidth={0.7}
              />
            );
          })}
          {yTicks.map((tick) => {
            const y = yForPct(tick);
            return (
              <SvgText
                key={`ylabel-${tick}`}
                x={padL - 4}
                y={y + 2}
                textAnchor="end"
                style={{ fontSize: 6.5, fill: "#64748b" }}
              >
                {`${tick}%`}
              </SvgText>
            );
          })}
          {MESES_NOMBRES.map((nombre, idx) => (
            <SvgText
              key={`xlabel-${nombre}`}
              x={xForIdx(idx)}
              y={svgH - 4}
              textAnchor="middle"
              style={{ fontSize: 5.8, fill: "#475569" }}
            >
              {nombre}
            </SvgText>
          ))}
          <Polyline
            points={metaPoints}
            fill="none"
            stroke="#2563eb"
            strokeWidth={1.6}
          />
          {complianceCoords.length > 1 && (
            <Polyline
              points={compliancePoints}
              fill="none"
              stroke="#f97316"
              strokeWidth={1.8}
            />
          )}
          {complianceCoords.map((p) => (
            <Circle
              key={`pt-${p.idx}`}
              cx={p.x}
              cy={p.y}
              r={2}
              fill="#f97316"
            />
          ))}
        </Svg>
        <View style={styles.chartLegendRow}>
          <View style={styles.chartLegendItem}>
            <View style={[styles.chartLegendLine, { backgroundColor: "#2563eb" }]} />
            <Text style={styles.chartLegendText}>META ({metaPorcentaje}%)</Text>
          </View>
          <View style={styles.chartLegendItem}>
            <View style={[styles.chartLegendLine, { backgroundColor: "#f97316" }]} />
            <Text style={styles.chartLegendText}>% CUMPLIMIENTO</Text>
          </View>
        </View>
      </View>
    </>
  );
}

export default function IndicadorCalidadPdfDocument({
  data,
  selectedMes,
  mesHasta = selectedMes,
  selectedMesLabel,
  metaPorcentaje = 85,
  observaciones,
  aggregates72h,
  monthlyCompliance72h,
  generatedBy,
}: Props) {
  // Only include tracked months (e.g. Agosto to Diciembre for 2026; Ene-Jul are omitted)
  const rangeFrom = selectedMes <= mesHasta ? selectedMes : mesHasta;
  const rangeTo = selectedMes <= mesHasta ? mesHasta : selectedMes;
  const trackedIndices = trackedMonthIndicesForYear(data.year).filter((idx) => {
    const key = `${data.year}-${String(idx + 1).padStart(2, "0")}`;
    return key >= rangeFrom && key <= rangeTo;
  });
  const fullMonths: GestionMesIndicadores[] = trackedIndices.map((idx) => {
    const mesKey = `${data.year}-${String(idx + 1).padStart(2, "0")}`;
    const found = data.meses.find((m) => m.mes === mesKey);
    if (found) return found;
    return {
      mes: mesKey,
      label: MESES_NOMBRES[idx],
      osisRecibidas: 0,
      osisEjecutadasMes: 0,
      osisArrastradas: 0,
      osisPendientesProximosMeses: 0,
      osisRecibidasMesesPosteriores: 0,
      osisPlanificadas: 0,
      osisEjecutadasEnSuMes: 0,
      osisPendientes: 0,
      osisPendientesVencidas: 0,
      osisPendientesProximoMes: 0,
      osisRezagadasEjecutadas: 0,
      osisEjecutadasOtroMes: 0,
      participantesPlanificados: 0,
      participantesLista: 0,
      certificados: 0,
      pvc: 0,
      certificadosEmitidos: 0,
      pvcEmitidos: 0,
    };
  });

  const baseSum = sumMeses(fullMonths, "Total");
  const uniqueArrastradas =
    fullMonths.length <= 1
      ? (fullMonths[0]?.osisArrastradas ?? 0)
      : data.metricOsis
        ? new Set(
            fullMonths.flatMap(
              (m) => data.metricOsis?.[`arrastradas_${m.mes}`]?.map((x) => x.id) ?? []
            )
          ).size
        : baseSum.osisArrastradas;
  const total: GestionMesIndicadores = {
    ...baseSum,
    osisArrastradas: uniqueArrastradas,
  };
  const mesData = total;

  // Base for course percentages: executed in the month + pending for upcoming months
  const baseCursosMes =
    mesData.osisEjecutadasMes + mesData.osisPendientesProximosMeses;

  const pctRealizadas =
    baseCursosMes > 0
      ? Math.round((mesData.osisEjecutadasMes / baseCursosMes) * 100)
      : 0;

  const pctPendientes =
    baseCursosMes > 0
      ? Math.round((mesData.osisPendientesProximosMeses / baseCursosMes) * 100)
      : 0;

  const pctAsistidos =
    mesData.participantesPlanificados > 0
      ? Math.round(
          (mesData.participantesLista / mesData.participantesPlanificados) * 100
        )
      : 0;

  return (
    <Document title={`Indicador_de_calidad_${data.year}`}>
      <Page size="LETTER" style={styles.page}>
        {/* Header Row matching FI-CAP-001 */}
        <View style={styles.headerRow} fixed>
          <View style={styles.headerLogoCell}>
            <Image style={styles.logoImage} src="/pdf/sha-logo.png" />
          </View>
          <View style={styles.headerTitleCell}>
            <Text style={styles.docTitle}>FICHA DE INDICADOR</Text>
          </View>
          <View style={styles.headerMetaCell}>
            <Text style={styles.headerMetaText}>CÓDIGO FI-CAP-001</Text>
            <Text style={styles.headerMetaText}>FECHA 09/06/2026</Text>
            <Text style={styles.headerMetaText}>REVISIÓN 00</Text>
            <Text
              style={styles.headerMetaText}
              render={({ pageNumber, totalPages }) => `PÁGINA ${pageNumber} de ${totalPages}`}
            />
          </View>
        </View>

        {/* Status Bar */}
        <View style={styles.statusBar}>
          <Text>
            {fullMonths.length > 1
              ? `PERIODO: ${formatFullMesYear(fullMonths[0].mes, selectedMesLabel)} - ${formatFullMesYear(fullMonths[fullMonths.length - 1].mes, selectedMesLabel)}`
              : `MES: ${formatFullMesYear(fullMonths[0]?.mes, selectedMesLabel)}`}
          </Text>
          <Text>AÑO: {data.year}</Text>
          <Text>META: {metaPorcentaje}%</Text>
        </View>

        {/* KPI Mini Summary Cards (first 2 cards only) */}
        {(() => {
          const lastMonth = fullMonths[fullMonths.length - 1];
          const cierreLabel = formatFullMesYear(
            lastMonth?.mes,
            lastMonth?.label || selectedMesLabel
          );
          return (
            <View style={styles.summaryPillsRow}>
              <View style={styles.summaryPill}>
                <Text style={styles.summaryPillLabel}>% Cursos Ejecutados</Text>
                <Text
                  style={[
                    styles.summaryPillValue,
                    { color: pctRealizadas >= metaPorcentaje ? "#15803d" : "#b91c1c" },
                  ]}
                >
                  {pctRealizadas}%
                </Text>
                <Text style={styles.summaryPillSub}>
                  {`${mesData.osisEjecutadasMes} culminadas en el período (de ${baseCursosMes} en gestión)`}
                </Text>
                <Text style={{ fontSize: 5.8, color: "#64748b", marginTop: 1, textAlign: "center" }}>
                  {`Base: ${mesData.osisEjecutadasMes} culminadas + ${mesData.osisPendientesProximosMeses} abiertas al cierre de ${cierreLabel}`}
                </Text>
              </View>

              <View style={styles.summaryPill}>
                <Text style={styles.summaryPillLabel}>% Cursos Pendientes</Text>
                <Text style={[styles.summaryPillValue, { color: pctPendientes > 0 ? "#b45309" : "#15803d" }]}>
                  {pctPendientes}%
                </Text>
                <Text style={styles.summaryPillSub}>
                  {`${mesData.osisPendientesProximosMeses} abiertas al cierre de ${cierreLabel}`}
                </Text>
                <Text style={{ fontSize: 5.8, color: "#64748b", marginTop: 1, textAlign: "center" }}>
                  Incluye vencidas, en curso y planificadas a futuro
                </Text>
              </View>
            </View>
          );
        })()}

        {/* Table 1: FACTORES A CONSIDERAR */}
        <View style={styles.sectionTitleBox}>
          <Text style={styles.sectionTitle}>Factores a Considerar</Text>
        </View>

        <View style={styles.table}>
          {/* Sub-Header */}
          <View style={styles.tableRow}>
            <View style={[styles.thSub, { width: "20%" }]}>
              <Text>MES</Text>
            </View>
            <View style={[styles.thSub, { width: "20%" }]}>
              <Text>RECIBIDAS</Text>
            </View>
            <View style={[styles.thSub, { width: "20%" }]}>
              <Text>EJECUTADAS</Text>
            </View>
            <View style={[styles.thSub, { width: "20%" }]}>
              <Text>PENDIENTE DEL MES ANTERIOR</Text>
            </View>
            <View style={[styles.thSub, { width: "20%" }]}>
              <Text>PEND. PRÓX. MES</Text>
            </View>
          </View>

          {/* Month Rows */}
          {fullMonths.map((m) => {
            const isSelected = fullMonths.length === 1;
            const monthIdx = parseInt(m.mes.split("-")[1], 10) - 1;
            const nombreMes = MESES_NOMBRES[monthIdx] || m.label.toUpperCase();
            return (
              <View
                key={m.mes}
                style={isSelected ? styles.tableRowHighlighted : styles.tableRow}
              >
                <Text style={[styles.tdMes, { width: "20%" }]}>{nombreMes}</Text>
                <Text style={[styles.tdNum, { width: "20%" }]}>{m.osisRecibidas || 0}</Text>
                <Text style={[styles.tdNum, { width: "20%" }]}>{m.osisEjecutadasMes || 0}</Text>
                <Text style={[styles.tdNum, { width: "20%" }]}>{m.osisArrastradas || 0}</Text>
                <Text style={[styles.tdNum, { width: "20%" }]}>{m.osisPendientesProximosMeses || 0}</Text>
              </View>
            );
          })}

          {/* TOTAL Row */}
          <View style={styles.tableRowTotal}>
            <Text style={[styles.tdTotalMes, { width: "20%" }]}>TOTAL</Text>
            <Text style={[styles.tdTotalNum, { width: "20%" }]}>{total.osisRecibidas}</Text>
            <Text style={[styles.tdTotalNum, { width: "20%" }]}>{total.osisEjecutadasMes}</Text>
            <Text style={[styles.tdTotalNum, { width: "20%" }]}>{total.osisArrastradas}</Text>
            <Text style={[styles.tdTotalNum, { width: "20%" }]}>{total.osisPendientesProximosMeses}</Text>
          </View>
        </View>
        {(() => {
          if (fullMonths.length === 0) return null;
          const m = fullMonths[fullMonths.length - 1];
          const execItems = data.metricOsis?.[`ejecutadasMes_${m.mes}`];
          const pendItems = data.metricOsis?.[`pendientesProximosMeses_${m.mes}`];
          if (!execItems && !pendItems) return null;

          const parts: string[] = [];
          if (execItems && execItems.length > 0) {
            const delMes = execItems.filter((x) => x.fechaEmision?.slice(0, 7) === m.mes).length;
            const anteriores = execItems.length - delMes;
            parts.push(
              `De las ${m.osisEjecutadasMes} ejecutadas: ${delMes} fueron emitidas en el mes y ${anteriores} venían de meses anteriores.`
            );
          }
          if (pendItems && pendItems.length > 0) {
            const futuras = pendItems.filter(
              (x) => x.fechaPlanificada && x.fechaPlanificada.slice(0, 7) > m.mes
            ).length;
            const sinFecha = pendItems.filter((x) => !x.fechaPlanificada).length;
            const arrastradasSig = pendItems.filter((x) => {
              const mp = x.fechaPlanificada?.slice(0, 7);
              return !!mp && isMesTracked(mp) && mp <= m.mes;
            }).length;
            const prevUntracked = pendItems.length - futuras - sinFecha - arrastradasSig;
            const pendDetails = [
              `${arrastradasSig} pasan como pendiente del mes anterior al mes siguiente`,
              `${futuras} están planificadas para meses posteriores`,
              `${sinFecha} no tienen fecha planificada`,
            ];
            if (prevUntracked > 0) {
              pendDetails.push(`${prevUntracked} provienen de meses previos al seguimiento`);
            }
            parts.push(
              `De las ${m.osisPendientesProximosMeses} pend. próx. mes: ${pendDetails.join(", ")}.`
            );
          }
          if (parts.length === 0) return null;
          return (
            <View
              style={{
                borderWidth: 1,
                borderColor: "#cbd5e1",
                backgroundColor: "#f8fafc",
                padding: 4,
                marginTop: -2,
                marginBottom: 6,
                borderRadius: 2,
              }}
            >
              <Text style={{ fontSize: 6.8, color: "#0369a1", fontFamily: "Helvetica-Bold", lineHeight: 1.35 }}>
                {`Desglose ${formatFullMesYear(m.mes, m.label)}: ${parts.join(" ")}`}
              </Text>
            </View>
          );
        })()}

        {/* Table 2: PLANIFICACIÓN */}
        <View style={styles.sectionTitleBox}>
          <Text style={styles.sectionTitle}>Planificación</Text>
        </View>

        <View style={styles.table}>
          {/* Sub-Header */}
          <View style={styles.tableRow}>
            <View style={[styles.thSub, { width: "18%" }]}>
              <Text>MES</Text>
            </View>
            <View style={[styles.thSub, { width: "27%" }]}>
              <Text>% EJECUTADAS</Text>
            </View>
            <View style={[styles.thSub, { width: "27%" }]}>
              <Text>% PENDIENTES</Text>
            </View>
            <View style={[styles.thSub, { width: "28%" }]}>
              <Text>{`ESTADO CURSOS (${metaPorcentaje}%)`}</Text>
            </View>
          </View>

          {fullMonths.map((m) => {
            const isSelected = fullMonths.length === 1;
            const monthIdx = parseInt(m.mes.split("-")[1], 10) - 1;
            const nombreMes = MESES_NOMBRES[monthIdx] || m.label.toUpperCase();
            const baseCursos = m.osisEjecutadasMes + m.osisPendientesProximosMeses;

            const pctR =
              baseCursos > 0
                ? Math.round((m.osisEjecutadasMes / baseCursos) * 100)
                : 0;

            const pctP = baseCursos > 0 ? 100 - pctR : 0;

            const diffMeta = pctR - metaPorcentaje;
            const cumpleMeta = baseCursos > 0 && pctR >= metaPorcentaje;
            const estadoMetaText =
              baseCursos === 0
                ? "Sin datos"
                : cumpleMeta
                  ? `CUMPLE (${diffMeta >= 0 ? `+${diffMeta}%` : `${diffMeta}%`})`
                  : `BAJO META (${diffMeta}%)`;

            return (
              <View
                key={`p-${m.mes}`}
                style={isSelected ? styles.tableRowHighlighted : styles.table2Row}
              >
                <Text style={[styles.td2Mes, { width: "18%" }]}>{nombreMes}</Text>
                <Text style={[styles.td2Pct, { width: "27%" }]}>
                  {baseCursos > 0 ? `${pctR}% (${m.osisEjecutadasMes}/${baseCursos})` : "—"}
                </Text>
                <Text style={[styles.td2Pct, { width: "27%" }]}>
                  {baseCursos > 0 ? `${pctP}% (${m.osisPendientesProximosMeses}/${baseCursos})` : "—"}
                </Text>
                <Text
                  style={[
                    styles.td2Meta,
                    {
                      width: "28%",
                      color:
                        baseCursos === 0
                          ? "#64748b"
                          : cumpleMeta
                            ? "#15803d"
                            : "#b91c1c",
                    },
                  ]}
                >
                  {estadoMetaText}
                </Text>
              </View>
            );
          })}
        </View>

        {/* Section 3: EJECUCIÓN */}
        <View style={styles.sectionTitleBox}>
          <Text style={styles.sectionTitle}>Ejecución</Text>
        </View>

        <View style={styles.cumplimiento72Box}>
          <View style={styles.cumplimiento72Col}>
            <Text style={styles.cumplimiento72Label}>PLAZO</Text>
            <Text style={styles.cumplimiento72Val}>3 días hábiles</Text>
          </View>
          <View style={styles.cumplimiento72Col}>
            <Text style={styles.cumplimiento72Label}>OSIS EVALUADAS</Text>
            <Text style={styles.cumplimiento72Val}>{aggregates72h?.totalEvaluadas ?? 0}</Text>
          </View>
          <View style={styles.cumplimiento72Col}>
            <Text style={styles.cumplimiento72Label}>{"A TIEMPO (<=3 DÍAS)"}</Text>
            <Text style={[styles.cumplimiento72Val, { color: "#15803d" }]}>
              {aggregates72h?.dentro72 ?? 0}
            </Text>
          </View>
          <View style={styles.cumplimiento72Col}>
            <Text style={styles.cumplimiento72Label}>{"DEMORADAS (>3 DÍAS)"}</Text>
            <Text style={[styles.cumplimiento72Val, { color: (aggregates72h?.fuera72 ?? 0) > 0 ? "#b91c1c" : "#15803d" }]}>
              {aggregates72h?.fuera72 ?? 0}
            </Text>
          </View>
          <View style={styles.cumplimiento72Col}>
            <Text style={styles.cumplimiento72Label}>PENDIENTES</Text>
            <Text style={[styles.cumplimiento72Val, { color: (aggregates72h?.pendientes ?? 0) > 0 ? "#b45309" : "#15803d" }]}>
              {aggregates72h?.pendientes ?? 0}
            </Text>
          </View>
          <View style={styles.cumplimiento72Col}>
            <Text style={styles.cumplimiento72Label}>% CUMPLIMIENTO</Text>
            <Text
              style={[
                styles.cumplimiento72Val,
                {
                  color:
                    (aggregates72h?.pctCumplimiento ?? 0) >= metaPorcentaje
                      ? "#15803d"
                      : "#b91c1c",
                },
              ]}
            >
              {aggregates72h?.pctCumplimiento != null ? `${aggregates72h.pctCumplimiento}%` : "—"}
            </Text>
          </View>
          <View style={[styles.cumplimiento72Col, { borderRightWidth: 0 }]}>
            <Text style={styles.cumplimiento72Label}>PROMEDIO DÍAS</Text>
            <Text style={styles.cumplimiento72Val}>
              {aggregates72h?.avgDias != null ? `${aggregates72h.avgDias} d. hábiles` : "—"}
            </Text>
          </View>
        </View>
        <Text style={{ fontSize: 6.8, color: "#475569", marginTop: -2, marginBottom: 6, lineHeight: 1.35 }}>
          Nota: OSIs Evaluadas agrupa las OSIs de un mismo servicio físico como 1 sola unidad (excluyendo OSIs de un mismo servicio), considera únicamente los servicios ejecutados en el mes y excluye los que aún están dentro del plazo de 3 días hábiles o sin fecha de ejecución.
        </Text>

        {/* Section: OBSERVACIONES */}
        <View style={styles.obsBox}>
          <Text style={styles.obsHeader}>OBSERVACIONES</Text>
          <Text style={styles.obsContent}>
            {observaciones && observaciones.trim().length > 0
              ? observaciones.trim()
              : ""}
          </Text>
        </View>

        {/* Chart: % DE CUMPLIMIENTO DEL TIEMPO DE ENTREGA */}
        <ComplianceLineChart
          year={data.year}
          rangeTo={rangeTo}
          metaPorcentaje={metaPorcentaje}
          monthlyCompliance72h={monthlyCompliance72h}
          fallbackCurrentPct={aggregates72h?.pctCumplimiento ?? null}
        />

        {/* Document Footer (fixed at bottom) */}
        <View style={styles.footer} fixed>
          <Image style={styles.footerImage} src="/pdf/sha-footer.png" />
        </View>
      </Page>
    </Document>
  );
}
