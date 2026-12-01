"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import {
  Carnet,
  CarnetGeneration,
  CarnetFilters,
  CarnetSearchResult,
  CarnetRelationships,
} from "@/types";
import { QRService } from "@/lib/qr-service";

export async function saveCarnetsToDatabase(
  carnetData: CarnetGeneration[],
  certificateIds: number[],
): Promise<{ success: boolean; message: string; carnetIds?: number[] }> {
  try {
    console.log("💾 saveCarnetsToDatabase called with:", {
      carnetCount: carnetData.length,
      certificateCount: certificateIds.length,
      firstCarnet: carnetData[0],
      firstCertificateId: certificateIds[0],
    });

    const supabase = await createClient();

    if (carnetData.length !== certificateIds.length) {
      console.error("❌ Mismatch between carnets and certificates");
      return {
        success: false,
        message: "Number of carnets must match number of certificates",
      };
    }

    const carnetIds: number[] = [];

    // Process all carnets in parallel for much faster preparation
    const carnetPromises = carnetData.map(async (carnet, i) => {
      const certificateId = certificateIds[i];
      try {
        // Generate QR code for carnet verification
        const qrIdentifier = (carnet as any).uuid || certificateId;
        const qrData = QRService.generateQRData(qrIdentifier);
        const qrDataURL = await QRService.generateQRDataURL({
          data: qrData,
          size: 150,
          level: "M",
          includeMargin: true,
        });

        // Ensure name is uppercase for both DB and snapshot
        const nombre_participante_upper =
          carnet.nombre_participante.toUpperCase();

        // Create snapshot content for carnet
        const snapshotContent = JSON.stringify({
          ...carnet,
          nombre_participante: nombre_participante_upper,
          qr_code: qrDataURL,
          generated_at: new Date().toISOString(),
          id_plantilla_carnet: carnet.id_plantilla_carnet || null,
        });

        return {
          id_certificado: certificateId,
          id_participante: carnet.id_participante,
          id_empresa: carnet.id_empresa,
          id_curso: carnet.id_curso,
          id_osi: carnet.id_osi,
          titulo_curso: carnet.titulo_curso,
          subtitulo_curso: carnet.subtitulo_curso,
          fecha_emision: carnet.fecha_emision,
          fecha_vencimiento: carnet.fecha_vencimiento,
          nombre_participante: nombre_participante_upper,
          cedula_participante: carnet.cedula_participante,
          empresa_participante: carnet.empresa_participante,
          qr_code: qrDataURL,
          snapshot_contenido: snapshotContent,
          is_active: true,
        };
      } catch (err) {
        console.error(
          `💥 Error preparing carnet data for participant ${carnet.nombre_participante}:`,
          err,
        );
        throw err;
      }
    });

    const preparedCarnets = await Promise.all(carnetPromises);

    console.log("💾 Inserting carnets in bulk into database...");
    const { data, error } = await supabase
      .from("carnets")
      .insert(preparedCarnets)
      .select("id");

    if (error) {
      console.error("❌ Database error bulk inserting carnets:", error);
      return {
        success: false,
        message: `Error saving carnets: ${error.message}`,
      };
    }

    if (data) {
      // Map returned data to IDs correctly
      const ids = data.map((row) => row.id);
      console.log(`✅ ${ids.length} carnets saved with IDs:`, ids);

      return {
        success: true,
        message: `Successfully saved ${ids.length} carnets`,
        carnetIds: ids,
      };
    }

    return {
      success: true,
      message: `Successfully saved ${preparedCarnets.length} carnets`,
      carnetIds: [],
    };
  } catch (error) {
    console.error("💥 Critical error in saveCarnetsToDatabase:", error);
    return {
      success: false,
      message: "Unexpected error saving carnets to database",
    };
  }
}

