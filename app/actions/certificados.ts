"use server";

import { cache } from "react";
import { revalidatePath } from "next/cache";
import { createClient, createAdminClient } from "@/utils/supabase/server";
import { toTitleCase } from "@/utils/string-utils";

import {
  CertificateGeneration,
  CertificateManagement,
  CertificateParticipant,
  CertificateFilters,
  CertificateSearchResult,
  CertificateAuditLogEntry,
  CertificateAuditAction,
  BatchUpdateData,
  BatchUpdateResult,
} from "@/types";

import { QRService } from "@/lib/qr-service";
import { getFacilitatorData } from "./facilitators";
import { getSignatureDataServer, getDefaultShaSignatureServer } from "./certificate-data";
import { hasSignatureImage } from "@/lib/sha-signature";
import { generateCarnetsForBatchAction } from "./carnets";

export interface CertificateRecord {
  id_participante?: number | null;

  id_empresa?: number | null;

  id_curso?: number | null;

  id_ciudad?: number | null;

  id_sede?: number | null;

  fecha_emision?: string | null;

  fecha_vencimiento?: string | null;

  nro_osi?: number | null; // Made optional since it's working in snapshot

  id_estado?: number | null;

  id_facilitador?: number | null;

  id_plantilla_certificado?: number | null;

  calificacion?: number;

  is_active?: boolean;

  snapshot_contenido?: string | null;

  nro_libro?: number; // Control number fields

  nro_hoja?: number;

  nro_linea?: number;

  nro_control?: number;

  uso_portal_facilitador?: boolean | null;

  created_by?: string | null;
}

export interface CertificateWithNumbers {
  id: number;

  nro_libro: number;

  nro_hoja: number;

  nro_linea: number;

  nro_control: number;
}

/**

 * Save certificate records to database for all participants

 */

