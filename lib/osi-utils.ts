/**
 * Shared utilities for OSI session count computation.
 * Used by admin assignment modals, facilitador portal, and seguimiento-servicios.
 */

export interface OSISessionCountData {
  desglose_recursos_sesiones?: unknown[] | null;
  sesiones_programadas?: unknown[] | null;
  sesiones_ejecucion?: number | null;
  sesiones_solped?: number | null;
}

/**
 * Compute the total number of sessions for an OSI by taking the maximum count
 * found across all sources (desglose, sesiones_programadas including unconfirmed dates,
 * sesiones_solped, sesiones_ejecucion). This prevents truncating session counts when
 * one or more sessions lack a confirmed planned date.
 */
export function getSessionCount(osi?: OSISessionCountData | null): number {
  if (!osi) return 1;
  const desgloseLen = Array.isArray(osi.desglose_recursos_sesiones) ? osi.desglose_recursos_sesiones.length : 0;
  const progLen = Array.isArray(osi.sesiones_programadas) ? osi.sesiones_programadas.length : 0;
  const solped = typeof osi.sesiones_solped === "number" && !isNaN(osi.sesiones_solped) ? osi.sesiones_solped : 0;
  const ejecucion = typeof osi.sesiones_ejecucion === "number" && !isNaN(osi.sesiones_ejecucion) ? osi.sesiones_ejecucion : 0;

  const maxVal = Math.max(desgloseLen, progLen, solped, ejecucion);
  return maxVal > 0 ? maxVal : 1;
}

/**
 * Returns a user-facing reason string if the target execution date for an OSI
 * (or specific session) is strictly before today in Venezuela (America/Caracas),
 * or null if the date is today, in the future, or not yet confirmed.
 */
export function getExecutionDatePassedReason(
  sessions: Array<{ nro_sesion: number; fecha: string | null }>,
  nroSesion: number | null,
  fallbackFechaInicio?: string | null,
): string | null {
  const todayVE = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Caracas",
  });

  const normalizeDate = (raw: string | null | undefined): string | null => {
    if (!raw) return null;
    const m = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : null;
  };

  let targetDate: string | null = null;

  if (nroSesion != null) {
    const match = sessions.find((s) => s.nro_sesion === nroSesion);
    targetDate = normalizeDate(match?.fecha);
  } else {
    const dates = sessions
      .map((s) => normalizeDate(s.fecha))
      .filter((d): d is string => d !== null)
      .sort();
    if (dates.length > 0) {
      // For all-sessions assignment, block only if the latest session date has already passed.
      targetDate = dates[dates.length - 1];
    } else {
      targetDate = normalizeDate(fallbackFechaInicio);
    }
  }

  if (!targetDate || targetDate >= todayVE) return null;

  const [y, m, d] = targetDate.split("-");
  return `La fecha de ejecución ya pasó (${d}/${m}/${y}), por lo que no es posible asignar un facilitador.`;
}

