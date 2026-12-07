/**
 * Shared utilities for OSI session count and effective date resolution.
 * Used by admin assignment modals, facilitador portal, notification center, and seguimiento-servicios.
 */

export interface OSISessionCountData {
  desglose_recursos_sesiones?: unknown[] | null;
  sesiones_programadas?: unknown[] | null;
  sesiones_ejecucion?: number | null;
  sesiones_solped?: number | null;
}

export interface RawOsiSesionDateFields {
  fecha?: string | null;
  hora_inicio?: string | null;
  hora_fin?: string | null;
  fecha_reagendada?: string | null;
  hora_reagendada?: string | null;
  reagenda_count?: number | null;
  fecha_ejecutada?: string | null;
}

export interface StepRescheduleInfo {
  completed?: boolean;
  step_metadata?: Record<string, unknown> | null;
}

export interface EffectiveSessionResolution {
  /** Effective planned date (rescheduled date if set, null if rescheduled without date, else original planned date). */
  fecha: string | null;
  /** Original planned date from osi_sesion.fecha or fallback. */
  fecha_planificada: string | null;
  /** Rescheduled date if present (from osi_sesion.fecha_reagendada or step_metadata.new_date). */
  fecha_reagendada: string | null;
  /** Effective start time (hora_reagendada when rescheduled with date, else hora_inicio). */
  hora_inicio: string | null;
  hora_fin: string | null;
  /** True when the session has an active reschedule (not yet executed). */
  is_rescheduled: boolean;
  reagenda_count: number;
}

function trimOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

/**
 * Resolve the effective planned date and time for a single session,
 * treating any reschedule (`osi_sesion.fecha_reagendada` or
 * `capacitacion_proceso_steps.step_metadata.new_date`) as the active planned date.
 *
 * When a session was rescheduled without a confirmed date (`reagenda_count > 0`
 * or `is_rescheduled === true`, with no new date yet), `fecha` resolves to `null`
 * instead of returning the stale original `fecha`.
 */
export function resolveEffectiveSession(params: {
  osiSesion?: RawOsiSesionDateFields | null;
  stepInfo?: StepRescheduleInfo | null;
  fallbackFecha?: string | null;
  fallbackHoraInicio?: string | null;
  fallbackHoraFin?: string | null;
}): EffectiveSessionResolution {
  const { osiSesion, stepInfo, fallbackFecha, fallbackHoraInicio, fallbackHoraFin } = params;

  const fechaPlanificada = trimOrNull(osiSesion?.fecha) ?? trimOrNull(fallbackFecha);
  const fechaReagendadaDb = trimOrNull(osiSesion?.fecha_reagendada);
  const horaReagendadaDb = trimOrNull(osiSesion?.hora_reagendada);
  const reagendaCount = Number(osiSesion?.reagenda_count ?? 0) || 0;
  const fechaEjecutada = trimOrNull(osiSesion?.fecha_ejecutada);

  const stepMeta = stepInfo?.step_metadata ?? null;
  const stepCompleted = Boolean(stepInfo?.completed);
  const stepIsRescheduled =
    !stepCompleted &&
    (stepMeta?.is_rescheduled === true || stepMeta?.is_rescheduled === "true");
  const stepNewDate = stepIsRescheduled ? trimOrNull(stepMeta?.new_date) : null;

  const hasShellReschedule = Boolean(fechaReagendadaDb) || reagendaCount > 0;
  const effectiveRescheduledDate = fechaReagendadaDb ?? stepNewDate;
  const isRescheduled = !fechaEjecutada && (hasShellReschedule || stepIsRescheduled);

  let effectiveFecha: string | null;
  if (effectiveRescheduledDate) {
    effectiveFecha = effectiveRescheduledDate;
  } else if (isRescheduled) {
    // Rescheduled without a confirmed date ("Por confirmar") — do not expose stale original date
    effectiveFecha = null;
  } else {
    effectiveFecha = fechaPlanificada;
  }

  const effectiveHoraInicio =
    fechaReagendadaDb && horaReagendadaDb
      ? horaReagendadaDb
      : trimOrNull(osiSesion?.hora_inicio) ?? trimOrNull(fallbackHoraInicio);

  const effectiveHoraFin =
    trimOrNull(osiSesion?.hora_fin) ?? trimOrNull(fallbackHoraFin);

  return {
    fecha: effectiveFecha,
    fecha_planificada: fechaPlanificada,
    fecha_reagendada: effectiveRescheduledDate,
    hora_inicio: effectiveHoraInicio,
    hora_fin: effectiveHoraFin,
    is_rescheduled: isRescheduled,
    reagenda_count: reagendaCount,
  };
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
 * or null if the date is today, in the future, or not yet confirmed (including
 * sessions rescheduled without a confirmed date).
 */
export function getExecutionDatePassedReason(
  sessions: Array<{ nro_sesion: number; fecha: string | null; is_rescheduled?: boolean }>,
  nroSesion: number | null,
  fallbackFechaInicio?: string | null,
  todayOverride?: string,
): string | null {
  const todayVE =
    todayOverride ||
    new Date().toLocaleDateString("en-CA", {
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
    if (match?.is_rescheduled && !normalizeDate(match.fecha)) {
      return null;
    }
    targetDate = normalizeDate(match?.fecha);
  } else {
    const hasUnconfirmedReschedule = sessions.some(
      (s) => s.is_rescheduled && !normalizeDate(s.fecha),
    );
    if (hasUnconfirmedReschedule) {
      return null;
    }
    const dates = sessions
      .map((s) => normalizeDate(s.fecha))
      .filter((d): d is string => d !== null)
      .sort();
    if (dates.length > 0) {
      // For all-sessions assignment, block only if the latest session date has already passed.
      targetDate = dates[dates.length - 1];
    } else if (!sessions.some((s) => s.is_rescheduled)) {
      targetDate = normalizeDate(fallbackFechaInicio);
    }
  }

  if (!targetDate || targetDate >= todayVE) return null;

  const [y, m, d] = targetDate.split("-");
  return `La fecha de ejecución ya pasó (${d}/${m}/${y}), por lo que no es posible asignar un facilitador.`;
}