export async function saveCertificatesToDatabase(
  certificateData: CertificateGeneration,

  participants: CertificateParticipant[],
): Promise<{
  success: boolean;
  message: string;
  certificateIds?: number[];
  participantIds?: number[];
  certificateNumbers?: CertificateWithNumbers[];
  savedParticipantIndices?: number[];
  failedParticipants?: { name: string; cedula?: string; reason: string }[];
}> {
  try {
    const startTime = Date.now();

    // Fetch facilitator and SHA signature in parallel — they are independent

    const updatedCertificateData = { ...certificateData };

    const fetchTasks: Promise<void>[] = [];

    // ALWAYS fetch facilitator data if facilitator_id is provided
    if (certificateData.facilitator_id) {
      fetchTasks.push(
        (async () => {
          const facilitatorData = await getFacilitatorData(
            certificateData.facilitator_id!,
          );

          if (facilitatorData) {
            updatedCertificateData.facilitator_data = facilitatorData as any;
          }
        })().catch((e) => {
          console.warn("Failed to fetch facilitator data:", e);
        }),
      );
    }

    if (!hasSignatureImage(certificateData.sha_signature_data)) {
      fetchTasks.push(
        (async () => {
          const shaSignatureData =
            (certificateData.sha_signature_id
              ? await getSignatureDataServer(certificateData.sha_signature_id)
              : null) || (await getDefaultShaSignatureServer());

          if (shaSignatureData) {
            updatedCertificateData.sha_signature_data = shaSignatureData;
            if (!updatedCertificateData.sha_signature_id && shaSignatureData.id) {
              updatedCertificateData.sha_signature_id = shaSignatureData.id.toString();
            }
          }
        })().catch((e) => {
          console.warn("Failed to fetch SHA signature data:", e);
        }),
      );
    }

    if (fetchTasks.length > 0) await Promise.all(fetchTasks);

    const afterFetchTime = Date.now();

    const supabase = await createClient();

    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();
    const actorUserId = authUser?.id ?? null;

    const osiData = updatedCertificateData.osi_data;
    if (!osiData || !certificateData.course_topic_data) {
      return {
        success: false,
        message: "OSI data and course topic data are required",
      };
    }

    // Ensure id_sede, id_ciudad, and empresa_id are resolved from v_osi_formato_completo if missing
    if (
      osiData &&
      (!osiData.empresa_id || osiData.empresa_id === 0) &&
      osiData.cliente_nombre_empresa
    ) {
      try {
        const { data: matchedComp } = await supabase
          .from("empresas")
          .select("id")
          .ilike("razon_social", osiData.cliente_nombre_empresa.trim())
          .limit(1)
          .maybeSingle();
        if (matchedComp?.id) {
          osiData.empresa_id = matchedComp.id;
        }
      } catch {
        // ignore
      }
    }

    if (
      (!osiData.id_sede ||
        !osiData.id_ciudad ||
        (!osiData.is_company_override && !osiData.empresa_id)) &&
      (osiData.nro_osi || updatedCertificateData.osi_id)
    ) {
      try {
        const rawNro = osiData.nro_osi;
        const cleanNro = rawNro
          ? String(rawNro).replace(/[^\d]/g, "")
          : null;
        let osiQuery = supabase
          .from("v_osi_formato_completo")
          .select(
            "id_sede, sede, id_ciudad_direccion_ejecucion_efectiva, id_empresa, id_estado_direccion_ejecucion_efectiva",
          );

        if (cleanNro) {
          osiQuery = osiQuery.eq("nro_osi", cleanNro);
        } else if (
          updatedCertificateData.osi_id &&
          updatedCertificateData.osi_id !== "manual"
        ) {
          osiQuery = osiQuery.eq(
            "id_osi",
            parseInt(updatedCertificateData.osi_id, 10),
          );
        }

        const { data: osiMatch } = await osiQuery.maybeSingle();
        if (osiMatch) {
          if (!osiData.id_sede && osiMatch.id_sede) {
            osiData.id_sede = osiMatch.id_sede;
            osiData.sede = osiMatch.sede;
          }
          if (
            !osiData.id_ciudad &&
            osiMatch.id_ciudad_direccion_ejecucion_efectiva
          ) {
            osiData.id_ciudad =
              osiMatch.id_ciudad_direccion_ejecucion_efectiva;
          }
          if (
            !osiData.is_company_override &&
            !osiData.empresa_id &&
            osiMatch.id_empresa
          ) {
            osiData.empresa_id = osiMatch.id_empresa;
          }
          if (
            !updatedCertificateData.id_estado &&
            osiMatch.id_estado_direccion_ejecucion_efectiva
          ) {
            updatedCertificateData.id_estado =
              osiMatch.id_estado_direccion_ejecucion_efectiva;
          }
        }
      } catch (err) {
        console.warn(
          "[saveCertificatesToDatabase] Failed to resolve OSI sede metadata fallback:",
          err,
        );
      }
    }

    const emissionDate =
      certificateData.date || new Date().toLocaleDateString("en-CA");
    const batchEmissionDate = emissionDate; // Constant for the whole batch

    const certificateIds: number[] = [];

    const participantIds: number[] = [];

    const certificateNumbers: CertificateWithNumbers[] = [];

    const savedParticipantIndices: number[] = [];

    const failedParticipants: { name: string; cedula?: string; reason: string }[] = [];

    const savedEntries: {
      participant: CertificateParticipant;
      index: number;
      participantId: number;
      certificateId: number;
      uuid?: string;
      numbers: CertificateWithNumbers;
    }[] = [];

    const beforeControlNumbersTime = Date.now();
    // 🚀 USE POSTGRESQL RPC TO GET CONTROL NUMBERS ATOMICALLY - NO MORE RACE CONDITIONS
    let nextControlNumbers = {
      nro_libro: 1,
      nro_hoja: 1,
      nro_linea: 1,
      nro_control: 1,
    };

    try {
      // First, check if there's an active control sequence configuration
      const { data: configData, error: configError } = await supabase
        .from("control_sequences")
        .select("*")
        .eq("is_active", true)
        .single();

      if (configData && !configError) {
        // Check for the absolute LAST certificate by highest nro_control
        const { data: lastCert, error: lastCertError } = await supabase
          .from("certificados")
          .select("nro_libro, nro_hoja, nro_linea, nro_control")
          .order("nro_control", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (lastCertError || !lastCert) {
          // No certificates exist yet, use the initial configuration values
          nextControlNumbers = {
            nro_libro: configData.nro_libro,
            nro_hoja: configData.nro_hoja,
            nro_linea: configData.nro_linea,
            nro_control: configData.nro_control,
          };
          console.log(
            "Using initial configuration (First Batch):",
            nextControlNumbers,
          );
        } else {
          // Certificates exist! Calculate the NEXT numbers based on the last one
          // using your 10 lines/sheet and 100 sheets/book rule
          let nextLine = lastCert.nro_linea + 1;
          let nextSheet = lastCert.nro_hoja;
          let nextBook = lastCert.nro_libro;

          if (nextLine > 10) {
            nextLine = 1;
            nextSheet += 1;
            if (nextSheet > 100) {
              nextSheet = 1;
              nextBook += 1;
            }
          }

          nextControlNumbers = {
            nro_libro: nextBook,
            nro_hoja: nextSheet,
            nro_linea: nextLine,
            nro_control: (lastCert.nro_control || 0) + 1,
          };
          console.log(
            "Calculated next sequence from last certificate:",
            nextControlNumbers,
          );
        }
      } else {
        // Fallback to RPC only if no sequence configuration exists
        const { data: controlNumbersData, error: rpcError } =
          await supabase.rpc("get_next_control_numbers", {
            batch_size: participants.length,
          });

        if (!rpcError && controlNumbersData) {
          nextControlNumbers = controlNumbersData as any;
        }
      }
    } catch (error) {
      console.warn(
        "Failed to determine next control numbers, using defaults:",
        error,
      );
    }
    const afterControlNumbersTime = Date.now();

    const beforeParticipantsLoopTime = Date.now();
    for (let i = 0; i < participants.length; i++) {
      const participant = participants[i];

      const participantId = await createOrUpdateParticipant(participant);

      if (!participantId) {
        console.error(
          "FAILED: Could not create/update participant:",
          participant.name,
        );
        failedParticipants.push({
          name: participant.name,
          cedula: participant.idNumber,
          reason: "No se pudo crear/actualizar el participante",
        });

        continue; // Skip this participant but continue with others
      }

      // Generate unique control numbers for this participant with wrapping logic
      // Assuming 10 lines per page (nro_hoja) and 100 pages per book (nro_libro)
      // This MUST match the logic in the database trigger to keep snapshots consistent
      // Use savedEntries.length so skipped participants don't leave gaps
      const seqOffset = savedEntries.length;
      let currentLine = nextControlNumbers.nro_linea + seqOffset;
      let currentSheet = nextControlNumbers.nro_hoja;
      let currentBook = nextControlNumbers.nro_libro;

      // Handle wrapping of lines to sheets
      if (currentLine > 10) {
        const extraLines = currentLine - 1;
        currentLine = (extraLines % 10) + 1;
        currentSheet =
          nextControlNumbers.nro_hoja + Math.floor(extraLines / 10);

        // Handle wrapping of sheets to books
        if (currentSheet > 100) {
          const extraSheets = currentSheet - 1;
          currentSheet = (extraSheets % 100) + 1;
          currentBook =
            nextControlNumbers.nro_libro + Math.floor(extraSheets / 100);
        }
      }

      const currentControlNumbers = {
        nro_libro: currentBook,
        nro_hoja: currentSheet,
        nro_linea: currentLine,
        nro_control: nextControlNumbers.nro_control + seqOffset,
      };

      // 2. Prepare certificate record data with proper participant ID

      const certificateRecord: CertificateRecord = {
        id_participante: participantId || null,

        id_empresa: updatedCertificateData.osi_data?.empresa_id || null,

        id_curso: updatedCertificateData.course_topic_data?.id
          ? parseInt(updatedCertificateData.course_topic_data.id)
          : null, // FK → catalogo_servicios

        id_ciudad: updatedCertificateData.osi_data?.id_ciudad || null,

        id_sede: updatedCertificateData.osi_data?.id_sede || null,

        fecha_emision: batchEmissionDate,

        fecha_vencimiento: updatedCertificateData.fecha_vencimiento || null,

        nro_osi: updatedCertificateData.osi_data?.nro_osi
          ? typeof updatedCertificateData.osi_data.nro_osi === "string"
            ? parseInt(
              updatedCertificateData.osi_data.nro_osi.replace(/[^\d]/g, ""),
            ) || null
            : updatedCertificateData.osi_data.nro_osi
          : null, // Handle string to number conversion

        id_estado: updatedCertificateData.id_estado || null,

        id_facilitador: updatedCertificateData.facilitator_id
          ? parseInt(updatedCertificateData.facilitator_id)
          : null,

        id_plantilla_certificado:
          updatedCertificateData.id_plantilla_certificado || null,

        // certificados.calificacion is INTEGER in Postgres; exact decimal score is preserved in snapshot_contenido
        calificacion:
          participant.score != null && Number.isFinite(Number(participant.score))
            ? Math.round(Number(participant.score))
            : 0,

        is_active: true, // Default value

        nro_libro: currentControlNumbers.nro_libro,

        nro_hoja: currentControlNumbers.nro_hoja,

        nro_linea: currentControlNumbers.nro_linea,

        nro_control: currentControlNumbers.nro_control,

        uso_portal_facilitador:
          updatedCertificateData.uso_verificacion_facilitador ?? null,

        created_by: actorUserId,
      };



      // Validate that we have required fields for OSI certificates

      if (!certificateRecord.id_participante) {
        console.error(
          "FAILED: Missing participant ID for certificate:",
          participant.name,
        );

        continue;
      }

      // Log warning for missing OSI number but don't fail (it's in snapshot)
      if (!certificateRecord.nro_osi) {
        console.warn(
          "WARNING: Missing OSI number for certificate:",
          participant.name,
        );
        console.warn("OSI data available:", certificateData.osi_data);
      }

      // 🚀 GENERATE SNAPSHOT BEFORE INSERT - SAVES 1 DB TRIP PER PARTICIPANT
      const updatedSnapshot = generateContentSnapshotWithControlNumbers(
        updatedCertificateData,
        participant,
        participantId,
        currentControlNumbers.nro_libro,
        currentControlNumbers.nro_hoja,
        currentControlNumbers.nro_linea,
        currentControlNumbers.nro_control,
        batchEmissionDate, // Pass constant date
      );

      // 3. Insert certificate record with snapshot already generated

      const certificateRecordWithSnapshot = {
        ...certificateRecord,
        snapshot_contenido: updatedSnapshot,
      };

      const { data: certificateInsert, error: certificateError } =
        await supabase
          .from("certificados")
          .insert(certificateRecordWithSnapshot)
          .select("id, uuid, nro_libro, nro_hoja, nro_linea, nro_control")
          .single();

      if (certificateError) {
        console.error(
          "FAILED: Certificate insertion error for participant:",
          participant.name,
          certificateError.message,
        );
        failedParticipants.push({
          name: participant.name,
          cedula: participant.idNumber,
          reason: certificateError.message || "Error al insertar certificado",
        });
        continue;
      }



      if (certificateInsert) {
        const insertedNumbers: CertificateWithNumbers = {
          id: certificateInsert.id,
          nro_libro: certificateInsert.nro_libro,
          nro_hoja: certificateInsert.nro_hoja,
          nro_linea: certificateInsert.nro_linea,
          nro_control: certificateInsert.nro_control,
        };
        certificateIds.push(certificateInsert.id);
        participantIds.push(participantId);
        certificateNumbers.push(insertedNumbers);
        savedParticipantIndices.push(i);
        savedEntries.push({
          participant,
          index: i,
          participantId,
          certificateId: certificateInsert.id,
          uuid: certificateInsert.uuid ?? undefined,
          numbers: insertedNumbers,
        });

        // Fix snapshot with actual DB-returned control numbers (trigger overwrites app-supplied values)
        let correctedSnapshot = updatedSnapshot;
        try {
          const snapshotObj = JSON.parse(updatedSnapshot);
          snapshotObj.certificado.nro_libro = certificateInsert.nro_libro;
          snapshotObj.certificado.nro_hoja = certificateInsert.nro_hoja;
          snapshotObj.certificado.nro_linea = certificateInsert.nro_linea;
          snapshotObj.certificado.nro_control = certificateInsert.nro_control;
          correctedSnapshot = JSON.stringify(snapshotObj, null, 2);
        } catch (parseError) {
          console.warn("Failed to correct snapshot control numbers:", parseError);
        }

        // 4. Generate QR code with certificate UUID (or fallback to ID) and update
        try {
          const qrIdentifier = certificateInsert.uuid || certificateInsert.id;
          const qrResult = await QRService.generateCertificateQR(
            qrIdentifier,
            {
              nro_libro: certificateInsert.nro_libro,
              nro_hoja: certificateInsert.nro_hoja,
              nro_linea: certificateInsert.nro_linea,
              nro_control: certificateInsert.nro_control,
            },
          );
          const qrCodeDataUrl = qrResult.dataUrl;

          // Update snapshot with QR code for self-contained reproducibility
          let updatedSnapshotWithQR = correctedSnapshot;
          try {
            const snapshotObj = JSON.parse(correctedSnapshot);
            snapshotObj.qr_code = qrCodeDataUrl;
            snapshotObj.qr_data = qrResult.data;
            updatedSnapshotWithQR = JSON.stringify(snapshotObj, null, 2);
          } catch (parseError) {
            console.warn("Failed to update snapshot with QR code:", parseError);
          }

          // Update certificate with QR code and updated snapshot
          const { error: updateError } = await supabase
            .from("certificados")
            .update({
              qr_code: qrCodeDataUrl || null,
              snapshot_contenido: updatedSnapshotWithQR,
            })
            .eq("id", certificateInsert.id);

          if (updateError) {
            console.warn(
              "WARNING: Failed to update certificate with QR code:",
              updateError,
            );
          }
        } catch (error) {
          console.warn(
            "WARNING: Failed to generate QR code for certificate:",
            certificateInsert.id,
            error,
          );

          // QR failed — still update snapshot with corrected control numbers
          if (correctedSnapshot !== updatedSnapshot) {
            const { error: snapshotFixError } = await supabase
              .from("certificados")
              .update({ snapshot_contenido: correctedSnapshot })
              .eq("id", certificateInsert.id);
            if (snapshotFixError) {
              console.warn("WARNING: Failed to update snapshot with corrected control numbers:", snapshotFixError);
            }
          }
        }
      }
    }

    const afterParticipantsLoopTime = Date.now();
    console.log(
      `⏱️  All participants processing time: ${afterParticipantsLoopTime - beforeParticipantsLoopTime}ms`,
    );

    const endTime = Date.now();
    console.log(
      `⏱️  TOTAL CERTIFICATE GENERATION TIME: ${endTime - startTime}ms`,
    );
    console.log(`⏱️  End time:`, new Date(endTime).toISOString());

    console.log("Certificate IDs:", certificateIds);

    if (certificateIds.length === 0) {
      console.error("FAILED: No certificates were saved to database");

      return {
        success: false,
        message: "No certificates were saved to database",
      };
    }

    // Create carnets if the course requires them
    if (
      updatedCertificateData.course_topic_data?.emite_carnet &&
      !updatedCertificateData.skip_carnets &&
      certificateIds.length > 0
    ) {
      try {
        const { saveCarnetsToDatabase } = await import("./carnets");

        // Only generate carnets for participants who approved (score >= passing_grade)
        const passingGrade = updatedCertificateData.passing_grade || 14;
        const isTeoriaPractica = Boolean(
          updatedCertificateData.course_topic_data?.evaluacion_teorica_practica ||
          participants.some(
            (p) =>
              p.tipo_evaluacion === "teoria_practica" ||
              (p.score_teorica != null && p.score_practica != null),
          ),
        );

        const eligibleSavedEntries = savedEntries.filter(({ participant }) => {
          const scoreToCheck =
            isTeoriaPractica && participant.score_promedio != null
              ? Number(participant.score_promedio)
              : Number(participant.score);
          return (
            scoreToCheck !== null &&
            scoreToCheck !== undefined &&
            !isNaN(scoreToCheck) &&
            scoreToCheck >= passingGrade
          );
        });

        // Resolve reliable internal id_osi from osi_data or lookup by nro_osi in ejecucion_osi
        let resolvedBatchOsiId: number | null = updatedCertificateData.osi_data?.id
          ? parseInt(String(updatedCertificateData.osi_data.id))
          : null;

        if (!resolvedBatchOsiId || isNaN(resolvedBatchOsiId)) {
          const rawNro = updatedCertificateData.osi_data?.nro_osi;
          if (rawNro) {
            const cleanNro = String(rawNro).replace(/[^\d]/g, "");
            if (cleanNro) {
              const { data: osiRow } = await supabase
                .from("ejecucion_osi")
                .select("id")
                .eq("nro_osi_secuencial", cleanNro)
                .limit(1)
                .maybeSingle();
              if (osiRow?.id) {
                resolvedBatchOsiId = osiRow.id;
              }
            }
          }
        }

        const carnetDataList = eligibleSavedEntries.map((entry) => ({
          id_certificado: entry.certificateId,
          id_participante: entry.participantId,
          id_empresa: updatedCertificateData.osi_data?.empresa_id || null,
          id_curso: updatedCertificateData.course_topic_data?.id
            ? parseInt(updatedCertificateData.course_topic_data.id)
            : null,
          id_osi: resolvedBatchOsiId,
          titulo_curso:
            updatedCertificateData.carnet_title?.trim() ||
            updatedCertificateData.certificate_title ||
            "",
          subtitulo_curso:
            updatedCertificateData.carnet_subtitle?.trim() ||
            updatedCertificateData.certificate_subtitle ||
            null,
          fecha_emision: batchEmissionDate,
          fecha_vencimiento: updatedCertificateData.fecha_vencimiento || null,
          nombre_participante: entry.participant.name,
          cedula_participante: entry.participant.idNumber,
          empresa_participante: updatedCertificateData.osi_data?.cliente_nombre_empresa || null,
          nro_control: entry.numbers.nro_control || 0,
          ...(entry.uuid ? { uuid: entry.uuid } : {}),
        }));

        const carnetCertificateIds = eligibleSavedEntries.map(
          (entry) => entry.certificateId,
        );

        if (carnetDataList.length > 0) {
          const carnetResult = await saveCarnetsToDatabase(
            carnetDataList,
            carnetCertificateIds,
          );

          if (carnetResult.success) {
            console.log(
              `✅ Successfully created ${carnetResult.carnetIds?.length || 0} carnets`,
            );
          } else {
            console.warn("⚠️ Failed to create carnets:", carnetResult.message);
          }
        }
      } catch (carnetError) {
        console.warn("⚠️ Error creating carnets:", carnetError);
      }
    }

    // Auto-mark "elaboracion_certificados" step in capacitacion_proceso_steps
    if (certificateIds.length > 0) {
      try {
        let resolvedOsiId: number | null = null;
        if (updatedCertificateData.osi_data?.id) {
          resolvedOsiId = parseInt(String(updatedCertificateData.osi_data.id), 10);
        } else if (
          updatedCertificateData.osi_id &&
          updatedCertificateData.osi_id !== "manual"
        ) {
          resolvedOsiId = parseInt(String(updatedCertificateData.osi_id), 10);
        }

        const rawNro = updatedCertificateData.osi_data?.nro_osi;
        const cleanNro = rawNro ? String(rawNro).replace(/[^\d]/g, "") : null;

        if (!resolvedOsiId && cleanNro) {
          const { data: ejecMatch } = await supabase
            .from("ejecucion_osi")
            .select("id")
            .eq("nro_osi_secuencial", cleanNro)
            .maybeSingle();
          if (ejecMatch?.id) {
            resolvedOsiId = ejecMatch.id;
          } else {
            const { data: osiMatch } = await supabase
              .from("v_osi_formato_completo")
              .select("id_osi")
              .eq("nro_osi", cleanNro)
              .maybeSingle();
            if (osiMatch?.id_osi) {
              resolvedOsiId = osiMatch.id_osi;
            }
          }
        }

        if (resolvedOsiId) {
          // Get the exact created_at from the first certificate inserted
          let certCreatedAt: string = new Date().toISOString();
          const { data: certRow } = await supabase
            .from("certificados")
            .select("created_at")
            .eq("id", certificateIds[0])
            .maybeSingle();
          if (certRow?.created_at) {
            certCreatedAt = certRow.created_at;
          }

          // Get sessions for this OSI
          const { data: sesionRows } = await supabase
            .from("osi_sesion")
            .select("nro_sesion")
            .eq("id_osi", resolvedOsiId);

          const sessionNumbers =
            sesionRows && sesionRows.length > 0
              ? sesionRows.map((s) => s.nro_sesion)
              : [1];

          const stepRows = sessionNumbers.map((nro) => ({
            osi_id: resolvedOsiId!,
            nro_sesion: nro,
            phase: "ejecucion" as const,
            step_key: "elaboracion_certificados",
            completed: true,
            completed_at: certCreatedAt,
          }));

          await supabase
            .from("capacitacion_proceso_steps")
            .upsert(stepRows, { onConflict: "osi_id,nro_sesion,phase,step_key" });

          const { clearSeguimientoServerCache } = await import("./capacitacion-proceso-steps");
          await clearSeguimientoServerCache();
        }
      } catch (stepErr) {
        console.warn("⚠️ Failed to auto-mark elaboracion_certificados step:", stepErr);
      }
    }

    invalidateOSIBatchesCache();
    const failedSuffix =
      failedParticipants.length > 0
        ? ` (${failedParticipants.length} no se pudieron guardar: ${failedParticipants.map((f) => f.name).join(", ")})`
        : "";
    return {
      success: true,

      message: `Successfully saved ${certificateIds.length} certificates to database${failedSuffix}`,

      certificateIds,

      participantIds,

      certificateNumbers,

      savedParticipantIndices,

      ...(failedParticipants.length > 0 ? { failedParticipants } : {}),
    };
  } catch (error) {
    console.error("FATAL ERROR in saveCertificatesToDatabase:", error);

    console.error(
      "Error stack:",
      error instanceof Error ? error.stack : "No stack trace",
    );

    return {
      success: false,

      message:
        error instanceof Error ? error.message : "Unknown error occurred",
    };
  }
}

/**

 * Create or update participant record

 */

async function createOrUpdateParticipant(
  participant: CertificateParticipant,
): Promise<number | null> {
  try {
    const supabase = await createClient();

    console.log(
      "Creating/updating participant:",
      JSON.stringify(participant, null, 2),
    );

    // Validate required fields
    if (!participant.name || !participant.idNumber) {
      console.error("FAILED: Missing required participant fields:", {
        name: participant.name,
        idNumber: participant.idNumber,
        nationality: participant.nationality,
      });
      return null;
    }

    const normalizedName = participant.name.trim().toUpperCase();
    const cleanIdNumber = participant.idNumber.trim();

    // First, try to find existing participant by cedula (primary match) - name can vary slightly

    const { data: existingParticipant, error: findError } = await supabase

      .from("participantes_certificados")

      .select("id, nombre, cedula, nacionalidad, is_active")

      .eq("cedula", cleanIdNumber)

      .maybeSingle();

    if (findError && findError.code !== "PGRST116") {
      // Not found error is ok

      console.error("FAILED: Error finding existing participant:", findError);

      return null;
    }

    if (existingParticipant) {
      console.log("Found existing participant by cedula:", {
        id: existingParticipant.id,

        nombre: existingParticipant.nombre,

        cedula: existingParticipant.cedula,

        nacionalidad: existingParticipant.nacionalidad,

        is_active: existingParticipant.is_active,
      });

      // Update the participant object with authoritative data from database
      // This ensures the snapshot matches the database record
      participant.name = existingParticipant.nombre;

      // If existing participant is inactive, reactivate them

      if (!existingParticipant.is_active) {
        console.log(
          "Reactivating inactive participant:",
          existingParticipant.id,
        );

        const { error: reactivateError } = await supabase

          .from("participantes_certificados")

          .update({ is_active: true })

          .eq("id", existingParticipant.id);

        if (reactivateError) {
          console.error(
            "FAILED: Error reactivating participant:",
            reactivateError,
          );

          return null;
        }

        console.log("SUCCESS: Reactivated participant");
      }

      // Convert old format to new format if needed

      if (
        existingParticipant.nacionalidad === "V-" ||
        existingParticipant.nacionalidad === "E-"
      ) {
        const newNacionalidad =
          existingParticipant.nacionalidad === "V-"
            ? "venezolano"
            : "extranjero";

        console.log(
          "Converting old nacionalidad format:",
          existingParticipant.nacionalidad,
          "->",
          newNacionalidad,
        );

        // Update the database record to use new format

        const { error: updateError } = await supabase

          .from("participantes_certificados")

          .update({ nacionalidad: newNacionalidad })

          .eq("id", existingParticipant.id);

        if (updateError) {
          console.warn(
            "Failed to update participant nacionalidad format:",
            updateError,
          );
        } else {
          console.log(
            "Successfully updated participant nacionalidad format in database",
          );
        }

        // Update the participant object to use the new format for snapshot generation
        participant.nationality = (
          existingParticipant.nacionalidad === "V-" ||
            existingParticipant.nacionalidad === "E-"
            ? existingParticipant.nacionalidad === "V-"
              ? "venezolano"
              : "extranjero"
            : existingParticipant.nacionalidad || "venezolano"
        ) as "venezolano" | "extranjero";

        console.log("Updated participant object for snapshot:", {
          nationality: participant.nationality,
        });

        // Return the ID with updated format for this certificate

        return existingParticipant.id;
      }

      return existingParticipant.id;
    }

    // Normalize nationality to 'venezolano' or 'extranjero'
    const normalizedNationality =
      participant.nationality === "extranjero" ? "extranjero" : "venezolano";

    // Create new participant
    console.log(
      "Creating new participant with nationality:",
      normalizedNationality,
    );
    console.log("Participant data to insert:", {
      nombre: normalizedName,
      cedula: cleanIdNumber,
      nacionalidad: normalizedNationality,
      is_active: true,
    });

    const { data: newParticipant, error: insertError } = await supabase
      .from("participantes_certificados")
      .insert({
        nombre: normalizedName,
        cedula: cleanIdNumber,
        nacionalidad: normalizedNationality,
        is_active: true, // Ensure new participants are active
      })
      .select("id")
      .single();

    console.log("Database insert result:", {
      success: !insertError,

      data: newParticipant,

      error: insertError,
    });

    if (insertError) {
      console.error("FAILED: Error creating new participant:", insertError);

      console.error(
        "Insert error details:",
        JSON.stringify(insertError, null, 2),
      );

      console.error("Supabase error code:", insertError.code);

      console.error("Supabase error message:", insertError.message);

      console.error("Supabase error details:", insertError.details);

      // Check for specific constraint violations

      if (insertError.code === "23505") {
        console.error(
          "DUPLICATE CEDULA DETECTED: Participant with this cedula already exists",
        );

        console.error("Existing participant data being used instead");

        // Try to fetch the existing participant and return their ID

        const { data: existingDupParticipant } = await supabase

          .from("participantes_certificados")

          .select("id, nombre, cedula, nacionalidad, is_active")

          .eq("cedula", cleanIdNumber)

          .single();

        if (existingDupParticipant) {
          console.log(
            "Returning existing participant ID instead:",
            existingDupParticipant.id,
          );

          return existingDupParticipant.id;
        }
      }

      return null;
    }

    console.log("SUCCESS: Created new participant:", newParticipant?.id);

    console.log("=== PARTICIPANT CREATION COMPLETE ===");

    return newParticipant?.id || null;
  } catch (error) {
    console.error("FAILED: Exception in createOrUpdateParticipant:", error);

    console.error(
      "Error stack:",
      error instanceof Error ? error.stack : "No stack trace",
    );

    return null;
  }
}

/**

 * Generate content snapshot for certificate

 */

function generateContentSnapshot(
  updatedCertificateData: CertificateGeneration,

  participant: CertificateParticipant,

  participantId: number,
  batchEmissionDate?: string,
): string {
  // Get the actual participant data from database for snapshot

  const actualParticipantData = participant;

  // Note: This function doesn't have access to existingParticipant data,

  // so we'll handle the conversion in the calling function

  const snapshot = {
    // Certificate record fields from certificados table

    certificado: {
      id_participante: participantId, // Use actual participant ID from database

      id_empresa: updatedCertificateData.osi_data?.empresa_id,

      id_curso: updatedCertificateData.course_topic_data?.id
        ? parseInt(updatedCertificateData.course_topic_data.id)
        : null, // FK → catalogo_servicios

      fecha_emision:
        batchEmissionDate ||
        updatedCertificateData.date ||
        new Date().toLocaleDateString("en-CA"), // Use provided date

      fecha_vencimiento: updatedCertificateData.fecha_vencimiento,

      nro_osi: updatedCertificateData.osi_data?.nro_osi,

      id_estado: updatedCertificateData.id_estado,

      id_facilitador: updatedCertificateData.facilitator_id,

      id_plantilla_certificado: updatedCertificateData.id_plantilla_certificado,

      calificacion: participant.score || 0,

      is_active: true, // Default value

      nro_libro: 1, // Placeholder - will be updated after database insert

      nro_hoja: 1, // Placeholder - will be updated after database insert

      nro_linea: 1, // Placeholder - will be updated after database insert

      nro_control: 1, // Placeholder - will be updated after database insert
    },

    // Participant information with proper cédula details

    participante: {
      id: participantId, // Include database participant ID

      name: participant.name.trim().toUpperCase(),

      cedula: participant.idNumber.trim(), // Store cédula properly

      nacionalidad: participant.nationality || "venezolano",

      score: participant.score != null ? Number(participant.score) : 0,
      score_pre: participant.score_pre != null ? Number(participant.score_pre) : undefined,
      score_post: participant.score_post != null ? Number(participant.score_post) : undefined,
      score_teorica: participant.score_teorica != null ? Number(participant.score_teorica) : undefined,
      score_practica: participant.score_practica != null ? Number(participant.score_practica) : undefined,
      score_promedio: participant.score_promedio != null ? Number(participant.score_promedio) : undefined,
      tipo_evaluacion: participant.tipo_evaluacion || undefined,

      cedula_completa: (() => {
        const rawId = (participant.idNumber || "").trim();
        const hasEPrefix = /^[eE][\s\-:]*/.test(rawId);
        const cleanId = rawId.replace(/^[veVE][\s\-:]*/i, "").trim();
        const prefix =
          hasEPrefix || participant.nationality === "extranjero" ? "E-" : "V-";
        return `Cédula: ${prefix}${cleanId || rawId}`;
      })(),
    },

    // Certificate details

    certificado_detalles: {
      title: updatedCertificateData.certificate_title,

      subtitle: updatedCertificateData.certificate_subtitle,

      carnet_title: updatedCertificateData.carnet_title?.trim() || null,

      carnet_subtitle: updatedCertificateData.carnet_subtitle?.trim() || null,

      course_content: updatedCertificateData.course_content,

      skip_carnets: updatedCertificateData.skip_carnets === true,

      date: updatedCertificateData.date,

      location: updatedCertificateData.location,

      horas_estimadas: updatedCertificateData.horas_estimadas,

      passing_grade: updatedCertificateData.passing_grade,
    },

    // OSI information

    osi: {
      id_osi: updatedCertificateData.osi_data?.id
        ? parseInt(String(updatedCertificateData.osi_data.id))
        : null,

      nro_osi: updatedCertificateData.osi_data?.nro_osi,

      cliente_nombre_empresa:
        updatedCertificateData.osi_data?.cliente_nombre_empresa,

      tema: updatedCertificateData.osi_data?.tema,

      detalle_capacitacion:
        updatedCertificateData.osi_data?.detalle_capacitacion,

      empresa_id: updatedCertificateData.osi_data?.empresa_id,

      id_ciudad: updatedCertificateData.osi_data?.id_ciudad || null,

      id_sede: updatedCertificateData.osi_data?.id_sede || null,

      sede: updatedCertificateData.osi_data?.sede || null,

      direccion_ejecucion: updatedCertificateData.osi_data?.direccion_ejecucion,
    },

    // Course information

    curso: {
      name: updatedCertificateData.course_topic_data?.name,

      id: updatedCertificateData.course_topic_data?.id,

      contenido: updatedCertificateData.course_topic_data?.contenido_curso,

      nota_aprobatoria:
        updatedCertificateData.course_topic_data?.nota_aprobatoria,

      emite_carnet: updatedCertificateData.course_topic_data?.emite_carnet,
      evaluacion_teorica_practica: updatedCertificateData.course_topic_data?.evaluacion_teorica_practica || false,
    },

    // Template and signatures

    plantilla: {
      id_plantilla_certificado: updatedCertificateData.id_plantilla_certificado,

      archivo_plantilla_certificado:
        updatedCertificateData.plantilla_certificado_archivo,

      id_plantilla_curso: updatedCertificateData.course_template_id,
    },

    firmas: {
      facilitator_id: updatedCertificateData.facilitator_id,

      facilitator_data: updatedCertificateData.facilitator_data,

      sha_signature_id: updatedCertificateData.sha_signature_id,

      sha_signature_data: (updatedCertificateData as any).sha_signature_data ?? null,
    },
  };

  return JSON.stringify(snapshot, null, 2);
}

/**

 * Generate content snapshot for certificate with actual control numbers

 */

function generateContentSnapshotWithControlNumbers(
  certificateData: CertificateGeneration,

  participant: CertificateParticipant,

  participantId: number,

  nro_libro: number,

  nro_hoja: number,

  nro_linea: number,

  nro_control: number,
  batchEmissionDate?: string,
): string {
  const snapshot = {
    // Certificate record fields from certificados table

    certificado: {
      id_participante: participantId, // Use actual participant ID from database

      id_empresa: certificateData.osi_data?.empresa_id,

      id_curso: certificateData.course_topic_data?.id
        ? parseInt(certificateData.course_topic_data.id)
        : null, // FK → catalogo_servicios

      fecha_emision:
        batchEmissionDate ||
        certificateData.date ||
        new Date().toLocaleDateString("en-CA"), // Use provided date

      fecha_vencimiento: certificateData.fecha_vencimiento,

      nro_osi: certificateData.osi_data?.nro_osi,

      id_estado: certificateData.id_estado,

      id_facilitador: certificateData.facilitator_id,

      id_plantilla_certificado: certificateData.id_plantilla_certificado,

      calificacion: participant.score || 0,

      is_active: true, // Default value

      nro_libro: nro_libro, // Actual value from database

      nro_hoja: nro_hoja, // Actual value from database

      nro_linea: nro_linea, // Actual value from database

      nro_control: nro_control, // Actual value from database
    },

    // Participant information with proper cédula details

    participante: {
      id: participantId, // Include database participant ID

      name: participant.name.trim().toUpperCase(),

      cedula: participant.idNumber.trim(), // Store cédula properly

      nacionalidad: participant.nationality || "venezolano",

      score: participant.score != null ? Number(participant.score) : 0,
      score_pre: participant.score_pre != null ? Number(participant.score_pre) : undefined,
      score_post: participant.score_post != null ? Number(participant.score_post) : undefined,
      score_teorica: participant.score_teorica != null ? Number(participant.score_teorica) : undefined,
      score_practica: participant.score_practica != null ? Number(participant.score_practica) : undefined,
      score_promedio: participant.score_promedio != null ? Number(participant.score_promedio) : undefined,
      tipo_evaluacion: participant.tipo_evaluacion || undefined,

      cedula_completa: (() => {
        const rawId = (participant.idNumber || "").trim();
        const hasEPrefix = /^[eE][\s\-:]*/.test(rawId);
        const cleanId = rawId.replace(/^[veVE][\s\-:]*/i, "").trim();
        const prefix =
          hasEPrefix || participant.nationality === "extranjero" ? "E-" : "V-";
        return `Cédula: ${prefix}${cleanId || rawId}`;
      })(),
    },

    // Certificate details

    certificado_detalles: {
      title: certificateData.certificate_title,

      subtitle: certificateData.certificate_subtitle,

      carnet_title: certificateData.carnet_title?.trim() || null,

      carnet_subtitle: certificateData.carnet_subtitle?.trim() || null,

      course_content: certificateData.course_content,

      skip_carnets: certificateData.skip_carnets === true,

      date: certificateData.date,

      location: certificateData.location,

      horas_estimadas: certificateData.horas_estimadas,

      passing_grade: certificateData.passing_grade,
    },

    // OSI information (from v_osi_formato_completo)

    osi: {
      id_osi: certificateData.osi_data?.id
        ? parseInt(certificateData.osi_data.id)
        : null, // ejecucion_osi.id integer

      nro_osi: certificateData.osi_data?.nro_osi,

      cliente_nombre_empresa: certificateData.osi_data?.cliente_nombre_empresa,

      tipo_servicio: certificateData.osi_data?.tipo_servicio,

      ejecutivo_negocios: certificateData.osi_data?.ejecutivo_negocios,

      id_ciudad: certificateData.osi_data?.id_ciudad || null,

      id_sede: certificateData.osi_data?.id_sede || null,

      sede: certificateData.osi_data?.sede || null,

      detalle_capacitacion: certificateData.osi_data?.detalle_capacitacion,

      empresa_id: certificateData.osi_data?.empresa_id,

      direccion_ejecucion: certificateData.osi_data?.direccion_ejecucion,

      fecha_ejecucion1: certificateData.osi_data?.fecha_ejecucion1,

      fecha_ejecucion2: certificateData.osi_data?.fecha_ejecucion2,
    },

    // Course information

    curso: {
      name: certificateData.course_topic_data?.name,

      id: certificateData.course_topic_data?.id, // catalogo_servicios.id

      contenido: certificateData.course_topic_data?.contenido_curso,

      nota_aprobatoria: certificateData.course_topic_data?.nota_aprobatoria,

      emite_carnet: certificateData.course_topic_data?.emite_carnet,
    },

    // Template and signatures

    plantilla: {
      id_plantilla_certificado: certificateData.id_plantilla_certificado,

      archivo_plantilla_certificado:
        certificateData.plantilla_certificado_archivo,
    },

    firmas: {
      facilitator_id: certificateData.facilitator_id,

      facilitator_data: certificateData.facilitator_data,

      sha_signature_id: certificateData.sha_signature_id,

      sha_signature_data: (certificateData as any).sha_signature_data ?? null, // Full data for PDF recreation
    },

    // Metadata

    metadatos: {
      generated_at: new Date().toISOString(),

      generated_by: "certificate_generation_system",
    },
  };

  return JSON.stringify(snapshot, null, 2);
}

/**
 * Get all certificates for an OSI including snapshots
 */
export async function getCertificatesByOSIAction(osiId: string | number) {
  try {
    const supabase = await createClient();

    // Extract numeric OSI ID from either string or number input
    let nro_osi: number | null = null;

    if (typeof osiId === "string") {
      const numericPart = parseInt(osiId.replace(/[^\d]/g, ""));
      if (!isNaN(numericPart)) {
        nro_osi = numericPart;
      }
    } else {
      nro_osi = osiId;
    }

    let query = supabase
      .from("certificados")
      .select(
        `
        *,
        participantes_certificados(*),
        catalogo_servicios(nombre, emite_carnet),
        empresas(razon_social),
        carnets(id, is_active, titulo_curso, subtitulo_curso, snapshot_contenido)
      `,
      )
      .eq("is_active", true);

    if (nro_osi !== null && !isNaN(nro_osi)) {
      query = query.eq("nro_osi", nro_osi);
    } else {
      return { success: false, message: "Invalid OSI ID" };
    }

    const { data, error } = await query.order("created_at", { ascending: false });

    if (error) {
      console.error("Error fetching certificates by OSI:", error);
      return { success: false, message: error.message };
    }

    return { success: true, certificates: data || [] };
  } catch (err) {
    console.error("Unexpected error in getCertificatesByOSIAction:", err);
    return { success: false, message: "Internal server error" };
  }
}

/**
 * Get previous participants for an OSI and course
 */
export async function getPreviousParticipantsByOSIAction(
  nro_osi: number,
  courseId: number,
) {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("certificados")
      .select(
        `
        calificacion,
        nro_control,
        participantes_certificados!inner (
          nombre,
          cedula,
          nacionalidad
        )
      `,
      )
      .eq("nro_osi", nro_osi)
      .eq("id_curso", courseId)
      .eq("is_active", true)
      .order("nro_control", { ascending: true });

    if (error) {
      console.error("Error fetching previous participants:", error);
      return { success: false, message: error.message };
    }

    const participants = (data || []).map((cert: any) => ({
      participant_name: cert.participantes_certificados?.nombre || "",
      participant_id_number: cert.participantes_certificados?.cedula || "",
      participant_id_type:
        cert.participantes_certificados?.nacionalidad === "extranjero" ||
          cert.participantes_certificados?.cedula?.startsWith("E")
          ? "E-"
          : "V-",
      participant_nationality: cert.participantes_certificados?.nacionalidad,
      score: cert.calificacion || 0,
      control_number: cert.nro_control?.toString() || "",
    }));

    return { success: true, data: participants };
  } catch (error) {
    console.error(
      "Unexpected error in getPreviousParticipantsByOSIAction:",
      error,
    );
    return {
      success: false,
      message: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

/**
 * Check if OSI has any certificates (for immediate badge display in manual mode)
 */
export async function checkOSIHasAnyCertificatesAction(osiNumber: string) {
  try {
    const supabase = await createClient();
    const nroOsiNum = parseInt(osiNumber.replace(/[^\d]/g, ""));

    if (isNaN(nroOsiNum)) {
      return {
        success: false,
        has_certificates: false,
        count: 0,
      };
    }

    const { data, error } = await supabase
      .from("certificados")
      .select("id")
      .eq("nro_osi", nroOsiNum)
      .eq("is_active", true);

    if (error) {
      console.error("Error checking OSI certificates:", error);
      return {
        success: false,
        has_certificates: false,
        count: 0,
      };
    }

    return {
      success: true,
      has_certificates: data && data.length > 0,
      count: data?.length || 0,
    };
  } catch (error) {
    console.error(
      "Unexpected error in checkOSIHasAnyCertificatesAction:",
      error,
    );
    return {
      success: false,
      has_certificates: false,
      count: 0,
    };
  }
}

/**
 * Check if OSI has certificates for a specific course (for refined warning in manual mode)
 */
export async function checkOSIHasCertificatesForCourseAction(
  osiNumber: string,
  courseId: number,
) {
  try {
    const supabase = await createClient();
    const nroOsiNum = parseInt(osiNumber.replace(/[^\d]/g, ""));

    if (isNaN(nroOsiNum) || isNaN(courseId)) {
      return {
        success: false,
        has_certificates: false,
        count: 0,
      };
    }

    const { data, error } = await supabase
      .from("certificados")
      .select("id")
      .eq("nro_osi", nroOsiNum)
      .eq("id_curso", courseId)
      .eq("is_active", true);

    if (error) {
      console.error("Error checking OSI course certificates:", error);
      return {
        success: false,
        has_certificates: false,
        count: 0,
      };
    }

    return {
      success: true,
      has_certificates: data && data.length > 0,
      count: data?.length || 0,
    };
  } catch (error) {
    console.error(
      "Unexpected error in checkOSIHasCertificatesForCourseAction:",
      error,
    );
    return {
      success: false,
      has_certificates: false,
      count: 0,
    };
  }
}

/**
 * Get available certificate templates
 */

export async function getCertificateTemplates(): Promise<
  { id: number; nombre: string }[]
> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase

      .from("plantillas_certificados")

      .select("id, nombre")

      .eq("is_active", true)

      .order("nombre");

    if (error) {
      return [];
    }

    return data || [];
  } catch (error) {
    return [];
  }
}

/**

 * Get certificate by ID for verification

 */

export async function getCertificateById(
  certificateId: number | string,
): Promise<any | null> {
  try {
    const supabase = await createClient();

    const isUuid =
      typeof certificateId === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        certificateId,
      );

    let query = supabase
      .from("certificados")
      .select(
        `
        *,
        participantes_certificados (
          id,
          nombre,
          cedula,
          nacionalidad
        ),
        catalogo_servicios (
          id,
          nombre,
          contenido_curso,
          carga_horaria_std,
          nota_aprobatoria,
          emite_carnet
        ),
        empresas (
          id,
          razon_social,
          rif
        )
      `,
      )
      .eq("is_active", true);

    if (isUuid) {
      query = query.eq("uuid", certificateId);
    } else {
      const numericId =
        typeof certificateId === "number"
          ? certificateId
          : parseInt(certificateId, 10);
      if (isNaN(numericId)) return null;
      query = query.eq("id", numericId);
    }

    let { data, error } = await query.maybeSingle();

    // Fallback: If not found by numeric ID, try searching by nro_control
    if (!data && !error && !isUuid) {
      const numericId =
        typeof certificateId === "number"
          ? certificateId
          : parseInt(certificateId, 10);
      console.log(
        `Certificate not found by ID ${certificateId}, trying nro_control...`,
      );
      const { data: fallbackData, error: fallbackError } = await supabase
        .from("certificados")
        .select(
          `
          *,
          participantes_certificados (
            id,
            nombre,
            cedula,
            nacionalidad
          ),
          catalogo_servicios (
            id,
            nombre,
            contenido_curso,
            carga_horaria_std,
            nota_aprobatoria,
            emite_carnet
          ),
          empresas (
            id,
            razon_social,
            rif
          )
        `,
        )
        .eq("nro_control", numericId)
        .eq("is_active", true)
        .maybeSingle();

      if (fallbackData) {
        console.log(`✅ Certificate found by nro_control: ${certificateId}`);
        data = fallbackData;
      }
      if (fallbackError) {
        error = fallbackError;
      }
    }

    if (error || !data) {
      return null;
    }

    // Parse snapshot_contenido if it exists

    let parsedSnapshot = null;

    if (data.snapshot_contenido) {
      try {
        parsedSnapshot = JSON.parse(data.snapshot_contenido);
      } catch (parseError) {
        console.warn(
          "Failed to parse snapshot content for certificate:",
          certificateId,
        );
      }
    }

    return {
      ...data,

      parsed_snapshot: parsedSnapshot,
    };
  } catch (error) {
    console.error("Error fetching certificate:", error);

    return null;
  }
}

