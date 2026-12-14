/**
 * Print tracking ("from now on") cutoff and deterministic calculation rules
 * for Control de Impresión (/dashboard/capacitacion/control-impresion).
 */

/** Start of print tracking in Venezuela time (UTC-4). Covers full year 2026 onward. */
export const IMPRESION_START_ISO = "2026-01-01T00:00:00-04:00";
export const IMPRESION_START_LABEL = "01/01/2026";

export interface LoteBatchKey {
  nro_osi: number;
  id_curso: number;
  id_empresa: number | null;
  fecha_emision: string | null;
}

export interface LoteImpresionItem extends LoteBatchKey {
  batch_id: string;
  company_name: string;
  course_name: string;
  emite_carnet: boolean;
  certificados_count: number;
  carnets_count: number;
  ultima_creacion: string | null;
  certificados_impresos: boolean;
  certificados_impresos_at: string | null;
  certificados_impresos_by_name: string | null;
  carnets_impresos: boolean;
  carnets_impresos_at: string | null;
  carnets_impresos_by_name: string | null;
  notas: string | null;
}

export type CertCountSource =
  | "certificados_emitidos"
  | "impreso"
  | "lista_facilitador"
  | "estimado_osi"
  | "estimado_solped"
  | "sin_datos";

export type CarnetCountSource =
  | "carnets_emitidos"
  | "impreso"
  | "no_aplica"
  | "lista_facilitador_aprobados"
  | "estimado_osi"
  | "estimado_solped"
  | "sin_datos";

export interface ImpresionCalculatorItem {
  osi_id: number;
  nro_osi: string;
  nro_osi_int: number | null;
  company_name: string;
  course_name: string;
  fecha_servicio: string | null;
  id_estatus: number | null;
  emite_carnet: boolean;
  nota_aprobatoria: number;
  certificados_emitidos: number;
  certificados_pendientes_impresion: number;
  carnets_emitidos: number;
  carnets_pendientes_impresion: number;
  lotes_total: number;
  lotes_cert_impresos: number;
  lotes_carnet_impresos: number;
  participantes_facilitador_total: number;
  participantes_facilitador_aprobados: number;
  participantes_ejecucion: number;
  participantes_max_solped: number;
}

export interface ResolvedCalculatorCounts {
  certCount: number;
  certSource: CertCountSource;
  carnetCount: number;
  carnetSource: CarnetCountSource;
}

export function buildBatchId(key: LoteBatchKey): string {
  return `${key.nro_osi}::${key.id_curso}::${key.id_empresa ?? "null"}::${key.fecha_emision ?? "null"}`;
}

/**
 * Deterministic priority cascade for pending certificates & carnets:
 *
 * Certificates:
 *   1. Digitally issued certificates (unprinted) — exact source of truth
 *      (if all issued batches are already marked printed -> 0, "impreso")
 *   2. All participants uploaded by facilitador (`ejecucion_osi_participantes`)
 *   3. OSI execution estimate (`participantes_ejecucion`)
 *   4. SOLPED max estimate (`participantes_max_solped`)
 *   5. No data (0)
 *
 * Carnets PVC:
 *   1. Generated carnets (unprinted) — exact source of truth
 *      (if all carnet batches are already marked printed -> 0, "impreso")
 *   2. If course does not issue carnets (`emite_carnet === false`) -> 0, "no_aplica"
 *   3. Approved participants uploaded by facilitador (`score >= nota_aprobatoria`)
 *   4. OSI execution estimate (`participantes_ejecucion`)
 *   5. SOLPED max estimate (`participantes_max_solped`)
 *   6. No data (0)
 */
export function resolveCalculatorCounts(
  item: ImpresionCalculatorItem
): ResolvedCalculatorCounts {
  let certCount = 0;
  let certSource: CertCountSource = "sin_datos";

  if (item.certificados_emitidos > 0) {
    if (item.certificados_pendientes_impresion > 0) {
      certCount = item.certificados_pendientes_impresion;
      certSource = "certificados_emitidos";
    } else {
      certCount = 0;
      certSource = "impreso";
    }
  } else if (item.participantes_facilitador_total > 0) {
    certCount = item.participantes_facilitador_total;
    certSource = "lista_facilitador";
  } else if (item.participantes_ejecucion > 0) {
    certCount = item.participantes_ejecucion;
    certSource = "estimado_osi";
  } else if (item.participantes_max_solped > 0) {
    certCount = item.participantes_max_solped;
    certSource = "estimado_solped";
  }

  let carnetCount = 0;
  let carnetSource: CarnetCountSource = "sin_datos";

  if (item.carnets_emitidos > 0) {
    if (item.carnets_pendientes_impresion > 0) {
      carnetCount = item.carnets_pendientes_impresion;
      carnetSource = "carnets_emitidos";
    } else {
      carnetCount = 0;
      carnetSource = "impreso";
    }
  } else if (!item.emite_carnet) {
    carnetCount = 0;
    carnetSource = "no_aplica";
  } else if (item.participantes_facilitador_total > 0) {
    carnetCount = item.participantes_facilitador_aprobados;
    carnetSource = "lista_facilitador_aprobados";
  } else if (item.participantes_ejecucion > 0) {
    carnetCount = item.participantes_ejecucion;
    carnetSource = "estimado_osi";
  } else if (item.participantes_max_solped > 0) {
    carnetCount = item.participantes_max_solped;
    carnetSource = "estimado_solped";
  }

  return { certCount, certSource, carnetCount, carnetSource };
}
