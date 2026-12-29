"use server";

import { createClient } from "@/utils/supabase/server";
import { CertificateGeneration, Facilitador } from "@/types";
import { CustomParticipant } from "@/lib/custom-participant-types";
import { CertCoordinateConfig } from "@/lib/custom-coordinate-types";
import { getFacilitatorData } from "./facilitators";
import { getSignatureDataServer, getDefaultShaSignatureServer } from "./certificate-data";
import { hasSignatureImage } from "@/lib/sha-signature";

export interface CustomCertificateRecord {
  id_participante?: number | null;
  id_empresa?: number | null;
  id_curso?: number | null;
  id_ciudad?: number | null;
  id_sede?: number | null;
  fecha_emision?: string | null;
  fecha_vencimiento?: string | null;
  nro_osi?: number | null;
  id_estado?: number | null;
  id_facilitador?: number | null;
  id_plantilla_certificado?: number | null;
  id_plantilla_carnet?: number | null;
  calificacion?: number;
  is_active?: boolean;
  snapshot_contenido?: string | null;
  nro_libro?: number;
  nro_hoja?: number;
  nro_linea?: number;
  nro_control?: number;
  created_by?: string | null;
}

export interface CustomCertificateWithNumbers {
  id: number;
  nro_libro: number;
  nro_hoja: number;
  nro_linea: number;
  nro_control: number;
}

async function createOrUpdateParticipant(
  participant: CustomParticipant,
): Promise<number | null> {
  try {
    const supabase = await createClient();

    if (!participant.name || !participant.idNumber) {
      console.error("FAILED: Missing required participant fields:", {
        name: participant.name,
        idNumber: participant.idNumber,
      });
      return null;
    }

    const normalizedName = participant.name.trim().toUpperCase();
    const cleanIdNumber = participant.idNumber.trim();

    const { data: existingParticipant, error: findError } = await supabase
      .from("participantes_certificados")
      .select("id, nombre, cedula, nacionalidad, is_active")
      .eq("cedula", cleanIdNumber)
      .maybeSingle();

    if (findError && findError.code !== "PGRST116") {
      console.error("FAILED: Error finding existing participant:", findError);
      return null;
    }

    if (existingParticipant) {
      if (!existingParticipant.is_active) {
        await supabase
          .from("participantes_certificados")
          .update({ is_active: true })
          .eq("id", existingParticipant.id);
      }

      if (
        existingParticipant.nacionalidad === "V-" ||
        existingParticipant.nacionalidad === "E-"
      ) {
        const newNacionalidad =
          existingParticipant.nacionalidad === "V-" ? "venezolano" : "extranjero";
        await supabase
          .from("participantes_certificados")
          .update({ nacionalidad: newNacionalidad })
          .eq("id", existingParticipant.id);
        participant.nationality = newNacionalidad as "venezolano" | "extranjero";
      }

      participant.name = existingParticipant.nombre;
      return existingParticipant.id;
    }

    const normalizedNationality =
      participant.nationality === "extranjero" ? "extranjero" : "venezolano";

    const { data: newParticipant, error: insertError } = await supabase
      .from("participantes_certificados")
      .insert({
        nombre: normalizedName,
        cedula: cleanIdNumber,
        nacionalidad: normalizedNationality,
        is_active: true,
      })
      .select("id")
      .single();

    if (insertError) {
      if (insertError.code === "23505") {
        const { data: existingDupParticipant } = await supabase
          .from("participantes_certificados")
          .select("id, nombre, cedula, nacionalidad, is_active")
          .eq("cedula", cleanIdNumber)
          .single();
        if (existingDupParticipant) {
          return existingDupParticipant.id;
        }
      }
      console.error("FAILED: Error creating new participant:", insertError);
      return null;
    }

    return newParticipant?.id || null;
  } catch (error) {
    console.error("FAILED: Exception in createOrUpdateParticipant:", error);
    return null;
  }
}