/**

 * Verify certificate by ID using QR service

 */

export async function verifyCertificate(
  certificateId: number | string,
): Promise<{ isValid: boolean; certificate?: any; error?: string }> {
  try {
    const certificate = await getCertificateById(certificateId);

    if (!certificate) {
      return {
        isValid: false,

        error: "Certificate not found or inactive",
      };
    }

    // Use QR service to create verification data

    const verificationData = QRService.createVerificationData(
      true,
      certificate,
    );

    return {
      isValid: verificationData.isValid,

      certificate: verificationData.certificate,
    };
  } catch (error) {
    return {
      isValid: false,

      error: error instanceof Error ? error.message : "Verification failed",
    };
  }
}

/**

 * Get default active certificate template (first active template)

 */

export async function getDefaultCertificateTemplate(): Promise<{
  id: number;
  nombre: string;
} | null> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase

      .from("plantillas_certificados")

      .select("id, nombre")

      .eq("is_active", true)

      .order("created_at", { ascending: true })

      .limit(1)

      .single();

    if (error) {
      return null;
    }

    return data;
  } catch (error) {
    return null;
  }
}

/**

 * Get Venezuelan states for certificate records

 */

export async function getVenezuelanStates(): Promise<
  { id: number; nombre_estado: string }[]
> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase

      .from("cat_estados_venezuela")

      .select("id, nombre_estado")

      .order("nombre_estado");

    if (error) {
      return [];
    }

    return data || [];
  } catch (error) {
    return [];
  }
}