export async function getCarnetsByFilters(
  filters: CarnetFilters = {},
): Promise<{ success: boolean; data?: CarnetSearchResult; error?: string }> {
  try {
    const supabase = await createClient();

    // Explicit columns — excludes heavy TOAST blobs (snapshot_contenido,
    // qr_code) that are not rendered in the carnets management table.
    let query = supabase.from("carnets").select(`
        id,
        id_certificado,
        id_participante,
        id_empresa,
        id_curso,
        id_osi,
        fecha_emision,
        fecha_vencimiento,
        is_active,
        created_at,
        titulo_curso,
        subtitulo_curso,
        nombre_participante,
        cedula_participante,
        empresa_participante,
        certificado:certificados(
          id,
          calificacion,
          created_at,
          fecha_emision,
          fecha_vencimiento,
          nro_libro,
          nro_hoja,
          nro_linea,
          nro_control
        ),
        participante:participantes_certificados(
          id,
          nombre,
          cedula,
          nacionalidad,
          empresa_actual
        ),
        empresa:empresas(
          id,
          razon_social,
          rif,
          direccion_fiscal
        ),
        curso:catalogo_servicios(
          id,
          nombre,
          contenido_curso,
          carga_horaria_std,
          emite_carnet
        )
      `, { count: "exact" });

    // Apply filters
    if (filters.searchTerm) {
      query = query.or(`
        nombre_participante.ilike.%${filters.searchTerm}%,
        cedula_participante.ilike.%${filters.searchTerm}%,
        titulo_curso.ilike.%${filters.searchTerm}%,
        subtitulo_curso.ilike.%${filters.searchTerm}%,
        empresa_participante.ilike.%${filters.searchTerm}%
      `);
    }

    if (filters.companyId) {
      query = query.eq("id_empresa", filters.companyId);
    }

    if (filters.courseId) {
      query = query.eq("id_curso", filters.courseId);
    }

    if (filters.osiId) {
      query = query.eq("id_osi", filters.osiId);
    }

    if (filters.participantId) {
      query = query.eq("id_participante", filters.participantId);
    }

    if (filters.dateFrom) {
      query = query.gte("fecha_emision", filters.dateFrom);
    }

    if (filters.dateTo) {
      query = query.lte("fecha_emision", filters.dateTo);
    }

    if (filters.isActive !== undefined) {
      query = query.eq("is_active", filters.isActive);
    }

    if (filters.hasExpirationDate) {
      query = query.not("fecha_vencimiento", "is", null);
    }

    // Execute filtered query — count comes from the same filtered query,
    // not a separate unfiltered scan of the whole table.
    const { data: carnets, count: totalCount, error } = await query.order("created_at", {
      ascending: false,
    });

    if (error) {
      console.error("Error fetching carnets:", error);
      return {
        success: false,
        error: "Error fetching carnets",
      };
    }

    return {
      success: true,
      data: {
        carnets: carnets as unknown as Carnet[],
        totalCount: totalCount || 0,
      },
    };
  } catch (error) {
    console.error("Error in getCarnetsByFilters:", error);
    return {
      success: false,
      error: "Unexpected error fetching carnets",
    };
  }
}

export async function getCarnetById(
  id: number,
): Promise<{ success: boolean; data?: Carnet; error?: string }> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("carnets")
      .select(
        `
        *,
        certificado:certificados(
          id,
          calificacion,
          created_at,
          fecha_emision,
          fecha_vencimiento,
          nro_libro,
          nro_hoja,
          nro_linea,
          nro_control,
          qr_code,
          id_plantilla_carnet
        ),
        participante:participantes_certificados(
          id,
          nombre,
          cedula,
          nacionalidad,
          empresa_actual
        ),
        empresa:empresas(
          id,
          razon_social,
          rif,
          direccion_fiscal
        ),
        curso:catalogo_servicios(
          id,
          nombre,
          contenido_curso,
          carga_horaria_std,
          emite_carnet
        )
      `,
      )
      .eq("id", id)
      .single();

    if (error) {
      console.error("Error fetching carnet:", error);
      return {
        success: false,
        error: "Error fetching carnet",
      };
    }

    return {
      success: true,
      data: data as Carnet,
    };
  } catch (error) {
    console.error("Error in getCarnetById:", error);
    return {
      success: false,
      error: "Unexpected error fetching carnet",
    };
  }
}

export async function getCarnetsByCertificateId(
  certificateId: number,
): Promise<{ success: boolean; data?: Carnet[]; error?: string }> {
  try {
    const supabase = await createClient();

    console.log(`🔍 Fetching carnets for certificate ID: ${certificateId}`);

    const { data, error } = await supabase
      .from("carnets")
      .select(
        `
        *,
        certificado:certificados(
          id,
          calificacion,
          created_at,
          fecha_emision,
          fecha_vencimiento,
          nro_libro,
          nro_hoja,
          nro_linea,
          nro_control,
          qr_code
        ),
        participante:participantes_certificados(
          id,
          nombre,
          cedula,
          nacionalidad,
          empresa_actual
        ),
        empresa:empresas(
          id,
          razon_social,
          rif,
          direccion_fiscal
        ),
        curso:catalogo_servicios(
          id,
          nombre,
          contenido_curso,
          carga_horaria_std,
          nota_aprobatoria,
          emite_carnet
        )
      `,
      )
      .eq("id_certificado", certificateId)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("❌ Error fetching carnets by certificate ID:", error);
      return {
        success: false,
        error: "Error fetching carnets by certificate ID",
      };
    }

    console.log(
      `✅ Found ${data?.length || 0} carnets for certificate ${certificateId}`,
    );

    return {
      success: true,
      data: data as Carnet[],
    };
  } catch (error) {
    console.error("Error in getCarnetsByCertificateId:", error);
    return {
      success: false,
      error: "Unexpected error fetching carnets by certificate ID",
    };
  }
}