function generateCustomSnapshot(
  certificateData: CertificateGeneration,
  participant: CustomParticipant,
  participantId: number,
  nro_libro: number,
  nro_hoja: number,
  nro_linea: number,
  nro_control: number,
  batchEmissionDate: string,
  certCoords?: CertCoordinateConfig,
): string {
  const snapshot = {
    certificado: {
      id_participante: participantId,
      id_empresa: certificateData.osi_data?.empresa_id,
      id_curso: certificateData.course_topic_data?.id
        ? parseInt(certificateData.course_topic_data.id)
        : null,
      fecha_emision: batchEmissionDate,
      fecha_vencimiento: certificateData.fecha_vencimiento,
      nro_osi: certificateData.osi_data?.nro_osi,
      id_estado: certificateData.id_estado,
      id_facilitador: certificateData.facilitator_id,
      id_plantilla_certificado: certificateData.id_plantilla_certificado,
      calificacion: participant.score || 0,
      is_active: true,
      nro_libro,
      nro_hoja,
      nro_linea,
      nro_control,
    },
    participante: {
      id: participantId,
      name: participant.name.toUpperCase(),
      cedula: participant.idNumber,
      nacionalidad: participant.nationality || "venezolano",
      score: participant.score,
      cedula_completa: (() => {
        const rawId = (participant.idNumber || "").trim();
        const hasEPrefix = /^[eE][\s\-:]*/.test(rawId);
        const cleanId = rawId.replace(/^[veVE][\s\-:]*/i, "").trim();
        const prefix =
          hasEPrefix || participant.nationality === "extranjero" ? "E-" : "V-";
        return `Cédula: ${prefix}${cleanId || rawId}`;
      })(),
    },
    certificado_detalles: {
      title: certificateData.certificate_title,
      subtitle: certificateData.certificate_subtitle,
      course_content: certificateData.course_content,
      date: certificateData.date,
      location: certificateData.location,
      horas_estimadas: certificateData.horas_estimadas,
      passing_grade: certificateData.passing_grade,
    },
    osi: {
      id_osi: certificateData.osi_data?.id
        ? parseInt(certificateData.osi_data.id)
        : null,
      nro_osi: certificateData.osi_data?.nro_osi,
      cliente_nombre_empresa: certificateData.osi_data?.cliente_nombre_empresa,
      tipo_servicio: certificateData.osi_data?.tipo_servicio,
      id_ciudad: certificateData.osi_data?.id_ciudad || null,
      id_sede: certificateData.osi_data?.id_sede || null,
      sede: certificateData.osi_data?.sede || null,
      empresa_id: certificateData.osi_data?.empresa_id,
      direccion_ejecucion: certificateData.osi_data?.direccion_ejecucion,
    },
    curso: {
      name: certificateData.course_topic_data?.name,
      id: certificateData.course_topic_data?.id,
      contenido: certificateData.course_topic_data?.contenido_curso,
      nota_aprobatoria: certificateData.course_topic_data?.nota_aprobatoria,
      emite_carnet: certificateData.course_topic_data?.emite_carnet,
    },
    plantilla: {
      id_plantilla_certificado: certificateData.id_plantilla_certificado,
      archivo_plantilla_certificado: certificateData.plantilla_certificado_archivo,
      id_plantilla_carnet: certificateData.id_plantilla_carnet,
    },
    firmas: {
      facilitator_id: certificateData.facilitator_id,
      facilitator_data: certificateData.facilitator_data,
      sha_signature_id: certificateData.sha_signature_id,
      sha_signature_data: certificateData.sha_signature_data ?? null,
    },
    coordenadas: certCoords || undefined,
    metadatos: {
      generated_at: new Date().toISOString(),
      generated_by: "custom_certificate_generation",
    },
  };

  return JSON.stringify(snapshot, null, 2);
}