/**
 * Update content snapshot for certificate with actual control numbers
 */
function updateContentSnapshotWithControlNumbers(
  existingSnapshot: string,
  controlNumbers: CertificateWithNumbers,
): string {
  try {
    const snapshot = JSON.parse(existingSnapshot);

    // Update certificate record fields
    if (snapshot.certificado) {
      snapshot.certificado.nro_libro = controlNumbers.nro_libro;
      snapshot.certificado.nro_hoja = controlNumbers.nro_hoja;
      snapshot.certificado.nro_linea = controlNumbers.nro_linea;
      snapshot.certificado.nro_control = controlNumbers.nro_control;
    }

    return JSON.stringify(snapshot);
  } catch (error) {
    console.error("Error updating snapshot with control numbers:", error);
    return existingSnapshot;
  }
}

/**
 * Get certificate by ID for editing
 */
export const getCertificateForEdit = cache(async (certificateId: number) => {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("certificados")
      .select(
        `
        *,
        participantes_certificados(*),
        catalogo_servicios(*),
        empresas(*)
      `,
      )
      .eq("id", certificateId)
      .single();

    if (error) throw error;

    // Parse snapshot to get original generation data if available
    let snapshotData = null;
    if (data.snapshot_contenido) {
      try {
        snapshotData = JSON.parse(data.snapshot_contenido);
      } catch (e) {
        console.warn("Failed to parse snapshot for edit:", certificateId);
      }
    }

    return {
      certificate: data,
      snapshot: snapshotData,
    };
  } catch (error) {
    console.error("Error fetching certificate for edit:", error);
    return null;
  }
});

/**
 * Resolve the target `participantes_certificados` row when editing a certificate.
 * - If the target cédula already exists, link to that participant (and keep
 *   its name/nationality/active flag in sync) instead of failing on the
 *   `participantes_certificados_cedula_key` unique constraint.
 * - If the target cédula is new and no other certificate references the old
 *   participant, update that participant in place.
 * - If the old participant is shared by other certificates, insert a new
 *   participant row so other certificates are never mutated.
 */
async function resolveParticipantForCertificateEdit(
  supabase: Awaited<ReturnType<typeof createClient>>,
  certificateId: number,
  currentParticipantId: number | null,
  participant: CertificateParticipant,
): Promise<{
  participantId: number;
  normalizedParticipant: CertificateParticipant;
}> {
  const trimmedName = (participant.name || "").trim().toUpperCase();
  const rawIdNumber = (participant.idNumber || "").trim();
  const cleanCedula =
    rawIdNumber.replace(/^[VEve][-\s:]+/, "").trim() || rawIdNumber;
  const normalizedNationality: "venezolano" | "extranjero" =
    participant.nationality === "extranjero" ||
    /^[eE][-\s:]+/.test(rawIdNumber)
      ? "extranjero"
      : "venezolano";

  if (!trimmedName || !cleanCedula) {
    throw new Error("Nombre y cédula del participante son requeridos");
  }

  const normalizedParticipant: CertificateParticipant = {
    ...participant,
    name: trimmedName,
    idNumber: cleanCedula,
    nationality: normalizedNationality,
  };

  const { data: existingByCedula, error: findCedulaError } = await supabase
    .from("participantes_certificados")
    .select("id, nombre, cedula, nacionalidad, is_active")
    .eq("cedula", cleanCedula)
    .maybeSingle();

  if (findCedulaError) {
    throw findCedulaError;
  }

  if (existingByCedula) {
    const needsSync =
      existingByCedula.nombre !== trimmedName ||
      existingByCedula.nacionalidad !== normalizedNationality ||
      !existingByCedula.is_active;

    if (needsSync) {
      const { error: syncError } = await supabase
        .from("participantes_certificados")
        .update({
          nombre: trimmedName,
          nacionalidad: normalizedNationality,
          is_active: true,
        })
        .eq("id", existingByCedula.id);

      if (syncError) {
        throw syncError;
      }
    }

    return {
      participantId: existingByCedula.id,
      normalizedParticipant,
    };
  }

  let hasOtherCertificates = false;
  if (currentParticipantId != null) {
    const { data: otherCerts, error: otherCertsError } = await supabase
      .from("certificados")
      .select("id")
      .eq("id_participante", currentParticipantId)
      .neq("id", certificateId)
      .limit(1);

    if (otherCertsError) {
      throw otherCertsError;
    }
    hasOtherCertificates = (otherCerts?.length ?? 0) > 0;
  }

  if (currentParticipantId != null && !hasOtherCertificates) {
    const { error: updateError } = await supabase
      .from("participantes_certificados")
      .update({
        nombre: trimmedName,
        cedula: cleanCedula,
        nacionalidad: normalizedNationality,
        is_active: true,
      })
      .eq("id", currentParticipantId);

    if (updateError) {
      throw updateError;
    }

    return {
      participantId: currentParticipantId,
      normalizedParticipant,
    };
  }

  const { data: newParticipant, error: insertError } = await supabase
    .from("participantes_certificados")
    .insert({
      nombre: trimmedName,
      cedula: cleanCedula,
      nacionalidad: normalizedNationality,
      is_active: true,
    })
    .select("id")
    .single();

  if (insertError) {
    if (insertError.code === "23505") {
      const { data: concurrentParticipant, error: refetchError } =
        await supabase
          .from("participantes_certificados")
          .select("id")
          .eq("cedula", cleanCedula)
          .single();

      if (refetchError || !concurrentParticipant) {
        throw refetchError || insertError;
      }

      return {
        participantId: concurrentParticipant.id,
        normalizedParticipant,
      };
    }
    throw insertError;
  }

  return {
    participantId: newParticipant.id,
    normalizedParticipant,
  };
}

/**
 * Update an existing certificate record
 */