export async function getCarnetsRelationships(
  osiId: number,
): Promise<{ success: boolean; data?: CarnetRelationships; error?: string }> {
  try {
    const supabase = await createClient();

    // Get all related data for the OSI
    const [
      certificatesResult,
      carnetsResult,
      osiResult,
      participantsResult,
      companiesResult,
      coursesResult,
    ] = await Promise.all([
      // Get certificates for this OSI
      supabase
        .from("certificados")
        .select(
          `
          *,
          participante:participantes_certificados(
            id,
            nombre,
            cedula,
            nacionalidad,
            empresa_actual
          ),
          empresa:empresas(
            id,
            razon_social,
            rif,
            direccion_fiscal
          ),
          curso:catalogo_servicios(
            id,
            nombre,
            contenido_curso,
            carga_horaria_std,
            emite_carnet
          )
        `,
        )
        .eq("nro_osi", osiId)
        .order("created_at", { ascending: false }),

      // Get carnets for this OSI
      supabase
        .from("carnets")
        .select(
          `
          *,
          participante:participantes_certificados(
            id,
            nombre,
            cedula,
            nacionalidad,
            empresa_actual
          ),
          empresa:empresas(
            id,
            razon_social,
            rif,
            direccion_fiscal
          ),
          curso:catalogo_servicios(
            id,
            nombre,
            contenido_curso,
            carga_horaria_std,
            emite_carnet
          )
        `,
        )
        .eq("id_osi", osiId)
        .order("created_at", { ascending: false }),

      // Get OSI details
      supabase
        .from("ejecucion_osi")
        .select(
          `
          *,
          empresa:empresas(
            id,
            razon_social,
            rif,
            direccion_fiscal
          )
        `,
        )
        .eq("id", osiId)
        .single(),

      // Get all participants for this OSI
      supabase.from("participantes_certificados").select("*").order("nombre"),

      // Get all companies
      supabase.from("empresas").select("*").order("razon_social"),

      // Get all active services from catalogo_servicios for Capacitacion
      supabase
        .from("catalogo_servicios")
        .select("*")
        .eq("esta_activo", true)
        .eq("id_departamento_ejecutante", 3)
        .order("nombre"),
    ]);

    if (
      certificatesResult.error ||
      carnetsResult.error ||
      osiResult.error ||
      participantsResult.error ||
      companiesResult.error ||
      coursesResult.error
    ) {
      return {
        success: false,
        error: "Error fetching relationship data",
      };
    }

    const relationships: CarnetRelationships = {
      certificates: certificatesResult.data || [],
      carnets: carnetsResult.data || [],
      osi: osiResult.data,
      participants: participantsResult.data || [],
      companies: companiesResult.data || [],
      courses: coursesResult.data || [],
    };

    return {
      success: true,
      data: relationships,
    };
  } catch (error) {
    console.error("Error in getCarnetsRelationships:", error);
    return {
      success: false,
      error: "Unexpected error fetching relationship data",
    };
  }
}

export async function updateCarnetStatus(
  id: number,
  isActive: boolean,
): Promise<{ success: boolean; message: string }> {
  try {
    const supabase = await createClient();

    const { error } = await supabase
      .from("carnets")
      .update({ is_active: isActive })
      .eq("id", id);

    if (error) {
      console.error("Error updating carnet status:", error);
      return {
        success: false,
        message: `Error updating carnet status: ${error.message}`,
      };
    }

    return {
      success: true,
      message: `Carnet ${isActive ? "activated" : "deactivated"} successfully`,
    };
  } catch (error) {
    console.error("Error in updateCarnetStatus:", error);
    return {
      success: false,
      message: "Unexpected error updating carnet status",
    };
  }
}

export async function deleteCarnet(
  id: number,
): Promise<{ success: boolean; message: string }> {
  try {
    const supabase = await createClient();

    const { error } = await supabase.from("carnets").delete().eq("id", id);

    if (error) {
      console.error("Error deleting carnet:", error);
      return {
        success: false,
        message: `Error deleting carnet: ${error.message}`,
      };
    }

    return {
      success: true,
      message: "Carnet deleted successfully",
    };
  } catch (error) {
    console.error("Error in deleteCarnet:", error);
    return {
      success: false,
      message: "Unexpected error deleting carnet",
    };
  }
}

/**
 * Update an existing carnet record
 */