export async function saveCustomCertificatesToDatabase(
  certificateData: CertificateGeneration,
  participants: CustomParticipant[],
  certCoords?: CertCoordinateConfig,
): Promise<{
  success: boolean;
  message: string;
  certificateIds?: number[];
  participantIds?: number[];
  certificateNumbers?: CustomCertificateWithNumbers[];
}> {
  try {
    const updatedCertificateData = { ...certificateData };

    if (certificateData.facilitator_id) {
      try {
        const facilitatorData = await getFacilitatorData(certificateData.facilitator_id);
        if (facilitatorData) {
          updatedCertificateData.facilitator_data = facilitatorData as unknown as Facilitador;
        }
      } catch (e) {
        console.warn("Failed to fetch facilitator data:", e);
      }
    }

    if (!hasSignatureImage(certificateData.sha_signature_data)) {
      try {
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
      } catch (e) {
        console.warn("Failed to fetch SHA signature data:", e);
      }
    }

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
      (!osiData.id_sede ||
        !osiData.id_ciudad ||
        !osiData.empresa_id) &&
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
          if (!osiData.empresa_id && osiMatch.id_empresa) {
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
          "[saveCustomCertificatesToDatabase] Failed to resolve OSI sede metadata fallback:",
          err,
        );
      }
    }

    const emissionDate =
      certificateData.date || new Date().toLocaleDateString("en-CA");
    const batchEmissionDate = emissionDate;

    const certificateIds: number[] = [];
    const participantIds: number[] = [];
    const certificateNumbers: CustomCertificateWithNumbers[] = [];

    for (let i = 0; i < participants.length; i++) {
      const participant = participants[i];

      const participantId = await createOrUpdateParticipant(participant);

      if (!participantId) {
        console.error("FAILED: Could not create/update participant:", participant.name);
        continue;
      }

      participantIds.push(participantId);

      const currentControlNumbers = {
        nro_libro: participant.nro_libro,
        nro_hoja: participant.nro_hoja,
        nro_linea: participant.nro_linea,
        nro_control: participant.nro_control,
      };

      const certificateRecord: CustomCertificateRecord = {
        id_participante: participantId || null,
        id_empresa: updatedCertificateData.osi_data?.empresa_id || null,
        id_curso: updatedCertificateData.course_topic_data?.id
          ? parseInt(updatedCertificateData.course_topic_data.id)
          : null,
        id_ciudad: updatedCertificateData.osi_data?.id_ciudad || null,
        id_sede: updatedCertificateData.osi_data?.id_sede || null,
        fecha_emision: batchEmissionDate,
        fecha_vencimiento: updatedCertificateData.fecha_vencimiento || null,
        nro_osi: updatedCertificateData.osi_data?.nro_osi
          ? typeof updatedCertificateData.osi_data.nro_osi === "string"
            ? parseInt(updatedCertificateData.osi_data.nro_osi.replace(/[^\d]/g, "")) || null
            : updatedCertificateData.osi_data.nro_osi
          : null,
        id_estado: updatedCertificateData.id_estado || null,
        id_facilitador: updatedCertificateData.facilitator_id
          ? parseInt(updatedCertificateData.facilitator_id)
          : null,
        id_plantilla_certificado: updatedCertificateData.id_plantilla_certificado || null,
        id_plantilla_carnet: updatedCertificateData.id_plantilla_carnet || null,
        calificacion:
          participant.score != null && Number.isFinite(Number(participant.score))
            ? Math.round(Number(participant.score))
            : 0,
        is_active: true,
        nro_libro: currentControlNumbers.nro_libro,
        nro_hoja: currentControlNumbers.nro_hoja,
        nro_linea: currentControlNumbers.nro_linea,
        nro_control: currentControlNumbers.nro_control,
        created_by: actorUserId,
      };

      if (!certificateRecord.id_participante) {
        console.error("FAILED: Missing participant ID for certificate:", participant.name);
        continue;
      }

      const snapshot = generateCustomSnapshot(
        updatedCertificateData,
        participant,
        participantId,
        currentControlNumbers.nro_libro,
        currentControlNumbers.nro_hoja,
        currentControlNumbers.nro_linea,
        currentControlNumbers.nro_control,
        batchEmissionDate,
        certCoords,
      );

      const { data: certificateInsert, error: certificateError } = await supabase
        .from("certificados")
        .insert({ ...certificateRecord, snapshot_contenido: snapshot })
        .select("id, nro_libro, nro_hoja, nro_linea, nro_control")
        .single();

      if (certificateError) {
        console.error("FAILED: Certificate insertion error for participant:", participant.name, certificateError);
        continue;
      }

      if (certificateInsert) {
        certificateIds.push(certificateInsert.id);
        certificateNumbers.push({
          id: certificateInsert.id,
          nro_libro: certificateInsert.nro_libro,
          nro_hoja: certificateInsert.nro_hoja,
          nro_linea: certificateInsert.nro_linea,
          nro_control: certificateInsert.nro_control,
        });

        // Fix snapshot with actual DB-returned control numbers only if the
        // trigger overwrote the app-supplied values. Skipping the UPDATE
        // when nothing changed avoids a full TOAST rewrite of the snapshot.
        const triggerChangedNumbers =
          certificateInsert.nro_libro !== currentControlNumbers.nro_libro ||
          certificateInsert.nro_hoja !== currentControlNumbers.nro_hoja ||
          certificateInsert.nro_linea !== currentControlNumbers.nro_linea ||
          certificateInsert.nro_control !== currentControlNumbers.nro_control;

        if (triggerChangedNumbers) {
          try {
            const snapshotObj = JSON.parse(snapshot);
            snapshotObj.certificado.nro_libro = certificateInsert.nro_libro;
            snapshotObj.certificado.nro_hoja = certificateInsert.nro_hoja;
            snapshotObj.certificado.nro_linea = certificateInsert.nro_linea;
            snapshotObj.certificado.nro_control = certificateInsert.nro_control;
            const correctedSnapshot = JSON.stringify(snapshotObj, null, 2);

            const { error: snapshotFixError } = await supabase
              .from("certificados")
              .update({ snapshot_contenido: correctedSnapshot })
              .eq("id", certificateInsert.id);
            if (snapshotFixError) {
              console.warn("WARNING: Failed to update snapshot with corrected control numbers:", snapshotFixError);
            }
          } catch (parseError) {
            console.warn("Failed to correct snapshot control numbers:", parseError);
          }
        }
      }
    }

    if (certificateIds.length === 0) {
      return {
        success: false,
        message: "No certificates were saved to database",
      };
    }

    return {
      success: true,
      message: `Successfully saved ${certificateIds.length} certificates`,
      certificateIds,
      participantIds,
      certificateNumbers,
    };
  } catch (error) {
    console.error("Critical error in saveCustomCertificatesToDatabase:", error);
    return {
      success: false,
      message: "Unexpected error saving certificates",
    };
  }
}