export async function updateCertificateAction(
  certificateId: number,
  certificateData: CertificateGeneration,
  participant: CertificateParticipant,
) {
  try {
    const supabase = await createClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();
    const actorUserId = authUser?.id ?? null;

    // 1. Get existing certificate to keep control numbers and fallback signature data
    const { data: existingCert, error: getError } = await supabase
      .from("certificados")
      .select("nro_libro, nro_hoja, nro_linea, nro_control, id_participante, nro_osi, snapshot_contenido")
      .eq("id", certificateId)
      .single();

    if (getError || !existingCert) {
      throw new Error("Certificate not found");
    }

    // Preserve or enrich sha_signature_data so editing never strips the SHA signature
    let updatedCertificateData = certificateData;
    if (!hasSignatureImage((certificateData as any).sha_signature_data)) {
      let resolvedShaData: any = null;
      if (certificateData.sha_signature_id && existingCert.snapshot_contenido) {
        try {
          const prevSnap = JSON.parse(existingCert.snapshot_contenido);
          if (
            hasSignatureImage(prevSnap?.firmas?.sha_signature_data) &&
            String(prevSnap.firmas.sha_signature_id) === String(certificateData.sha_signature_id)
          ) {
            resolvedShaData = prevSnap.firmas.sha_signature_data;
          }
        } catch {
          // Ignore malformed previous snapshot
        }
      }

      if (!resolvedShaData) {
        resolvedShaData =
          (certificateData.sha_signature_id
            ? await getSignatureDataServer(certificateData.sha_signature_id.toString())
            : null) || (await getDefaultShaSignatureServer());
      }

      if (resolvedShaData) {
        updatedCertificateData = {
          ...certificateData,
          sha_signature_id:
            certificateData.sha_signature_id || resolvedShaData.id?.toString(),
          sha_signature_data: resolvedShaData,
        } as CertificateGeneration;
      }
    }

    // 2. Resolve/update participant safely (handles cédula reassignment & shared participants)
    const {
      participantId: resolvedParticipantId,
      normalizedParticipant,
    } = await resolveParticipantForCertificateEdit(
      supabase,
      certificateId,
      existingCert.id_participante,
      participant,
    );

    // 3. Generate updated snapshot using the resolved participant ID
    const updatedSnapshot = generateContentSnapshot(
      updatedCertificateData,
      normalizedParticipant,
      resolvedParticipantId,
    );

    // 4. Update the snapshot with the actual control numbers (which we want to preserve)
    const finalSnapshot = updateContentSnapshotWithControlNumbers(
      updatedSnapshot,
      {
        id: certificateId,
        nro_libro: existingCert.nro_libro,
        nro_hoja: existingCert.nro_hoja,
        nro_linea: existingCert.nro_linea,
        nro_control: existingCert.nro_control,
      },
    );

    // 5. Update the record
    const { error: updateError } = await supabase
      .from("certificados")
      .update({
        id_participante: resolvedParticipantId,
        id_empresa: certificateData.osi_data?.empresa_id || null,
        id_curso: certificateData.course_topic_data?.id
          ? parseInt(certificateData.course_topic_data.id)
          : null,
        id_ciudad: certificateData.osi_data?.id_ciudad || null,
        id_sede: certificateData.osi_data?.id_sede || null,
        fecha_emision: certificateData.date,
        fecha_vencimiento: certificateData.fecha_vencimiento || null,
        nro_osi: certificateData.osi_data?.nro_osi
          ? typeof certificateData.osi_data.nro_osi === "string"
            ? parseInt(
              certificateData.osi_data.nro_osi.replace(/[^\d]/g, ""),
            ) || null
            : certificateData.osi_data.nro_osi
          : null,
        id_facilitador: certificateData.facilitator_id
          ? parseInt(certificateData.facilitator_id)
          : null,
        id_plantilla_certificado:
          certificateData.id_plantilla_certificado || null,
        calificacion:
          participant.score != null && Number.isFinite(Number(participant.score))
            ? Math.round(Number(participant.score))
            : 0,
        snapshot_contenido: finalSnapshot,
        uso_portal_facilitador:
          certificateData.uso_verificacion_facilitador === undefined
            ? undefined
            : certificateData.uso_verificacion_facilitador,
        updated_by: actorUserId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", certificateId);

    if (updateError) throw updateError;

    // 5b. Update carnet if course emits it and participant approved
    const participantScore =
      participant.score != null ? Number(participant.score) : 0;
    const passingGrade =
      certificateData.passing_grade ??
      certificateData.course_topic_data?.nota_aprobatoria ??
      14;
    const isPassing = participantScore >= passingGrade;

    if (
      certificateData.course_topic_data?.emite_carnet &&
      !certificateData.skip_carnets &&
      isPassing
    ) {
      try {
        let editOsiId: number | null = certificateData.osi_data?.id
          ? parseInt(String(certificateData.osi_data.id))
          : null;

        if (!editOsiId || isNaN(editOsiId)) {
          // 1. Try to preserve existing carnet's id_osi if already set
          const { data: currentCarnet } = await supabase
            .from("carnets")
            .select("id_osi")
            .eq("id_certificado", certificateId)
            .maybeSingle();

          if (currentCarnet?.id_osi) {
            editOsiId = currentCarnet.id_osi;
          } else {
            // 2. Resolve from nro_osi via ejecucion_osi
            const rawNro =
              certificateData.osi_data?.nro_osi ||
              (existingCert as any)?.nro_osi;
            if (rawNro) {
              const cleanNro = String(rawNro).replace(/[^\d]/g, "");
              if (cleanNro) {
                const { data: osiRow } = await supabase
                  .from("ejecucion_osi")
                  .select("id")
                  .eq("nro_osi_secuencial", cleanNro)
                  .limit(1)
                  .maybeSingle();
                if (osiRow?.id) {
                  editOsiId = osiRow.id;
                }
              }
            }
          }
        }

        const { updateCarnetAction } = await import("./carnets");
        await updateCarnetAction(certificateId, {
          id_certificado: certificateId,
          id_participante: resolvedParticipantId,
          id_empresa: certificateData.osi_data?.empresa_id || null,
          id_curso: certificateData.course_topic_data?.id
            ? parseInt(certificateData.course_topic_data.id)
            : null,
          id_osi: editOsiId,
          titulo_curso:
            certificateData.carnet_title?.trim() ||
            certificateData.certificate_title ||
            "",
          subtitulo_curso:
            certificateData.carnet_subtitle?.trim() ||
            certificateData.certificate_subtitle ||
            null,
          fecha_emision: certificateData.date || "",
          fecha_vencimiento: certificateData.fecha_vencimiento || null,
          nombre_participante: normalizedParticipant.name,
          cedula_participante: normalizedParticipant.idNumber,
          empresa_participante: participant.company || null,
          nro_control: existingCert.nro_control,
          id_plantilla_carnet: certificateData.id_plantilla_carnet,
        });

        // Ensure carnet is active
        await supabase
          .from("carnets")
          .update({ is_active: true })
          .eq("id_certificado", certificateId);
      } catch (carnetErr) {
        console.warn(
          "Non-fatal: Failed to update carnet during certificate edit",
          carnetErr,
        );
      }
    } else {
      // If participant did not pass, or carnet is skipped/not emitted by course,
      // deactivate any existing carnet linked to this certificate
      try {
        await supabase
          .from("carnets")
          .update({ is_active: false })
          .eq("id_certificado", certificateId);
      } catch (carnetDeactErr) {
        console.warn(
          "Non-fatal: Failed to deactivate carnet on certificate edit",
          carnetDeactErr,
        );
      }
    }

    // 6. Regenerate QR code if needed
    try {
      const qrResult = await QRService.generateCertificateQR(certificateId, {
        nro_libro: existingCert.nro_libro,
        nro_hoja: existingCert.nro_hoja,
        nro_linea: existingCert.nro_linea,
        nro_control: existingCert.nro_control,
      });

      // Update snapshot with QR code for self-contained reproducibility
      let snapshotWithQR = finalSnapshot;
      try {
        const snapshotObj = JSON.parse(finalSnapshot);
        snapshotObj.qr_code = qrResult.dataUrl;
        snapshotObj.qr_data = qrResult.data;
        snapshotWithQR = JSON.stringify(snapshotObj, null, 2);
      } catch (parseError) {
        console.warn(
          "Failed to update snapshot with QR code during edit:",
          parseError,
        );
      }

      await supabase
        .from("certificados")
        .update({
          qr_code: qrResult.dataUrl || null,
          snapshot_contenido: snapshotWithQR,
        })
        .eq("id", certificateId);
    } catch (qrErr) {
      console.warn("Non-fatal: Failed to regenerate QR during update", qrErr);
    }

    return { success: true, message: "Certificate updated successfully" };
  } catch (error) {
    console.error("Error updating certificate:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

/**
 * Lightweight inline update of a certificate's score (calificacion).
 * Updates both the `certificados.calificacion` DB column and the score
 * fields stored inside `snapshot_contenido` JSON (`certificado.calificacion`
 * and `participante.score`). Grading scale is 0-20.
 */
export async function updateCertificateScoreAction(
  certificateId: number,
  newScore: number,
): Promise<{ success: boolean; message: string }> {
  try {
    if (
      !Number.isFinite(newScore) ||
      newScore < 0 ||
      newScore > 20
    ) {
      return {
        success: false,
        message: "La calificación debe estar entre 0 y 20.",
      };
    }

    const supabase = await createClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();
    const actorUserId = authUser?.id ?? null;

    // 1. Fetch existing snapshot to patch score fields
    const { data: existingCert, error: getError } = await supabase
      .from("certificados")
      .select("snapshot_contenido")
      .eq("id", certificateId)
      .single();

    if (getError || !existingCert) {
      throw new Error("Certificate not found");
    }

    const roundedScore = Math.round(newScore * 10) / 10;
    const dbScore = Math.round(newScore);

    // 2. Patch snapshot JSON score fields (defensive, like batchUpdateCertificatesAction)
    let finalSnapshot = existingCert.snapshot_contenido;
    if (existingCert.snapshot_contenido) {
      try {
        const snapshotObj = JSON.parse(existingCert.snapshot_contenido);
        if (snapshotObj.certificado) {
          snapshotObj.certificado.calificacion = roundedScore;
        }
        if (snapshotObj.participante) {
          snapshotObj.participante.score = roundedScore;
        }
        finalSnapshot = JSON.stringify(snapshotObj, null, 2);
      } catch (e) {
        console.warn(
          `Failed to patch snapshot score for cert ${certificateId}`,
        );
      }
    }

    // 3. Update the DB record (certificados.calificacion is INTEGER in Postgres)
    const { error: updateError } = await supabase
      .from("certificados")
      .update({
        calificacion: dbScore,
        updated_by: actorUserId,
        updated_at: new Date().toISOString(),
        ...(finalSnapshot !== existingCert.snapshot_contenido
          ? { snapshot_contenido: finalSnapshot }
          : {}),
      })
      .eq("id", certificateId);

    if (updateError) throw updateError;

    // 4. Synchronize carnet active status based on passing grade
    try {
      let passingGrade = 14;
      if (existingCert.snapshot_contenido) {
        try {
          const snap = JSON.parse(existingCert.snapshot_contenido);
          passingGrade =
            snap?.certificado_detalles?.passing_grade ??
            snap?.curso?.nota_aprobatoria ??
            14;
        } catch {
          // ignore parsing error
        }
      }

      if (roundedScore < passingGrade) {
        // Deactivate carnet if it exists
        await supabase
          .from("carnets")
          .update({ is_active: false })
          .eq("id_certificado", certificateId);
      } else {
        // Reactivate carnet if it exists
        await supabase
          .from("carnets")
          .update({ is_active: true })
          .eq("id_certificado", certificateId);
      }
    } catch (carnetSyncErr) {
      console.warn(
        "Non-fatal: Failed to sync carnet status on score update:",
        carnetSyncErr,
      );
    }

    return {
      success: true,
      message: "Calificación actualizada correctamente.",
    };
  } catch (error) {
    console.error("Error in updateCertificateScoreAction:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Error desconocido",
    };
  }
}

/**
 * Get certificates with comprehensive data for management interface
 */
export async function getCertificatesForManagement(
  filters: CertificateFilters = {},
  page: number = 1,
  limit: number = 50,
) {
  try {
    const supabase = await createClient();

    // Calculate range for pagination
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    // Trimmed SELECT: only columns used by the management table UI.
    // Deliberately excludes the heavy `snapshot_contenido` text blob,
    // `qr_code`, unused FK IDs, and the `cat_estados_venezuela` join
    // (state name is never rendered in the table; the state filter uses
    // the base-table `id_estado` column directly). `snapshot_contenido`
    // is still filterable via `.ilike()` below without being selected.
    let query = supabase.from("certificados").select(
      `
        id,
        uuid,
        calificacion,
        created_at,
        created_by,
        updated_at,
        updated_by,
        fecha_emision,
        fecha_vencimiento,
        nro_osi,
        is_active,
        motivo_anulacion,
        fecha_anulacion,
        anulado_por,
        participantes_certificados!inner (
          id,
          nombre,
          cedula,
          nacionalidad
        ),
        catalogo_servicios!inner (
          id,
          nombre
        ),
        empresas!inner (
          id,
          razon_social,
          rif
        ),
        facilitadores (
          id,
          nombre_apellido
        )
      `,
      { count: "exact" },
    );

    // Apply filters
    if (filters.companyId) {
      const companyId = Number(filters.companyId);
      if (!isNaN(companyId)) {
        // Use joined table filter for better reliability with !inner joins
        query = query.eq("empresas.id", companyId);
      }
    }
    if (filters.companyName) {
      query = query.ilike("empresas.razon_social", `%${filters.companyName}%`);
    }
    if (filters.courseId) {
      const courseId = Number(filters.courseId);
      if (!isNaN(courseId)) {
        // Use joined table filter for better reliability with !inner joins
        query = query.eq("catalogo_servicios.id", courseId);
      }
    }
    if (filters.facilitatorId) {
      query = query.eq("id_facilitador", filters.facilitatorId);
    }
    if (filters.stateId) {
      query = query.eq("id_estado", filters.stateId);
    }
    if (filters.isActive !== undefined) {
      query = query.eq("is_active", filters.isActive);
    }
    if (filters.dateFrom) {
      query = query.gte("fecha_emision", filters.dateFrom);
    }
    if (filters.dateTo) {
      query = query.lte("fecha_emision", filters.dateTo);
    }
    if (filters.participantId) {
      const participantId = Number(filters.participantId);
      if (!isNaN(participantId)) {
        query = query.eq("participantes_certificados.id", participantId);
      }
    } else if (filters.participantCi?.trim()) {
      const cleanCi = filters.participantCi.trim().replace(/^[VEve]-?/, "");
      if (cleanCi) {
        query = query.ilike("participantes_certificados.cedula", `%${cleanCi}%`);
      }
    }

    // Apply search term if present
    if (filters.searchTerm?.trim()) {
      const term = filters.searchTerm.trim();
      const ilikeTerm = `%${term}%`;

      // certificados.nro_osi stores the raw sequential integer
      // (ejecucion_osi.nro_osi_secuencial), while the OSI number users see
      // and type is a formatted string (e.g. "OSI-2024-001"). Extract the
      // digits from anywhere in the input — same convention already used by
      // getCertificatesByOSIAction/checkOSIHasAnyCertificatesAction — so a
      // search by OSI number matches regardless of formatting.
      //
      // A digit-only term is treated purely as an OSI number lookup (exact
      // match only). We deliberately do NOT OR this with a broad ilike over
      // snapshot_contenido (or with a joined-table condition): that opaque
      // text blob contains the whole certificate's rendered content (dates,
      // control numbers, other cédulas, etc.), so a digit search against it
      // spuriously matched unrelated certificates whose blob just happened
      // to contain that digit sequence somewhere — and combining a
      // base-table condition with a joined-table condition in one `.or()`
      // against an `!inner` join proved unreliable. Keeping this path to an
      // exact nro_osi match only is simple and correct.
      const digitsOnly = term.replace(/[^\d]/g, "");
      if (digitsOnly) {
        const nroOsi = parseInt(digitsOnly, 10);
        query = query.eq("nro_osi", nroOsi);
      } else {
        // Non-numeric term: name/empresa/curso search via the snapshot blob.
        // The column is not in the SELECT list, but it remains filterable.
        query = query.ilike("snapshot_contenido", ilikeTerm);
      }
    }

    // Execution of query with pagination and ordering
    const { data, count, error } = await query
      .order("fecha_emision", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);

    if (error) {
      console.error("Error fetching certificates:", error);
      return {
        certificates: [],
        totalCount: 0,
      };
    }

    // Map results to standard structure used by the component.
    // Cast through `unknown` because the trimmed SELECT returns a subset of
    // CertificateManagement fields (the table component accesses the joined
    // fields via optional chaining, so missing columns are safe at runtime).
    const certificates = (data || []) as unknown as CertificateManagement[];

    const pageCertIds = certificates.map((c) => c.id);
    if (pageCertIds.length > 0) {
      const { data: activeCarnets } = await supabase
        .from("carnets")
        .select("id_certificado")
        .in("id_certificado", pageCertIds)
        .eq("is_active", true);
      const activeSet = new Set(
        (activeCarnets || [])
          .map((c) => c.id_certificado)
          .filter((id): id is number => id != null),
      );
      for (const cert of certificates) {
        cert.has_active_carnet = activeSet.has(cert.id);
      }
    }

    const totalCount = count || 0;

    return {
      certificates,
      totalCount,
    };
  } catch (error) {
    console.error("Error in getCertificatesForManagement:", error);
    return {
      certificates: [],
      totalCount: 0,
    };
  }
}

/**

 * Get companies for filter dropdown

 */

// TTL cache — avoids rescanning the entire certificados table on every
// page load. Same 5-minute pattern used by getOSIFilterOptions in osi.ts.
let _companiesFilterCache: { data: { id: number; razon_social: string }[]; expiresAt: number } | null = null;
const COMPANIES_FILTER_TTL_MS = 5 * 60 * 1000;

export async function getCompaniesForFilters(): Promise<
  { id: number; razon_social: string }[]
> {
  if (_companiesFilterCache && Date.now() < _companiesFilterCache.expiresAt) {
    return _companiesFilterCache.data;
  }

  try {
    const supabase = await createClient();

    // Only return companies that have actual certificates
    const { data, error } = await supabase
      .from("certificados")
      .select("empresas!inner(id, razon_social)")
      .order("empresas(razon_social)");

    if (error) {
      return [];
    }

    // Extract unique companies from certificates
    const uniqueCompanies = new Map<number, string>();
    data?.forEach((cert: any) => {
      const company = Array.isArray(cert.empresas)
        ? cert.empresas[0]
        : cert.empresas;
      if (company?.id && company?.razon_social) {
        uniqueCompanies.set(company.id, company.razon_social);
      }
    });

    // Convert to array and sort by name
    const result = Array.from(uniqueCompanies, ([id, razon_social]) => ({
      id,
      razon_social,
    })).sort((a, b) => a.razon_social.localeCompare(b.razon_social));

    _companiesFilterCache = { data: result, expiresAt: Date.now() + COMPANIES_FILTER_TTL_MS };
    return result;
  } catch (error) {
    return [];
  }
}

/**

 * Get courses for filter dropdown

 */

let _coursesFilterCache: { data: { id: number; nombre: string }[]; expiresAt: number } | null = null;
const COURSES_FILTER_TTL_MS = 5 * 60 * 1000;

export async function getCoursesForFilters(): Promise<
  { id: number; nombre: string }[]
> {
  if (_coursesFilterCache && Date.now() < _coursesFilterCache.expiresAt) {
    return _coursesFilterCache.data;
  }

  try {
    const supabase = await createClient();

    // Only return courses that have actual certificates
    const { data, error } = await supabase
      .from("certificados")
      .select("id_curso, catalogo_servicios!inner(id, nombre)")
      .order("catalogo_servicios(nombre)");

    if (error) {
      console.error("Error fetching courses for filter:", error);
      return [];
    }

    // Extract unique courses from certificates
    const uniqueCourses = new Map<number, string>();
    data?.forEach((cert: any) => {
      const course = Array.isArray(cert.catalogo_servicios)
        ? cert.catalogo_servicios[0]
        : cert.catalogo_servicios;
      if (course?.id && course?.nombre) {
        uniqueCourses.set(course.id, course.nombre);
      }
    });

    const result = Array.from(uniqueCourses, ([id, nombre]) => ({
      id,
      nombre,
    })).sort((a, b) => a.nombre.localeCompare(b.nombre));

    _coursesFilterCache = { data: result, expiresAt: Date.now() + COURSES_FILTER_TTL_MS };
    return result;
  } catch (error) {
    console.error("Error in getCoursesForFilters:", error);
    return [];
  }
}

/**
 * Get active courses from the catalog for batch editing
 */
export async function getActiveCoursesForBatchEdit(): Promise<
  {
    id: number;
    nombre: string;
    subtitulo?: string | null;
    contenido_curso?: string | null;
    carga_horaria_std?: number | null;
  }[]
> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("catalogo_servicios")
      .select("id, nombre, subtitulo, contenido_curso, carga_horaria_std")
      .eq("esta_activo", true)
      .eq("id_departamento_ejecutante", 3)
      .order("nombre", { ascending: true });

    if (error) {
      console.warn("Fallback query for active courses without departamento filter:", error);
      const retry = await supabase
        .from("catalogo_servicios")
        .select("id, nombre, subtitulo, contenido_curso, carga_horaria_std")
        .eq("esta_activo", true)
        .order("nombre", { ascending: true });

      return (retry.data || []).map((c: any) => ({
        id: c.id,
        nombre: c.nombre,
        subtitulo: c.subtitulo || null,
        contenido_curso: c.contenido_curso || null,
        carga_horaria_std: c.carga_horaria_std || null,
      }));
    }

    return (data || []).map((c: any) => ({
      id: c.id,
      nombre: c.nombre,
      subtitulo: c.subtitulo || null,
      contenido_curso: c.contenido_curso || null,
      carga_horaria_std: c.carga_horaria_std || null,
    }));
  } catch (error) {
    console.error("Error in getActiveCoursesForBatchEdit:", error);
    return [];
  }
}

/**

 * Get facilitators for filter dropdown

 */

export async function getFacilitatorsForFilters(): Promise<
  { id: number; nombre_apellido: string }[]
> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase

      .from("facilitadores")

      .select("id, nombre_apellido")

      .eq("is_active", true)

      .order("nombre_apellido");
    if (error) {
      return [];
    }
    return (data || []).map((f) => ({
      ...f,
      nombre_apellido: toTitleCase(f.nombre_apellido),
    }));
  } catch (error) {
    return [];
  }
}

// In-memory cache for unique OSI batches to make modal loading instant
let osiBatchesCache: {
  data: {
    nro_osi: number;
    id_curso: number;
    id_empresa?: number | null;
    company_name: string;
    course_name: string;
    fecha_emision?: string | null;
    certificate_count?: number;
  }[];
  timestamp: number;
} | null = null;

const OSI_BATCHES_CACHE_TTL = 30_000; // 30 seconds

function invalidateOSIBatchesCache() {
  osiBatchesCache = null;
}

/**
 * Get unique OSIs that have active certificates, divided by course and client company
 */
export async function getOSIsWithCertificatesAction(forceRefresh = false): Promise<{
  nro_osi: number;
  id_curso: number;
  id_empresa?: number | null;
  company_name: string;
  course_name: string;
  fecha_emision?: string | null;
  certificate_count?: number;
}[]> {
  try {
    if (!forceRefresh && osiBatchesCache && (Date.now() - osiBatchesCache.timestamp < OSI_BATCHES_CACHE_TTL)) {
      return osiBatchesCache.data;
    }

    const supabase = await createClient();

    // Do NOT select snapshot_contenido here! It is ~32MB of JSON data that slows down loading by ~6-7 seconds.
    // Instead, query the relational fields directly.
    const { data, error } = await supabase
      .from("certificados")
      .select(`
        nro_osi,
        id_curso,
        id_empresa,
        fecha_emision,
        empresas(razon_social),
        catalogo_servicios(nombre)
      `)
      .not("nro_osi", "is", null)
      .eq("is_active", true)
      .order('id', { ascending: false })
      .limit(10000); // Order by ID to get recent ones first

    if (error) throw error;

    // Use a Map to keep unique OSI-Course-EmissionDate-Company combinations
    const osiMap = new Map<string, { nro_osi: number; id_curso: number; id_empresa?: number | null; company_name: string; course_name: string; fecha_emision?: string | null; certificate_count?: number }>();
    data?.forEach((item: any) => {
      const company = Array.isArray(item.empresas) ? item.empresas[0] : item.empresas;
      const companyName = (company?.razon_social || "S/N").trim();
      const course = Array.isArray(item.catalogo_servicios) ? item.catalogo_servicios[0] : item.catalogo_servicios;
      const courseName = course?.nombre || "S/N";
      const emissionDate = item.fecha_emision || null;

      const key = `${item.nro_osi}-${item.id_curso}-${emissionDate || "sin-fecha"}-${companyName.toLowerCase()}`;
      if (!osiMap.has(key)) {
        osiMap.set(key, {
          nro_osi: item.nro_osi,
          id_curso: item.id_curso,
          id_empresa: item.id_empresa || null,
          company_name: companyName,
          course_name: courseName,
          fecha_emision: emissionDate,
          certificate_count: 1,
        });
      } else {
        const existing = osiMap.get(key)!;
        existing.certificate_count = (existing.certificate_count || 0) + 1;
      }
    });

    const result = Array.from(osiMap.values()).sort((a, b) => b.nro_osi - a.nro_osi);
    osiBatchesCache = { data: result, timestamp: Date.now() };
    return result;
  } catch (error) {
    console.error("Error in getOSIsWithCertificatesAction:", error);
    return [];
  }
}

/**
 * Get details for a single certificate from a batch to pre-populate edit form
 */
export async function getBatchCertificateDetailsAction(
  osiNumber: number,
  courseId?: number,
  companyName?: string,
  idEmpresa?: number | null,
  emissionDate?: string | null,
) {
  try {
    const supabase = await createClient();

    // Fetch with joins as fallbacks for the snapshot
    let query = supabase
      .from("certificados")
      .select(`
        id,
        snapshot_contenido, 
        fecha_emision, 
        fecha_vencimiento,
        calificacion,
        id_participante,
        id_facilitador,
        id_curso,
        id_empresa,
        participantes_certificados(id, nombre, cedula),
        empresas(razon_social),
        catalogo_servicios(nombre, contenido_curso, nota_aprobatoria)
      `)
      .eq("nro_osi", osiNumber)
      .eq("is_active", true);

    if (courseId) {
      query = query.eq("id_curso", courseId);
    }
    if (idEmpresa) {
      query = query.eq("id_empresa", idEmpresa);
    }
    if (emissionDate) {
      query = query.eq("fecha_emision", emissionDate);
    }

    const { data: certRows, error } = await query;

    if (error) throw error;
    if (!certRows || certRows.length === 0) return { success: false, message: "No se encontró el lote" };

    let matchingCerts = certRows;
    if (companyName && !idEmpresa) {
      const targetCompany = companyName.trim().toLowerCase();
      const filtered = certRows.filter((r: any) => {
        let snapComp = "";
        if (r.snapshot_contenido) {
          try {
            const snap =
              typeof r.snapshot_contenido === "string"
                ? JSON.parse(r.snapshot_contenido)
                : r.snapshot_contenido;
            snapComp =
              snap?.osi?.cliente_nombre_empresa ||
              snap?.cliente?.nombre_empresa ||
              snap?.empresa?.razon_social ||
              "";
          } catch { }
        }
        const dbComp = Array.isArray(r.empresas)
          ? r.empresas[0]?.razon_social
          : (r.empresas as any)?.razon_social;
        const actualComp = (snapComp || dbComp || "").trim().toLowerCase();
        return actualComp === targetCompany;
      });
      if (filtered.length > 0) {
        matchingCerts = filtered;
      }
    }

    const data = matchingCerts[0];

    let snapshotData: any = {};
    if (data.snapshot_contenido) {
      try {
        snapshotData = JSON.parse(data.snapshot_contenido);
      } catch (e) {
        console.warn("Failed to parse snapshot in getBatchCertificateDetailsAction");
      }
    }

    // Try multiple levels of nesting for resilience
    const certificate_title =
      snapshotData.certificado_detalles?.title ||
      snapshotData.certificate_title ||
      snapshotData.titulo_curso ||
      (Array.isArray(data.catalogo_servicios) ? data.catalogo_servicios[0]?.nombre : (data.catalogo_servicios as any)?.nombre) ||
      "";

    const certificate_subtitle =
      snapshotData.certificado_detalles?.subtitle ||
      snapshotData.certificate_subtitle ||
      snapshotData.subtitulo_curso ||
      "";

    const carnet_title =
      snapshotData.certificado_detalles?.carnet_title ||
      snapshotData.carnet_title ||
      "";

    const carnet_subtitle =
      snapshotData.certificado_detalles?.carnet_subtitle ||
      snapshotData.carnet_subtitle ||
      "";

    const location =
      snapshotData.certificado_detalles?.location ||
      snapshotData.location ||
      "";

    const horas_estimadas =
      snapshotData.certificado_detalles?.horas_estimadas?.toString() ||
      "";

    const id_facilitador =
      data.id_facilitador?.toString() ||
      snapshotData.firmas?.facilitator_id?.toString() ||
      "";

    const course_content =
      snapshotData.certificado_detalles?.course_content ||
      snapshotData.curso?.contenido ||
      "";

    let catalog_course_content =
      (Array.isArray(data.catalogo_servicios)
        ? data.catalogo_servicios[0]?.contenido_curso
        : (data.catalogo_servicios as any)?.contenido_curso) || "";

    const effectiveCourseId = courseId || (data as any).id_curso;
    if (!catalog_course_content && effectiveCourseId) {
      const { data: cursoRow } = await supabase
        .from("catalogo_servicios")
        .select("contenido_curso")
        .eq("id", effectiveCourseId)
        .maybeSingle();
      if (cursoRow?.contenido_curso) {
        catalog_course_content = cursoRow.contenido_curso;
      }
    }

    // Helper to ensure date is YYYY-MM-DD without timezone shifts
    const formatDate = (dateInput: any) => {
      if (!dateInput) return "";
      if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
        return dateInput;
      }
      const d = new Date(dateInput);
      if (isNaN(d.getTime())) return "";
      const year = d.getUTCFullYear();
      const month = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };

    // Query batch certificate IDs to count certificates and existing carnets
    const batchCertIds = matchingCerts.map((r: any) => r.id);
    const totalCertificates = batchCertIds.length;

    const certParticipantMap = new Map<number, number | null>();
    for (const r of matchingCerts) {
      certParticipantMap.set(r.id, (r as any).id_participante ?? null);
    }

    const existingCarnetCertIds = new Set<number>();
    let mismatchedCarnets = 0;
    let totalAnyCarnets = 0;
    if (batchCertIds.length > 0) {
      const { data: existingCarnets } = await supabase
        .from("carnets")
        .select("id, id_certificado, id_participante, is_active")
        .in("id_certificado", batchCertIds);
      totalAnyCarnets = existingCarnets?.length ?? 0;
      for (const c of existingCarnets || []) {
        if (c.is_active && c.id_certificado != null) {
          const expectedPid = certParticipantMap.get(c.id_certificado);
          if (
            expectedPid != null &&
            c.id_participante != null &&
            c.id_participante !== expectedPid
          ) {
            mismatchedCarnets++;
          } else {
            existingCarnetCertIds.add(c.id_certificado);
          }
        }
      }
    }
    const totalCarnets = existingCarnetCertIds.size;

    const missing_carnet_participants = matchingCerts
      .filter((r: any) => !existingCarnetCertIds.has(r.id))
      .map((r: any) => {
        let snap: any = {};
        if (r.snapshot_contenido) {
          try {
            snap =
              typeof r.snapshot_contenido === "string"
                ? JSON.parse(r.snapshot_contenido)
                : r.snapshot_contenido;
          } catch {}
        }
        const participante = Array.isArray(r.participantes_certificados)
          ? r.participantes_certificados[0]
          : r.participantes_certificados;
        const servicio = Array.isArray(r.catalogo_servicios)
          ? r.catalogo_servicios[0]
          : r.catalogo_servicios;
        const notaAprobatoria = Number(
          snap?.certificado_detalles?.passing_grade ??
            snap?.curso?.nota_aprobatoria ??
            servicio?.nota_aprobatoria ??
            14,
        );
        const isTeoriaPractica =
          snap?.participante?.tipo_evaluacion === "teoria_practica" ||
          (snap?.participante?.score_teorica != null &&
            snap?.participante?.score_practica != null);
        const calificacion = Number(
          (isTeoriaPractica && snap?.participante?.score_promedio != null
            ? snap.participante.score_promedio
            : snap?.participante?.score) ??
            snap?.certificado?.calificacion ??
            r.calificacion ??
            0,
        );
        const nombre =
          participante?.nombre ||
          snap?.participante?.nombre ||
          snap?.nombre_participante ||
          "Participante sin nombre";
        const cedula =
          participante?.cedula ||
          snap?.participante?.cedula ||
          snap?.cedula_participante ||
          "";
        return {
          certificate_id: r.id as number,
          nombre: String(nombre),
          cedula: String(cedula),
          calificacion,
          nota_aprobatoria: notaAprobatoria,
          approved: calificacion >= notaAprobatoria,
        };
      })
      .sort((a: any, b: any) => a.nombre.localeCompare(b.nombre));

    const carnetsMissing = Math.max(0, totalCertificates - totalCarnets);

    return {
      success: true,
      data: {
        certificate_title,
        certificate_subtitle,
        carnet_title,
        carnet_subtitle,
        date: formatDate(data.fecha_emision || snapshotData.certificado_detalles?.date),
        fecha_vencimiento: formatDate(snapshotData.fecha_vencimiento || data.fecha_vencimiento),
        location,
        horas_estimadas,
        id_facilitador,
        course_content,
        catalog_course_content,
        total_certificates: totalCertificates,
        total_carnets: totalCarnets,
        total_any_carnets: totalAnyCarnets,
        mismatched_carnets: mismatchedCarnets,
        carnets_missing: carnetsMissing,
        missing_carnet_participants,
      }
    };
  } catch (error) {
    console.error("Error in getBatchCertificateDetailsAction:", error);
    return { success: false, message: error instanceof Error ? error.message : "Error desconocido" };
  }
}