export async function updateCarnetAction(
  certificateId: number,
  carnetData: CarnetGeneration,
) {
  try {
    const supabase = await createClient();

    // 1. Find existing carnet for this certificate
    const { data: existingCarnet, error: findError } = await supabase
      .from("carnets")
      .select("id, id_osi")
      .eq("id_certificado", certificateId)
      .maybeSingle();

    if (findError) throw findError;

    // Ensure we preserve existing id_osi if incoming payload did not provide one
    const resolvedOsiId = carnetData.id_osi ?? existingCarnet?.id_osi ?? null;

    // 2. Prepare QR code
    const qrData = QRService.generateQRData(certificateId);
    const qrDataURL = await QRService.generateQRDataURL({
      data: qrData,
      size: 150,
      level: "M",
      includeMargin: true,
    });

    // Ensure name is uppercase
    const nombre_participante_upper =
      carnetData.nombre_participante.toUpperCase();

    // 3. Prepare snapshot
    const snapshotContent = JSON.stringify({
      ...carnetData,
      id_osi: resolvedOsiId,
      nombre_participante: nombre_participante_upper,
      qr_code: qrDataURL,
      updated_at: new Date().toISOString(),
      id_plantilla_carnet: carnetData.id_plantilla_carnet || null,
    });

    const updateData = {
      id_participante: carnetData.id_participante,
      id_empresa: carnetData.id_empresa,
      id_curso: carnetData.id_curso,
      id_osi: resolvedOsiId,
      titulo_curso: carnetData.titulo_curso,
      subtitulo_curso: carnetData.subtitulo_curso,
      fecha_emision: carnetData.fecha_emision,
      fecha_vencimiento: carnetData.fecha_vencimiento,
      nombre_participante: nombre_participante_upper,
      cedula_participante: carnetData.cedula_participante,
      empresa_participante: carnetData.empresa_participante,
      qr_code: qrDataURL,
      snapshot_contenido: snapshotContent,
    };

    if (existingCarnet) {
      // Update existing record
      const { error: updateError } = await supabase
        .from("carnets")
        .update(updateData)
        .eq("id", existingCarnet.id);

      if (updateError) throw updateError;

      return { success: true, carnetId: existingCarnet.id };
    } else {
      // Create new record if somehow missing
      const { data: newData, error: insertError } = await supabase
        .from("carnets")
        .insert({
          ...updateData,
          id_certificado: certificateId,
          is_active: true,
        })
        .select("id")
        .single();

      if (insertError) throw insertError;

      return { success: true, carnetId: newData.id };
    }
  } catch (error) {
    console.error("Error in updateCarnetAction:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

/**
 * Generates PVC carnets for all active certificates in a batch (by OSI and optional course)
 * that do not already have an active carnet.
 */
export async function generateCarnetsForBatchAction(
  osiNumber: number,
  courseId?: number,
  customFechaVencimiento?: string,
  companyName?: string,
  idEmpresa?: number | null,
  emissionDate?: string | null,
  selectedCertificateIds?: number[],
  customCarnetTitle?: string,
  customCarnetSubtitle?: string,
): Promise<{
  success: boolean;
  message: string;
  generatedCount: number;
  carnetIds?: number[];
}> {
  try {
    const supabase = await createClient();

    if (!osiNumber || isNaN(osiNumber)) {
      return {
        success: false,
        message: "Número de OSI inválido",
        generatedCount: 0,
      };
    }

    // 1. Fetch active certificates for this OSI (and course/company/date if specified)
    let query = supabase
      .from("certificados")
      .select(`
        id,
        uuid,
        id_participante,
        id_empresa,
        id_curso,
        nro_osi,
        nro_control,
        fecha_emision,
        fecha_vencimiento,
        calificacion,
        snapshot_contenido,
        id_plantilla_carnet,
        participantes_certificados (
          id,
          nombre,
          cedula
        ),
        catalogo_servicios (
          id,
          nombre,
          emite_carnet
        ),
        empresas (
          id,
          razon_social
        )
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

    const { data: rawCertificates, error: certError } = await query;
    if (certError) {
      console.error("Error fetching certificates for batch carnets:", certError);
      return {
        success: false,
        message: `Error al consultar certificados: ${certError.message}`,
        generatedCount: 0,
      };
    }

    let certificates = rawCertificates || [];
    if (companyName && !idEmpresa) {
      const targetCompany = companyName.trim().toLowerCase();
      certificates = certificates.filter((c: any) => {
        let snapComp = "";
        if (c.snapshot_contenido) {
          try {
            const snap =
              typeof c.snapshot_contenido === "string"
                ? JSON.parse(c.snapshot_contenido)
                : c.snapshot_contenido;
            snapComp =
              snap?.osi?.cliente_nombre_empresa ||
              snap?.cliente?.nombre_empresa ||
              snap?.empresa?.razon_social ||
              "";
          } catch {}
        }
        const dbComp = Array.isArray(c.empresas)
          ? c.empresas[0]?.razon_social
          : (c.empresas as any)?.razon_social;
        const actualComp = (snapComp || dbComp || "").trim().toLowerCase();
        return actualComp === targetCompany;
      });
    }

    if (!certificates || certificates.length === 0) {
      return {
        success: false,
        message: `No se encontraron certificados activos para la OSI ${osiNumber}`,
        generatedCount: 0,
      };
    }

    const certIds = certificates.map((c) => c.id);

    // 2. Find which certificates already have an active carnet
    const { data: existingCarnets, error: carnetCheckError } = await supabase
      .from("carnets")
      .select("id_certificado")
      .in("id_certificado", certIds)
      .eq("is_active", true);

    if (carnetCheckError) {
      console.error("Error checking existing carnets:", carnetCheckError);
      return {
        success: false,
        message: `Error al verificar carnets existentes: ${carnetCheckError.message}`,
        generatedCount: 0,
      };
    }

    const existingCertIdSet = new Set(
      (existingCarnets || []).map((c) => c.id_certificado),
    );

    const selectedCertIdSet =
      selectedCertificateIds !== undefined ? new Set(selectedCertificateIds) : null;

    if (selectedCertIdSet && selectedCertIdSet.size === 0) {
      return {
        success: false,
        message: "No se seleccionaron certificados para generar carnets.",
        generatedCount: 0,
      };
    }

    // Only consider eligible certificates where participant approved (score >= passingGrade)
    const missingCerts = certificates.filter((c) => {
      if (existingCertIdSet.has(c.id)) return false;
      if (selectedCertIdSet && !selectedCertIdSet.has(c.id)) return false;

      let snap: any = {};
      if (c.snapshot_contenido) {
        try {
          snap = JSON.parse(c.snapshot_contenido);
        } catch {
          // ignore parsing error
        }
      }

      const passingGrade =
        snap.certificado_detalles?.passing_grade ??
        snap.curso?.nota_aprobatoria ??
        ((c.catalogo_servicios as any)?.[0]?.nota_aprobatoria ||
          (c.catalogo_servicios as any)?.nota_aprobatoria) ??
        14;

      const score =
        snap.participante?.score ??
        snap.certificado?.calificacion ??
        c.calificacion ??
        0;

      return score >= passingGrade;
    });

    // Also deactivate any existing carnets in this batch for non-approved participants
    const failingCertIds = certificates
      .filter((c) => {
        let snap: any = {};
        if (c.snapshot_contenido) {
          try {
            snap = JSON.parse(c.snapshot_contenido);
          } catch {
            // ignore parsing error
          }
        }

        const passingGrade =
          snap.certificado_detalles?.passing_grade ??
          snap.curso?.nota_aprobatoria ??
          ((c.catalogo_servicios as any)?.[0]?.nota_aprobatoria ||
            (c.catalogo_servicios as any)?.nota_aprobatoria) ??
          14;

        const score =
          snap.participante?.score ??
          snap.certificado?.calificacion ??
          c.calificacion ??
          0;

        return score < passingGrade;
      })
      .map((c) => c.id);

    if (failingCertIds.length > 0) {
      await supabase
        .from("carnets")
        .update({ is_active: false })
        .in("id_certificado", failingCertIds);
    }

    if (missingCerts.length === 0) {
      return {
        success: true,
        message: "Todos los certificados de este lote ya poseen su carnet.",
        generatedCount: 0,
      };
    }

    // 3. Resolve default active carnet template in case course doesn't specify one
    const { data: defaultTemplate } = await supabase
      .from("plantillas_carnets")
      .select("id")
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // 3.1 Resolve OSI id from v_osi_formato_completo or ejecucion_osi if possible
    let osiIdFromDb: number | null = null;
    try {
      const cleanOsi = String(osiNumber).replace(/[^\d]/g, "");
      const { data: osiRow } = await supabase
        .from("v_osi_formato_completo")
        .select("id_osi")
        .eq("nro_osi", cleanOsi)
        .limit(1)
        .maybeSingle();
      if (osiRow?.id_osi) {
        osiIdFromDb = osiRow.id_osi;
      } else {
        const { data: ejecRow } = await supabase
          .from("ejecucion_osi")
          .select("id")
          .eq("nro_osi_secuencial", cleanOsi)
          .limit(1)
          .maybeSingle();
        if (ejecRow?.id) {
          osiIdFromDb = ejecRow.id;
        }
      }
    } catch {
      // ignore lookup error
    }

    const formatDateStr = (dateInput: any) => {
      if (!dateInput) return "";
      if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
        return dateInput;
      }
      const d = new Date(dateInput);
      if (isNaN(d.getTime())) return "";
      const year = d.getUTCFullYear();
      const month = String(d.getUTCMonth() + 1).padStart(2, "0");
      const day = String(d.getUTCDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    };

    // 4. Build carnet generation records
    const carnetDataList: (CarnetGeneration & { uuid?: string })[] = [];
    const carnetCertificateIds: number[] = [];
    const certsToUpdateExpiry: number[] = [];

    for (const cert of missingCerts) {
      let snap: any = {};
      if (cert.snapshot_contenido) {
        try {
          snap = JSON.parse(cert.snapshot_contenido);
        } catch {
          // ignore parsing error
        }
      }

      const participantName =
        (Array.isArray(cert.participantes_certificados)
          ? cert.participantes_certificados[0]?.nombre
          : (cert.participantes_certificados as any)?.nombre) ||
        snap.participante?.nombre ||
        snap.nombre_participante ||
        "";

      const participantCedula =
        (Array.isArray(cert.participantes_certificados)
          ? cert.participantes_certificados[0]?.cedula
          : (cert.participantes_certificados as any)?.cedula) ||
        snap.participante?.cedula ||
        snap.cedula_participante ||
        "";

      const courseTitle =
        customCarnetTitle?.trim() ||
        snap.certificado_detalles?.carnet_title ||
        snap.carnet_title ||
        snap.certificado_detalles?.title ||
        snap.certificate_title ||
        snap.titulo_curso ||
        (Array.isArray(cert.catalogo_servicios)
          ? cert.catalogo_servicios[0]?.nombre
          : (cert.catalogo_servicios as any)?.nombre) ||
        "";

      const courseSubtitle =
        customCarnetSubtitle?.trim() ||
        snap.certificado_detalles?.carnet_subtitle ||
        snap.carnet_subtitle ||
        snap.certificado_detalles?.subtitle ||
        snap.certificate_subtitle ||
        snap.subtitulo_curso ||
        null;

      const companyNameResolved =
        snap.osi?.cliente_nombre_empresa ||
        companyName ||
        (Array.isArray(cert.empresas)
          ? cert.empresas[0]?.razon_social
          : (cert.empresas as any)?.razon_social) ||
        snap.empresa?.razon_social ||
        snap.empresa_participante ||
        null;

      const emissionDate =
        formatDateStr(snap.certificado_detalles?.date || snap.certificado?.fecha_emision || cert.fecha_emision) ||
        new Date().toISOString().split("T")[0];

      const expiryDate =
        formatDateStr(customFechaVencimiento) ||
        formatDateStr(snap.fecha_vencimiento || snap.certificado?.fecha_vencimiento || cert.fecha_vencimiento);

      if (!expiryDate) {
        return {
          success: false,
          message: "Se requiere indicar una Fecha de Vencimiento para generar los carnets.",
          generatedCount: 0,
        };
      }

      // If customFechaVencimiento was provided and cert didn't have it, mark to sync
      if (customFechaVencimiento && cert.fecha_vencimiento !== expiryDate) {
        certsToUpdateExpiry.push(cert.id);
      }

      const plantillaId =
        cert.id_plantilla_carnet ||
        snap.id_plantilla_carnet ||
        snap.plantilla?.id_plantilla_carnet ||
        defaultTemplate?.id ||
        null;

      const participantId =
        cert.id_participante ||
        (Array.isArray(cert.participantes_certificados)
          ? cert.participantes_certificados[0]?.id
          : (cert.participantes_certificados as any)?.id) ||
        snap.participante?.id ||
        null;

      const companyId =
        cert.id_empresa ||
        snap.empresa?.id ||
        snap.id_empresa ||
        null;

      const effectiveCourseId =
        cert.id_curso ||
        courseId ||
        snap.id_curso ||
        snap.curso?.id ||
        null;

      const effectiveOsiId =
        snap.osi?.id_osi ||
        snap.osi?.id ||
        snap.id_osi ||
        snap.osi_data?.id ||
        osiIdFromDb ||
        null;

      carnetDataList.push({
        id_certificado: cert.id,
        id_participante: participantId || 0,
        id_empresa: companyId,
        id_curso: effectiveCourseId,
        id_osi: effectiveOsiId,
        titulo_curso: courseTitle,
        subtitulo_curso: courseSubtitle,
        fecha_emision: emissionDate,
        fecha_vencimiento: expiryDate,
        nombre_participante: participantName,
        cedula_participante: participantCedula,
        empresa_participante: companyNameResolved,
        id_plantilla_carnet: plantillaId,
        nro_control: cert.nro_control || 0,
        uuid: cert.uuid,
      });

      carnetCertificateIds.push(cert.id);
    }

    // 5. Save carnets
    const result = await saveCarnetsToDatabase(carnetDataList, carnetCertificateIds);

    if (!result.success) {
      return {
        success: false,
        message: result.message,
        generatedCount: 0,
      };
    }

    // 6. If expiry date was customized or template missing, update certificates for consistency
    if (customFechaVencimiento && certsToUpdateExpiry.length > 0) {
      const formattedExpiry = formatDateStr(customFechaVencimiento);
      await supabase
        .from("certificados")
        .update({ fecha_vencimiento: formattedExpiry })
        .in("id", certsToUpdateExpiry);
    }

    if (defaultTemplate?.id) {
      const certsNeedingTemplate = missingCerts
        .filter((c) => !c.id_plantilla_carnet)
        .map((c) => c.id);
      if (certsNeedingTemplate.length > 0) {
        await supabase
          .from("certificados")
          .update({ id_plantilla_carnet: defaultTemplate.id })
          .in("id", certsNeedingTemplate);
      }
    }

    // Also update snapshots if skip_carnets was previously true
    for (const cert of missingCerts) {
      if (cert.snapshot_contenido) {
        try {
          const s = JSON.parse(cert.snapshot_contenido);
          if (s.certificado_detalles?.skip_carnets === true) {
            s.certificado_detalles.skip_carnets = false;
            if (customFechaVencimiento && s.certificado) {
              s.certificado.fecha_vencimiento = formatDateStr(customFechaVencimiento);
            }
            await supabase
              .from("certificados")
              .update({ snapshot_contenido: JSON.stringify(s) })
              .eq("id", cert.id);
          }
        } catch {
          // ignore snapshot parse error
        }
      }
    }

    revalidatePath("/dashboard/capacitacion/gestion-certificados");
    revalidatePath("/dashboard/capacitacion/gestion-osi");

    return {
      success: true,
      message: `Se generaron exitosamente ${carnetDataList.length} carnets para el lote.`,
      generatedCount: carnetDataList.length,
      carnetIds: result.carnetIds,
    };
  } catch (error) {
    console.error("Error in generateCarnetsForBatchAction:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Error inesperado al generar carnets",
      generatedCount: 0,
    };
  }
}

/**
 * Generate a single carnet for an individual active certificate (works for any course,
 * including courses with emite_carnet = false or manual certificates without OSI).
 */
export async function generateSingleCarnetAction(
  certificateId: number,
  fechaVencimiento: string,
  carnetTitle?: string,
  carnetSubtitle?: string,
): Promise<{ success: boolean; message: string; carnetId?: number }> {
  try {
    const supabase = await createClient();

    if (!certificateId || isNaN(certificateId)) {
      return { success: false, message: "ID de certificado inválido." };
    }
    if (!fechaVencimiento?.trim()) {
      return {
        success: false,
        message: "Se requiere indicar una Fecha de Vencimiento para generar el carnet.",
      };
    }

    const { data: cert, error: certError } = await supabase
      .from("certificados")
      .select(`
        id,
        uuid,
        id_participante,
        id_empresa,
        id_curso,
        nro_osi,
        nro_control,
        fecha_emision,
        fecha_vencimiento,
        calificacion,
        is_active,
        snapshot_contenido,
        id_plantilla_carnet,
        participantes_certificados (
          id,
          nombre,
          cedula
        ),
        catalogo_servicios (
          id,
          nombre,
          nota_aprobatoria
        ),
        empresas (
          id,
          razon_social
        )
      `)
      .eq("id", certificateId)
      .maybeSingle();

    if (certError || !cert) {
      return { success: false, message: "No se encontró el certificado." };
    }
    if (!cert.is_active) {
      return {
        success: false,
        message: "No se puede generar carnet para un certificado anulado.",
      };
    }

    const { data: existingCarnet } = await supabase
      .from("carnets")
      .select("id")
      .eq("id_certificado", certificateId)
      .eq("is_active", true)
      .maybeSingle();

    if (existingCarnet) {
      return {
        success: false,
        message: "Este certificado ya posee un carnet activo.",
      };
    }

    let snap: any = {};
    if (cert.snapshot_contenido) {
      try {
        snap =
          typeof cert.snapshot_contenido === "string"
            ? JSON.parse(cert.snapshot_contenido)
            : cert.snapshot_contenido;
      } catch {
        // ignore snapshot parse error
      }
    }

    const servicio = Array.isArray(cert.catalogo_servicios)
      ? cert.catalogo_servicios[0]
      : (cert.catalogo_servicios as any);
    const passingGrade = Number(
      snap.certificado_detalles?.passing_grade ??
        snap.curso?.nota_aprobatoria ??
        servicio?.nota_aprobatoria ??
        14,
    );
    const score = Number(
      snap.participante?.score ??
        snap.certificado?.calificacion ??
        cert.calificacion ??
        0,
    );

    if (score < passingGrade) {
      return {
        success: false,
        message: `El participante no aprobó el curso (nota: ${score}, mínima: ${passingGrade}).`,
      };
    }

    const { data: defaultTemplate } = await supabase
      .from("plantillas_carnets")
      .select("id")
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let osiIdFromDb: number | null = null;
    if (cert.nro_osi != null) {
      const cleanOsi = String(cert.nro_osi).replace(/[^\d]/g, "");
      const { data: osiRow } = await supabase
        .from("v_osi_formato_completo")
        .select("id_osi")
        .eq("nro_osi", cleanOsi)
        .limit(1)
        .maybeSingle();
      if (osiRow?.id_osi) {
        osiIdFromDb = osiRow.id_osi;
      } else {
        const { data: ejecRow } = await supabase
          .from("ejecucion_osi")
          .select("id")
          .eq("nro_osi_secuencial", cleanOsi)
          .limit(1)
          .maybeSingle();
        if (ejecRow?.id) osiIdFromDb = ejecRow.id;
      }
    }

    const participante = Array.isArray(cert.participantes_certificados)
      ? cert.participantes_certificados[0]
      : (cert.participantes_certificados as any);
    const empresa = Array.isArray(cert.empresas)
      ? cert.empresas[0]
      : (cert.empresas as any);

    const participantName =
      participante?.nombre ||
      snap.participante?.nombre ||
      snap.nombre_participante ||
      "";
    const participantCedula =
      participante?.cedula ||
      snap.participante?.cedula ||
      snap.cedula_participante ||
      "";
    const courseTitle =
      carnetTitle?.trim() ||
      snap.certificado_detalles?.carnet_title ||
      snap.carnet_title ||
      snap.certificado_detalles?.title ||
      snap.certificate_title ||
      snap.titulo_curso ||
      servicio?.nombre ||
      "";
    const courseSubtitle =
      carnetSubtitle?.trim() ||
      snap.certificado_detalles?.carnet_subtitle ||
      snap.carnet_subtitle ||
      snap.certificado_detalles?.subtitle ||
      snap.certificate_subtitle ||
      snap.subtitulo_curso ||
      null;
    const companyNameResolved =
      snap.osi?.cliente_nombre_empresa ||
      snap.cliente?.nombre_empresa ||
      empresa?.razon_social ||
      snap.empresa?.razon_social ||
      snap.empresa_participante ||
      null;

    const formatDateStr = (dateInput: any) => {
      if (!dateInput) return "";
      if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
        return dateInput;
      }
      const d = new Date(dateInput);
      if (isNaN(d.getTime())) return "";
      return d.toISOString().split("T")[0];
    };

    const emissionDate =
      formatDateStr(
        snap.certificado_detalles?.date ||
          snap.certificado?.fecha_emision ||
          cert.fecha_emision,
      ) || new Date().toISOString().split("T")[0];
    const expiryDate = formatDateStr(fechaVencimiento);

    const carnetData: CarnetGeneration & { uuid?: string } = {
      id_certificado: cert.id,
      id_participante: cert.id_participante || participante?.id || snap.participante?.id || 0,
      id_empresa: cert.id_empresa || snap.empresa?.id || snap.id_empresa || null,
      id_curso: cert.id_curso || snap.id_curso || snap.curso?.id || null,
      id_osi:
        snap.osi?.id_osi ||
        snap.osi?.id ||
        snap.id_osi ||
        snap.osi_data?.id ||
        osiIdFromDb ||
        null,
      titulo_curso: courseTitle,
      subtitulo_curso: courseSubtitle,
      fecha_emision: emissionDate,
      fecha_vencimiento: expiryDate,
      nombre_participante: participantName,
      cedula_participante: participantCedula,
      empresa_participante: companyNameResolved,
      id_plantilla_carnet:
        cert.id_plantilla_carnet ||
        snap.id_plantilla_carnet ||
        snap.plantilla?.id_plantilla_carnet ||
        defaultTemplate?.id ||
        null,
      nro_control: cert.nro_control || 0,
      uuid: cert.uuid,
    };

    const result = await saveCarnetsToDatabase([carnetData], [cert.id]);
    if (!result.success) {
      return { success: false, message: result.message };
    }

    if (cert.fecha_vencimiento !== expiryDate) {
      await supabase
        .from("certificados")
        .update({ fecha_vencimiento: expiryDate })
        .eq("id", cert.id);
    }

    revalidatePath("/dashboard/capacitacion/gestion-certificados");
    revalidatePath("/dashboard/capacitacion/gestion-osi");

    return {
      success: true,
      message: `Carnet generado exitosamente para ${participantName}.`,
      carnetId: result.carnetIds?.[0],
    };
  } catch (error) {
    console.error("Error in generateSingleCarnetAction:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Error inesperado al generar carnet",
    };
  }
}

