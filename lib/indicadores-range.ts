import type { GestionMesIndicadores } from "@/types";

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