/**
 * Look up a target OSI's details before confirming batch reassignment
 */
export async function lookupOsiForBatchReassignAction(nroOsi: string): Promise<{
  found: boolean;
  nro_osi?: string;
  nombre_empresa?: string;
  servicio?: string | null;
  fecha_inicio_real?: string | null;
}> {
  const cleanTargetNro = nroOsi.trim().replace(/[^\d]/g, "");
  if (!cleanTargetNro) return { found: false };

  try {
    const supabase = await createClient();
    const { data: foundOsi } = await supabase
      .from("v_osi_lista")
      .select("nro_osi, nombre_empresa, servicio, fecha_inicio_real")
      .eq("nro_osi", cleanTargetNro)
      .maybeSingle();

    if (foundOsi) {
      return {
        found: true,
        nro_osi: String(foundOsi.nro_osi),
        nombre_empresa: foundOsi.nombre_empresa || undefined,
        servicio: foundOsi.servicio ?? null,
        fecha_inicio_real: foundOsi.fecha_inicio_real ?? null,
      };
    }

    const { data: formatoMatch } = await supabase
      .from("v_osi_formato_completo")
      .select("nro_osi, nombre_empresa")
      .eq("nro_osi", cleanTargetNro)
      .maybeSingle();

    if (formatoMatch) {
      return {
        found: true,
        nro_osi: String(formatoMatch.nro_osi),
        nombre_empresa: formatoMatch.nombre_empresa || undefined,
      };
    }

    return { found: false };
  } catch (error) {
    console.error("Error in lookupOsiForBatchReassignAction:", error);
    return { found: false };
  }
}

