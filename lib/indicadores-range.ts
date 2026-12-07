import type { GestionMesIndicadores, IndicadorOsiItem } from "@/types";

export interface MonthDesgloseBreakdown {
  recibidasItems: IndicadorOsiItem[];
  execItems: IndicadorOsiItem[];
  pendItems: IndicadorOsiItem[];
  mismasMesPendItems: IndicadorOsiItem[];
  futurasItems: IndicadorOsiItem[];
  prevPeriodItems: IndicadorOsiItem[];
  allPrevExecuted: boolean;
}

/**
 * Computes the Desglose breakdown for a single month from `metricOsis`,
 * including OSIs received in `mesKey` whose execution/planning occurred
 * in a previous month (so `exec + pend + prevPeriod = recibidas`).
 */
export function computeMonthDesgloseBreakdown(
  mesKey: string,
  metricOsis?: Record<string, IndicadorOsiItem[]>
): MonthDesgloseBreakdown {
  const recibidasItems = metricOsis?.[`recibidas_${mesKey}`] ?? [];
  const execItems = metricOsis?.[`ejecutadasMes_${mesKey}`] ?? [];
  const pendItems = metricOsis?.[`pendientesProximosMeses_${mesKey}`] ?? [];

  const futurasItems = pendItems.filter(
    (x) => x.fechaPlanificada && x.fechaPlanificada.slice(0, 7) > mesKey
  );
  const mismasMesPendItems = pendItems.filter(
    (x) => !x.fechaPlanificada || x.fechaPlanificada.slice(0, 7) <= mesKey
  );

  const accountedIds = new Set<number>();
  for (const item of execItems) accountedIds.add(item.id);
  for (const item of pendItems) accountedIds.add(item.id);

  const prevPeriodItems = recibidasItems.filter((x) => !accountedIds.has(x.id));
  const allPrevExecuted =
    prevPeriodItems.length > 0 && prevPeriodItems.every((x) => Boolean(x.fechaEjecutada));

  return {
    recibidasItems,
    execItems,
    pendItems,
    mismasMesPendItems,
    futurasItems,
    prevPeriodItems,
    allPrevExecuted,
  };
}

export function monthsInRange(
  meses: GestionMesIndicadores[],
  mesDesde: string,
  mesHasta: string
): GestionMesIndicadores[] {
  const [from, to] = mesDesde <= mesHasta ? [mesDesde, mesHasta] : [mesHasta, mesDesde];
  return meses.filter((m) => m.mes >= from && m.mes <= to);
}

export function sumMeses(meses: GestionMesIndicadores[], label: string): GestionMesIndicadores {
  const sum = (key: keyof GestionMesIndicadores) =>
    meses.reduce((acc, m) => acc + ((m[key] as number) || 0), 0);
  const lastMes = meses[meses.length - 1];
  return {
    mes: "range",
    label,
    osisRecibidas: sum("osisRecibidas"),
    osisEjecutadasMes: sum("osisEjecutadasMes"),
    // Carry-in and ending backlog are snapshots: for a range, use the latest month's snapshot
    // (or max/ending) rather than summing across months which would double-count the same OSI.
    osisArrastradas: meses.length === 1 ? (lastMes?.osisArrastradas ?? 0) : sum("osisArrastradas"),
    osisPendientesProximosMeses: lastMes?.osisPendientesProximosMeses ?? 0,
    osisRecibidasMesesPosteriores: sum("osisRecibidasMesesPosteriores"),
    osisPlanificadas: sum("osisPlanificadas"),
    osisEjecutadasEnSuMes: sum("osisEjecutadasEnSuMes"),
    osisPendientes: sum("osisPendientes"),
    osisPendientesVencidas: sum("osisPendientesVencidas"),
    osisPendientesProximoMes: sum("osisPendientesProximoMes"),
    osisRezagadasEjecutadas: sum("osisRezagadasEjecutadas"),
    osisEjecutadasOtroMes: sum("osisEjecutadasOtroMes"),
    participantesPlanificados: sum("participantesPlanificados"),
    participantesLista: sum("participantesLista"),
    certificados: sum("certificados"),
    pvc: sum("pvc"),
    certificadosEmitidos: sum("certificadosEmitidos"),
    pvcEmitidos: sum("pvcEmitidos"),
  };
}

export function rangeLabel(labelDesde: string, labelHasta: string, same: boolean) {
  return same ? labelDesde : `${labelDesde} - ${labelHasta}`;
}