/**
 * Batch update certificates and carnets for a specific OSI number (and optionally a course/company)
 */
export async function batchUpdateCertificatesAction(
  osiNumber: number,
  updates: BatchUpdateData,
  courseId?: number,
  companyName?: string,
  idEmpresa?: number | null,
  emissionDate?: string | null,
): Promise<BatchUpdateResult> {
  try {
    const supabase = await createClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();
    const actorUserId = authUser?.id ?? null;

    let query = supabase
      .from("certificados")
      .select("id, snapshot_contenido, fecha_emision, fecha_vencimiento, id_facilitador, id_empresa, empresas(razon_social)")
      .eq("nro_osi", osiNumber)
      .eq("is_active", true);

    if (courseId) {
      query = query.eq("id_curso", courseId);
    }
    if (idEmpresa) {
      query = query.eq("id_empresa", idEmpresa);
    }
    if (emissionDate) {
      query = query.eq("fecha_emision", emissionDate);
    }

    const { data: rawCertificates, error: fetchError } = await query;

    if (fetchError) throw fetchError;

    let certificates = rawCertificates || [];
    if (companyName && !idEmpresa) {
      const targetCompany = companyName.trim().toLowerCase();
      certificates = certificates.filter((r: any) => {
        let snapComp = "";
        if (r.snapshot_contenido) {
          try {
            const snap =
              typeof r.snapshot_contenido === "string"
                ? JSON.parse(r.snapshot_contenido)
                : r.snapshot_contenido;
            snapComp =
              snap?.osi?.cliente_nombre_empresa ||
              snap?.cliente?.nombre_empresa ||
              snap?.empresa?.razon_social ||
              "";
          } catch { }
        }
        const dbComp = Array.isArray(r.empresas)
          ? r.empresas[0]?.razon_social
          : (r.empresas as any)?.razon_social;
        const actualComp = (snapComp || dbComp || "").trim().toLowerCase();
        return actualComp === targetCompany;
      });
    }

    if (certificates.length === 0) {
      return {
        success: false,
        message: `No se encontraron certificados activos para la OSI ${osiNumber}${companyName ? ` (${companyName})` : ""}`,
        updatedCount: 0,
      };
    }

    // Check if reassigning to a new OSI
    let targetOsiData: {
      id_osi: number;
      nro_osi: string;
      nombre_empresa?: string;
      id_empresa?: number;
      direccion_ejecucion?: string;
      id_ciudad_direccion_ejecucion_efectiva?: number;
    } | null = null;

    if (updates.new_nro_osi && updates.new_nro_osi.trim()) {
      const cleanTargetNro = updates.new_nro_osi.trim().replace(/[^\d]/g, "");
      if (!cleanTargetNro) {
        return {
          success: false,
          message: "El nuevo número de OSI proporcionado no es válido.",
          updatedCount: 0,
        };
      }

      if (cleanTargetNro !== String(osiNumber)) {
        // Look up target OSI in v_osi_lista
        const { data: foundOsi } = await supabase
          .from("v_osi_lista")
          .select("id_osi, nro_osi, nombre_empresa, id_empresa, direccion_ejecucion, id_ciudad_direccion_ejecucion_efectiva")
          .eq("nro_osi", cleanTargetNro)
          .maybeSingle();

        if (foundOsi) {
          targetOsiData = foundOsi;
        } else {
          // Fallback to v_osi_formato_completo
          const { data: formatoMatch } = await supabase
            .from("v_osi_formato_completo")
            .select("id_osi, nro_osi, nombre_empresa, id_empresa, direccion_ejecucion, id_ciudad_direccion_ejecucion_efectiva")
            .eq("nro_osi", cleanTargetNro)
            .maybeSingle();

          if (formatoMatch) {
            targetOsiData = formatoMatch;
          } else {
            return {
              success: false,
              message: `No se encontró la OSI de destino con número ${cleanTargetNro}. Verifique que exista en el sistema.`,
              updatedCount: 0,
            };
          }
        }
      }
    }

    let updatedCount = 0;

    // Pre-fetch facilitator data if facilitator is being updated
    let facilitatorData: any = null;
    if (updates.id_facilitador) {
      facilitatorData = await getFacilitatorData(updates.id_facilitador);
    }

    // 2. Process each certificate
    for (const cert of certificates) {
      try {
        // Prepare DB updates (Only fields that actually exist as columns)
        const dbUpdate: any = {};
        if (updates.date) dbUpdate.fecha_emision = updates.date;
        if (updates.fecha_vencimiento) dbUpdate.fecha_vencimiento = updates.fecha_vencimiento;
        if (updates.id_facilitador) dbUpdate.id_facilitador = parseInt(updates.id_facilitador);
        if (updates.id_curso) dbUpdate.id_curso = updates.id_curso;
        if (targetOsiData) {
          dbUpdate.nro_osi = parseInt(targetOsiData.nro_osi, 10);
          if (targetOsiData.id_empresa) {
            dbUpdate.id_empresa = targetOsiData.id_empresa;
          }
        }

        // Update snapshot (Where all fields are stored)
        let finalSnapshot = cert.snapshot_contenido;
        if (cert.snapshot_contenido) {
          try {
            const snapshotObj = JSON.parse(cert.snapshot_contenido);

            // Handle both flat and nested structures for robustness
            if (updates.id_curso) {
              if (snapshotObj.certificado) snapshotObj.certificado.id_curso = updates.id_curso;
              if (snapshotObj.curso) snapshotObj.curso.id = updates.id_curso;
              snapshotObj.id_curso = updates.id_curso;
            }
            if ('certificate_title' in updates) {
              if (snapshotObj.certificado_detalles) snapshotObj.certificado_detalles.title = updates.certificate_title;
              if (snapshotObj.curso) snapshotObj.curso.nombre = updates.certificate_title;
              snapshotObj.certificate_title = updates.certificate_title;
            }
            if ('carnet_title' in updates) {
              if (snapshotObj.certificado_detalles) snapshotObj.certificado_detalles.carnet_title = updates.carnet_title?.trim() || null;
              snapshotObj.carnet_title = updates.carnet_title?.trim() || null;
            }
            if ('carnet_subtitle' in updates) {
              if (snapshotObj.certificado_detalles) snapshotObj.certificado_detalles.carnet_subtitle = updates.carnet_subtitle?.trim() || null;
              snapshotObj.carnet_subtitle = updates.carnet_subtitle?.trim() || null;
            }
            if ('certificate_subtitle' in updates) {
              if (snapshotObj.certificado_detalles) snapshotObj.certificado_detalles.subtitle = updates.certificate_subtitle;
              snapshotObj.certificate_subtitle = updates.certificate_subtitle;
            }
            if ('date' in updates) {
              if (snapshotObj.certificado_detalles) snapshotObj.certificado_detalles.date = updates.date;
              if (snapshotObj.certificado) snapshotObj.certificado.fecha_emision = updates.date;
              snapshotObj.date = updates.date;
            }
            if ('fecha_vencimiento' in updates) {
              if (snapshotObj.certificado) snapshotObj.certificado.fecha_vencimiento = updates.fecha_vencimiento;
              snapshotObj.fecha_vencimiento = updates.fecha_vencimiento;
            }
            if ('location' in updates) {
              if (snapshotObj.certificado_detalles) snapshotObj.certificado_detalles.location = updates.location;
              snapshotObj.location = updates.location;
            }
            if ('horas_estimadas' in updates) {
              if (snapshotObj.certificado_detalles) snapshotObj.certificado_detalles.horas_estimadas = updates.horas_estimadas;
            }
            if (updates.id_facilitador) {
              if (snapshotObj.firmas) {
                snapshotObj.firmas.facilitator_id = parseInt(updates.id_facilitador);
                snapshotObj.firmas.facilitator_data = facilitatorData;
              } else {
                snapshotObj.firmas = {
                  facilitator_id: parseInt(updates.id_facilitador),
                  facilitator_data: facilitatorData,
                };
              }
            }
            if ('course_content' in updates && updates.course_content !== undefined) {
              if (snapshotObj.certificado_detalles) {
                snapshotObj.certificado_detalles.course_content = updates.course_content;
              }
              if (snapshotObj.curso) {
                snapshotObj.curso.contenido = updates.course_content;
              }
            }

            if (targetOsiData) {
              if (snapshotObj.certificado) {
                snapshotObj.certificado.nro_osi = targetOsiData.nro_osi;
                if (targetOsiData.id_empresa) {
                  snapshotObj.certificado.id_empresa = targetOsiData.id_empresa;
                }
              }
              if (!snapshotObj.osi) {
                snapshotObj.osi = {};
              }
              snapshotObj.osi.id_osi = targetOsiData.id_osi;
              snapshotObj.osi.nro_osi = targetOsiData.nro_osi;
              if (targetOsiData.nombre_empresa) {
                snapshotObj.osi.cliente_nombre_empresa = targetOsiData.nombre_empresa;
              }
              if (targetOsiData.id_empresa) {
                snapshotObj.osi.empresa_id = targetOsiData.id_empresa;
              }
              if (targetOsiData.direccion_ejecucion && !('location' in updates && updates.location)) {
                snapshotObj.osi.direccion_ejecucion = targetOsiData.direccion_ejecucion;
              }
              if (targetOsiData.id_ciudad_direccion_ejecucion_efectiva) {
                snapshotObj.osi.id_ciudad = targetOsiData.id_ciudad_direccion_ejecucion_efectiva;
              }
            }

            finalSnapshot = JSON.stringify(snapshotObj, null, 2);
            dbUpdate.snapshot_contenido = finalSnapshot;
          } catch (e) {
            console.warn(`Failed to parse snapshot for cert ${cert.id}`);
          }
        }

        // 3. Update certificate record — skip if nothing changed
        if (Object.keys(dbUpdate).length > 0) {
          dbUpdate.updated_by = actorUserId;
          dbUpdate.updated_at = new Date().toISOString();
          const { error: updateError } = await supabase
            .from("certificados")
            .update(dbUpdate)
            .eq("id", cert.id);

          if (updateError) throw updateError;
        }

        // 4. Update associated carnet if it exists (prefer active, newest if historical inactive rows exist)
        const { data: carnet } = await supabase
          .from("carnets")
          .select("id, snapshot_contenido")
          .eq("id_certificado", cert.id)
          .order("is_active", { ascending: false })
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (carnet) {
          const carnetUpdate: any = {};
          if (updates.id_curso) carnetUpdate.id_curso = updates.id_curso;
          // carnet_title takes priority; fall back to certificate_title if only that changed
          if ('carnet_title' in updates) {
            carnetUpdate.titulo_curso =
              (updates.carnet_title?.trim()) ||
              updates.certificate_title ||
              undefined;
          } else if ('certificate_title' in updates) {
            carnetUpdate.titulo_curso = updates.certificate_title;
          }
          if ('carnet_subtitle' in updates) {
            carnetUpdate.subtitulo_curso = (updates.carnet_subtitle?.trim()) || updates.certificate_subtitle || null;
          } else if ('certificate_subtitle' in updates) {
            carnetUpdate.subtitulo_curso = updates.certificate_subtitle;
          }
          if ('date' in updates) carnetUpdate.fecha_emision = updates.date;
          if ('fecha_vencimiento' in updates) carnetUpdate.fecha_vencimiento = updates.fecha_vencimiento;
          if (targetOsiData) {
            carnetUpdate.id_osi = targetOsiData.id_osi;
            if (targetOsiData.id_empresa) {
              carnetUpdate.id_empresa = targetOsiData.id_empresa;
            }
          }

          let carnetSnapshot = carnet.snapshot_contenido;
          if (carnet.snapshot_contenido) {
            try {
              const cSnapshotObj = JSON.parse(carnet.snapshot_contenido);
              if (updates.id_curso) cSnapshotObj.id_curso = updates.id_curso;
              if ('carnet_title' in updates) {
                cSnapshotObj.titulo_curso =
                  (updates.carnet_title?.trim()) ||
                  updates.certificate_title ||
                  cSnapshotObj.titulo_curso;
              } else if ('certificate_title' in updates) {
                cSnapshotObj.titulo_curso = updates.certificate_title;
              }
              if ('carnet_subtitle' in updates) {
                cSnapshotObj.subtitulo_curso = (updates.carnet_subtitle?.trim()) || updates.certificate_subtitle || null;
              } else if ('certificate_subtitle' in updates) {
                cSnapshotObj.subtitulo_curso = updates.certificate_subtitle;
              }
              if ('date' in updates) cSnapshotObj.fecha_emision = updates.date;
              if ('fecha_vencimiento' in updates) cSnapshotObj.fecha_vencimiento = updates.fecha_vencimiento;
              if (targetOsiData) {
                cSnapshotObj.id_osi = targetOsiData.id_osi;
                if (targetOsiData.id_empresa) {
                  cSnapshotObj.id_empresa = targetOsiData.id_empresa;
                }
              }

              carnetSnapshot = JSON.stringify(cSnapshotObj, null, 2);
              carnetUpdate.snapshot_contenido = carnetSnapshot;
            } catch (e) {
              console.warn(`Failed to parse snapshot for carnet ${carnet.id}`);
            }
          }

          // Skip carnet update if nothing changed
          if (Object.keys(carnetUpdate).length > 0) {
            await supabase
              .from("carnets")
              .update(carnetUpdate)
              .eq("id", carnet.id);
          }
        }

        updatedCount++;
      } catch (err) {
        console.error(`Error updating certificate ${cert.id}:`, err);
      }
    }

    let generatedCarnetsCount = 0;
    let carnetGenError: string | null = null;
    if (updates.generate_missing_carnets) {
      try {
        const effectiveOsi = targetOsiData ? parseInt(targetOsiData.nro_osi, 10) : osiNumber;
        const effectiveCompany = targetOsiData?.nombre_empresa || companyName;
        const effectiveIdEmpresa = targetOsiData?.id_empresa ?? idEmpresa;
        const effectiveCourseId = updates.id_curso || courseId;

        const carnetGenResult = await generateCarnetsForBatchAction(
          effectiveOsi,
          effectiveCourseId,
          updates.fecha_vencimiento,
          effectiveCompany,
          effectiveIdEmpresa,
          updates.date || emissionDate || undefined,
          updates.carnet_certificate_ids,
          updates.carnet_title,
          updates.carnet_subtitle,
        );
        if (carnetGenResult.success) {
          generatedCarnetsCount = carnetGenResult.generatedCount || 0;
        } else {
          carnetGenError = carnetGenResult.message || "Error desconocido al generar carnets.";
        }
      } catch (carnetErr) {
        console.error("Error generating missing carnets during batch update:", carnetErr);
        carnetGenError =
          carnetErr instanceof Error ? carnetErr.message : "Error inesperado al generar carnets.";
      }
    }

    // Auto-mark "elaboracion_certificados" step in capacitacion_proceso_steps for target OSI
    if (targetOsiData) {
      try {
        const { data: sesionRows } = await supabase
          .from("osi_sesion")
          .select("nro_sesion")
          .eq("id_osi", targetOsiData.id_osi);

        const sessionNumbers =
          sesionRows && sesionRows.length > 0
            ? sesionRows.map((s) => s.nro_sesion)
            : [1];

        const stepRows = sessionNumbers.map((nro) => ({
          osi_id: targetOsiData!.id_osi,
          nro_sesion: nro,
          phase: "ejecucion" as const,
          step_key: "elaboracion_certificados",
          completed: true,
          completed_at: new Date().toISOString(),
        }));

        await supabase
          .from("capacitacion_proceso_steps")
          .upsert(stepRows, { onConflict: "osi_id,nro_sesion,phase,step_key" });

        const { clearSeguimientoServerCache } = await import("./capacitacion-proceso-steps");
        await clearSeguimientoServerCache();
      } catch (stepErr) {
        console.warn("Failed to auto-mark elaboracion_certificados for target OSI:", stepErr);
      }
    }

    invalidateOSIBatchesCache();
    revalidatePath("/dashboard/capacitacion/gestion-certificados");
    revalidatePath("/dashboard/capacitacion/gestion-osi");

    const carnetsSuffix = carnetGenError
      ? ` Advertencia: no se pudieron generar los carnets (${carnetGenError})`
      : generatedCarnetsCount > 0
        ? ` Además se generaron ${generatedCarnetsCount} nuevos carnets.`
        : "";

    const targetOsiSuffix = targetOsiData
      ? ` y se reasignaron a la OSI ${targetOsiData.nro_osi}`
      : "";

    return {
      success: true,
      message: `Se actualizaron ${updatedCount} certificados y sus respectivos carnets para la OSI ${osiNumber}${courseId ? " y el curso seleccionado" : ""}${targetOsiSuffix}.${carnetsSuffix}`,
      updatedCount,
      generatedCarnetsCount,
    };
  } catch (error) {
    console.error("Error in batchUpdateCertificatesAction:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Error desconocido",
      updatedCount: 0,
    };
  }
}

/**
 * Result type for anulación actions.
 */
export interface AnularResult {
  success: boolean;
  message: string;
  annulledCertificates?: number;
  annulledCarnets?: number;
}

/**
 * Soft-delete (anular) a single certificate and its associated carnet.
 * Records motivo_anulacion, anulado_por (auth user id) and fecha_anulacion
 * on both rows for audit. The participant record itself is left untouched.
 */
export async function anularCertificateAction(
  certificateId: number,
  motivo: string,
): Promise<AnularResult> {
  try {
    const trimmedMotivo = (motivo || "").trim();
    if (trimmedMotivo.length < 5) {
      return {
        success: false,
        message:
          "Debe ingresar un motivo de anulación de al menos 5 caracteres.",
      };
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const anuladoPor = user?.id ?? null;
    const ahora = new Date().toISOString();

    // 1. Anular el certificado (solo si está activo)
    const { data: certUpdate, error: certError } = await supabase
      .from("certificados")
      .update({
        is_active: false,
        motivo_anulacion: trimmedMotivo,
        anulado_por: anuladoPor,
        fecha_anulacion: ahora,
        updated_by: anuladoPor,
        updated_at: ahora,
      })
      .eq("id", certificateId)
      .eq("is_active", true)
      .select("id")
      .maybeSingle();

    if (certError) {
      console.error("Error anulando certificado:", certError);
      return {
        success: false,
        message: `Error al anular el certificado: ${certError.message}`,
      };
    }

    if (!certUpdate) {
      return {
        success: false,
        message:
          "No se encontró un certificado activo con ese ID (puede que ya haya sido anulado).",
      };
    }

    // 2. Cascada: anular el carnet asociado (one-to-one por id_certificado)
    const { data: carnetUpdate, error: carnetError } = await supabase
      .from("carnets")
      .update({
        is_active: false,
        motivo_anulacion: trimmedMotivo,
        anulado_por: anuladoPor,
        fecha_anulacion: ahora,
        updated_by: anuladoPor,
        updated_at: ahora,
      })
      .eq("id_certificado", certificateId)
      .eq("is_active", true)
      .select("id")
      .maybeSingle();

    if (carnetError) {
      // El certificado ya quedó anulado; solo reportamos el fallo del carnet
      console.warn("Error anulando carnet asociado:", carnetError);
      return {
        success: true,
        message:
          "Certificado anulado, pero ocurrió un error al anular el carnet asociado.",
        annulledCertificates: 1,
        annulledCarnets: 0,
      };
    }

    return {
      success: true,
      message: carnetUpdate
        ? "Certificado y carnet anulados correctamente."
        : "Certificado anulado correctamente (no tenía carnet asociado).",
      annulledCertificates: 1,
      annulledCarnets: carnetUpdate ? 1 : 0,
    };
  } catch (error) {
    console.error("Error in anularCertificateAction:", error);
    return {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Error desconocido al anular el certificado.",
    };
  }
}

/**
 * Reactivate (un-void) a previously annulled certificate and its associated carnet.
 * Restores is_active = true and clears the annulment metadata.
 */
export async function reactivarCertificateAction(
  certificateId: number,
): Promise<AnularResult> {
  try {
    const supabase = await createClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();
    const actorUserId = authUser?.id ?? null;

    // 1. Reactivar el certificado (solo si está inactivo/anulado)
    const { data: certUpdate, error: certError } = await supabase
      .from("certificados")
      .update({
        is_active: true,
        motivo_anulacion: null,
        anulado_por: null,
        fecha_anulacion: null,
        updated_by: actorUserId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", certificateId)
      .eq("is_active", false)
      .select("id")
      .maybeSingle();

    if (certError) {
      console.error("Error reactivando certificado:", certError);
      return {
        success: false,
        message: `Error al reactivar el certificado: ${certError.message}`,
      };
    }

    if (!certUpdate) {
      return {
        success: false,
        message:
          "No se encontró un certificado anulado con ese ID (puede que ya esté activo).",
      };
    }

    // 2. Cascada: reactivar el carnet asociado (si existe)
    const { data: carnetUpdate, error: carnetError } = await supabase
      .from("carnets")
      .update({
        is_active: true,
        motivo_anulacion: null,
        anulado_por: null,
        fecha_anulacion: null,
      })
      .eq("id_certificado", certificateId)
      .eq("is_active", false)
      .select("id")
      .maybeSingle();

    if (carnetError) {
      console.warn("Error reactivando carnet asociado:", carnetError);
      return {
        success: true,
        message:
          "Certificado reactivado, pero ocurrió un aviso al reactivar el carnet asociado.",
        annulledCertificates: 1,
        annulledCarnets: 0,
      };
    }

    invalidateOSIBatchesCache();
    revalidatePath("/dashboard/capacitacion/gestion-certificados");

    return {
      success: true,
      message: carnetUpdate
        ? "Certificado y carnet reactivados exitosamente."
        : "Certificado reactivado exitosamente (no tenía carnet asociado).",
      annulledCertificates: 1,
      annulledCarnets: carnetUpdate ? 1 : 0,
    };
  } catch (error) {
    console.error("Error in reactivarCertificateAction:", error);
    return {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Error desconocido al reactivar el certificado.",
    };
  }
}

/**
 * Search participants for the combobox filter in certificate management
 */
export async function searchParticipantsForFilters(
  query: string = "",
  limit: number = 20,
): Promise<Array<{
  id: number;
  cedula: string;
  nombre: string;
  nacionalidad: string;
}>> {
  try {
    const supabase = await createClient();
    const trimmed = (query || "").trim();

    let q = supabase
      .from("participantes_certificados")
      .select("id, cedula, nombre, nacionalidad");

    if (trimmed) {
      const cleanCi = trimmed.replace(/^[VEve]-?/, "").trim();
      const numId = parseInt(trimmed, 10);
      const isExactNumeric = Number.isFinite(numId) && String(numId) === trimmed;

      if (cleanCi && cleanCi !== trimmed) {
        // Had V- or E- prefix
        q = q.or(`cedula.ilike.%${cleanCi}%,nombre.ilike.%${trimmed}%`);
      } else if (isExactNumeric) {
        // Could be CI or ID
        q = q.or(`cedula.ilike.%${trimmed}%,nombre.ilike.%${trimmed}%,id.eq.${numId}`);
      } else {
        q = q.or(`cedula.ilike.%${trimmed}%,nombre.ilike.%${trimmed}%`);
      }
    }

    const { data, error } = await q
      .order("id", { ascending: false })
      .limit(limit);

    if (error) {
      console.error("Error searching participants for filters:", error);
      return [];
    }

    return (data || []) as Array<{
      id: number;
      cedula: string;
      nombre: string;
      nacionalidad: string;
    }>;
  } catch (err) {
    console.error("Unexpected error searching participants:", err);
    return [];
  }
}

async function resolveUsuarioNamesByAuthIds(
  authIds: string[],
): Promise<Record<string, string | null>> {
  if (authIds.length === 0) return {};
  try {
    const admin = await createAdminClient();
    const { data, error } = await admin
      .from("usuarios")
      .select("id_auth, nombre")
      .in("id_auth", authIds);
    if (error || !data) return {};
    const map: Record<string, string | null> = {};
    for (const u of data) {
      if (u.id_auth) map[u.id_auth] = u.nombre ?? null;
    }
    return map;
  } catch {
    return {};
  }
}

/**
 * Fetch certificate audit log entries (creations, edits, annulments,
 * reactivations, and hard deletions) with resolved user names.
 */
export async function getCertificateAuditLogsAction(options?: {
  certificateId?: number;
  action?: CertificateAuditAction | "all";
  limit?: number;
}): Promise<{
  success: boolean;
  data?: CertificateAuditLogEntry[];
  error?: string;
}> {
  try {
    const admin = await createAdminClient();
    const limit = Math.min(Math.max(options?.limit ?? 100, 1), 300);

    let query = admin
      .from("certificados_audit_log")
      .select("id, certificate_id, nro_osi, nro_control, action, actor_id, created_at, details")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit);

    if (options?.certificateId) {
      query = query.eq("certificate_id", options.certificateId);
    }
    if (options?.action && options.action !== "all") {
      query = query.eq("action", options.action);
    }

    const { data: logs, error } = await query;
    if (error) {
      console.error("Error fetching certificados_audit_log:", error);
      return { success: false, error: error.message };
    }

    const rows = logs || [];
    const actorIds = Array.from(
      new Set(rows.map((r) => r.actor_id).filter((id): id is string => Boolean(id))),
    );
    const certIds = Array.from(
      new Set(rows.map((r) => r.certificate_id).filter((id): id is number => id != null)),
    );

    const [userNameMap, certMetaRes] = await Promise.all([
      resolveUsuarioNamesByAuthIds(actorIds),
      certIds.length > 0
        ? admin
            .from("certificados")
            .select(
              "id, participantes_certificados(nombre), catalogo_servicios(nombre)",
            )
            .in("id", certIds)
        : Promise.resolve({ data: [] as any[], error: null }),
    ]);

    const certMetaMap = new Map<
      number,
      { participantName: string | null; courseName: string | null }
    >();
    for (const c of certMetaRes.data || []) {
      const part = Array.isArray(c.participantes_certificados)
        ? c.participantes_certificados[0]
        : c.participantes_certificados;
      const curso = Array.isArray(c.catalogo_servicios)
        ? c.catalogo_servicios[0]
        : c.catalogo_servicios;
      certMetaMap.set(c.id, {
        participantName: part?.nombre ?? null,
        courseName: curso?.nombre ?? null,
      });
    }

    const entries: CertificateAuditLogEntry[] = rows.map((r) => {
      const meta = r.certificate_id ? certMetaMap.get(r.certificate_id) : undefined;
      return {
        id: r.id as number,
        certificate_id: (r.certificate_id as number | null) ?? null,
        nro_osi: (r.nro_osi as number | null) ?? null,
        nro_control: (r.nro_control as number | null) ?? null,
        action: r.action as CertificateAuditAction,
        actor_id: (r.actor_id as string | null) ?? null,
        actor_name: r.actor_id ? (userNameMap[r.actor_id] ?? null) : null,
        created_at: r.created_at as string,
        details: (r.details as Record<string, unknown> | null) ?? null,
        participant_name: meta?.participantName ?? null,
        course_name: meta?.courseName ?? null,
      };
    });

    return { success: true, data: entries };
  } catch (err) {
    console.error("Unexpected error in getCertificateAuditLogsAction:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "Error desconocido",
    };
  }
}


