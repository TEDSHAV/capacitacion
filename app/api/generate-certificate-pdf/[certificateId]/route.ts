import { NextRequest, NextResponse } from "next/server";
import { getCertificateById } from "@/app/actions/certificados";
import { CertificateGenerator } from "@/lib/certificate-generator";
import { hasSignatureImage } from "@/lib/sha-signature";
import {
  getSignatureDataServer,
  getDefaultShaSignatureServer,
  getFacilitatorDataServer,
  getCertificateTemplateServer,
} from "@/app/actions/certificate-data";
import { CertificateGeneration } from "@/types";
import { registerCustomCoordinates } from "@/lib/custom-certificate-generator";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ certificateId: string }> },
) {
  try {
    const resolvedParams = await params;
    const rawId = resolvedParams.certificateId;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);
    const isNumeric = /^\d+$/.test(rawId);

    if (!isUuid && !isNumeric) {
      return NextResponse.json(
        { error: "Invalid certificate ID" },
        { status: 400 },
      );
    }

    const certificateIdentifier = isNumeric ? parseInt(rawId, 10) : rawId;

    // Get certificate data from database
    // Public endpoint — no auth required (used by QR verification page).
    // getCertificateById already filters by is_active = true, so only
    // valid, active certificates are returned.
    const certificate = await getCertificateById(certificateIdentifier);

    if (!certificate) {
      return NextResponse.json(
        { error: "Certificate not found or inactive" },
        { status: 404 },
      );
    }

    // Parse snapshot to reconstruct certificate data
    let snapshotData = null;
    if (certificate.snapshot_contenido) {
      try {
        snapshotData = JSON.parse(certificate.snapshot_contenido);
      } catch (error) {
        return NextResponse.json(
          { error: "Invalid certificate data format" },
          { status: 500 },
        );
      }
    }

    if (!snapshotData) {
      return NextResponse.json(
        { error: "Certificate snapshot not found" },
        { status: 404 },
      );
    }

    // Validate required snapshot fields
    if (!snapshotData.certificado_detalles || !snapshotData.participante) {
      return NextResponse.json(
        { error: "Incomplete certificate data" },
        { status: 500 },
      );
    }

    // Reconstruct certificate data from snapshot
    const certificateData: CertificateGeneration = {
      id: certificate.id.toString(),
      certificate_title:
        snapshotData.certificado_detalles?.title || "Certificate",
      certificate_subtitle:
        snapshotData.certificado_detalles?.subtitle ||
        snapshotData.subtitulo_curso ||
        null,
      date:
        snapshotData.certificado_detalles?.date ||
        new Date().toISOString().split("T")[0],
      location: snapshotData.certificado_detalles?.location || "Unknown",
      horas_estimadas: snapshotData.certificado_detalles?.horas_estimadas,
      passing_grade: snapshotData.certificado_detalles?.passing_grade,
      osi_id: snapshotData.osi?.nro_osi?.toString() || "",
      osi_data: {
        ...snapshotData.osi,
        direccion_ejecucion:
          (snapshotData.osi as any)?.direccion_ejecucion ||
          snapshotData.osi?.direccion_fiscal ||
          "",
      },
      course_topic_id: snapshotData.curso?.id?.toString() || "",
      course_topic_data: snapshotData.curso,
      course_content: snapshotData.certificado_detalles?.course_content,
      participants: [
        {
          id: snapshotData.participante?.id?.toString() || "1",
          name: snapshotData.participante?.name || "Unknown Participant",
          idNumber: snapshotData.participante?.cedula || "Unknown ID",
          nationality: (
            snapshotData.participante?.nacionalidad === "extranjero" ||
            snapshotData.participante?.nacionalidad === "E-" ||
            snapshotData.participante?.nacionalidad === "E" ||
            /^[eE][\s\-:]*/.test(snapshotData.participante?.cedula || "")
              ? "extranjero"
              : "venezolano"
          ) as "venezolano" | "extranjero",
          score:
            snapshotData.participante?.score ??
            snapshotData.certificado?.calificacion ??
            certificate.calificacion ??
            0,
        },
      ],
      facilitator_id: snapshotData.firmas?.facilitator_id?.toString(),
      facilitator_data: snapshotData.firmas?.facilitator_data || null,
      sha_signature_id:
        snapshotData.firmas?.sha_signature_id?.toString() || null,
      sha_signature_data: snapshotData.firmas?.sha_signature_data || undefined,
      fecha_vencimiento: snapshotData.certificado?.fecha_vencimiento,
      id_estado: snapshotData.certificado?.id_estado,
      id_plantilla_certificado:
        certificate.id_plantilla_certificado ||
        snapshotData.plantilla?.id_plantilla_certificado || null,
      plantilla_certificado_archivo:
        snapshotData.plantilla?.archivo_plantilla_certificado || undefined,
    };

    (certificateData as any).is_custom =
      snapshotData.metadatos?.generated_by === "custom_certificate_generation";

    // If custom coordinates were saved in the snapshot, register them so the generator uses them
    if ((certificateData as any).is_custom && snapshotData.coordenadas) {
      const customKey = registerCustomCoordinates(snapshotData.coordenadas);
      (certificateData as any).plantilla_certificado_archivo = customKey;
    }

    // Fetch sha signature, facilitator and template in parallel — they are independent
    const [shaSignatureData, facilitatorRaw, templateData] = await Promise.all([
      !hasSignatureImage((certificateData as any).sha_signature_data)
        ? (certificateData.sha_signature_id
            ? getSignatureDataServer(certificateData.sha_signature_id)
            : Promise.resolve(null)
          )
            .then((data) => data || getDefaultShaSignatureServer())
            .catch((e) => {
              console.warn(
                "Failed to fetch SHA signature data for PDF generation:",
                e,
              );
              return null;
            })
        : Promise.resolve(null),
      certificateData.facilitator_id && !certificateData.facilitator_data
        ? getFacilitatorDataServer(certificateData.facilitator_id).catch(
            (e) => {
              console.warn(
                "Failed to fetch facilitator data for PDF generation:",
                e,
              );
              return null;
            },
          )
        : Promise.resolve(null),
      certificateData.id_plantilla_certificado
        ? getCertificateTemplateServer(
            certificateData.id_plantilla_certificado,
          ).catch((e) => {
            console.warn(
              "Failed to fetch certificate template, using default:",
              e,
            );
            return null;
          })
        : Promise.resolve(null),
    ]);

    if (shaSignatureData) {
      (certificateData as any).sha_signature_data = shaSignatureData;
      if (!certificateData.sha_signature_id && shaSignatureData.id) {
        certificateData.sha_signature_id = shaSignatureData.id.toString();
      }
    }

    if (facilitatorRaw) {
      const facilitatorSignature =
        Array.isArray(facilitatorRaw.firmas) && facilitatorRaw.firmas.length > 0
          ? facilitatorRaw.firmas[0]
          : facilitatorRaw.firmas;

      (certificateData as any).facilitator_data = {
        id: facilitatorRaw.id,
        name: facilitatorRaw.nombre_apellido,
        nombre_apellido: facilitatorRaw.nombre_apellido,
        facilitator: facilitatorRaw.nombre_apellido,
        cargo: "Facilitador", // Default value since column doesn't exist in database
        firma: facilitatorSignature?.url_imagen,
        firma_id: facilitatorRaw.firma_id,
        sha_signature_id: facilitatorRaw.firma_id?.toString(),
        signature_data: facilitatorSignature
          ? {
              id: facilitatorSignature.id,
              representante_sha: facilitatorSignature.nombre,
              firma: facilitatorSignature.url_imagen,
              url_imagen: facilitatorSignature.url_imagen,
              imagen_base64: facilitatorSignature.imagen_base64,
            }
          : undefined,
      };
    }

    // Validate reconstructed data
    if (
      !certificateData.certificate_title ||
      !certificateData.participants[0].name
    ) {
      return NextResponse.json(
        { error: "Invalid certificate data structure" },
        { status: 500 },
      );
    }

    const participant = certificateData.participants[0];

    // Resolve template path from parallel fetch result
    let templateImage = "/templates/certificado.png";
    if (templateData?.archivo) {
      const archivoLower = templateData.archivo.toLowerCase();
      templateImage = templateData.archivo.startsWith("/")
        ? templateData.archivo
        : `/templates/${archivoLower}`;
      // Set the template filename in the data so the generator can use it for coordinate overrides
      // Don't overwrite if already set to a custom key from registerCustomCoordinates
      if (!(certificateData as any).plantilla_certificado_archivo?.startsWith("custom_")) {
        (certificateData as any).plantilla_certificado_archivo = archivoLower;
      }
    }

    // Get seal image
    const sealImage = "/templates/sello.png";

    // Debug logging for control numbers
    const controlNumbersForGenerator = {
      nro_libro: certificate.nro_libro || 0,
      nro_hoja: certificate.nro_hoja || 0,
      nro_linea: certificate.nro_linea || 0,
      nro_control: certificate.nro_control || 0,
    };

    // Generate certificate PDF
    const generator = new CertificateGenerator();

    try {
      const pdfBlob = await generator.generateCertificate({
        participant,
        certificateData,
        templateImage,
        sealImage,
        controlNumbers: controlNumbersForGenerator,
        isPreview: false,
        certificateId: certificate.uuid || certificate.id, // Pass actual certificate UUID or ID for QR code
        singlePage: false, // Use two-page mode (front and back)
        skipQR: !!(certificateData as any).is_custom,
      });

      // Return PDF as response
      return new NextResponse(pdfBlob, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="certificate-${certificate.uuid || certificate.id}.pdf"`,
          "Cache-Control": "no-store, max-age=0", // Disable cache to show latest edits
        },
      });
    } catch (pdfError) {
      console.error("Error in PDF generation:", pdfError);
      return NextResponse.json(
        { error: "Failed to generate certificate PDF" },
        { status: 500 },
      );
    }
  } catch (error) {
    console.error("Error generating certificate PDF:", error);
    return NextResponse.json(
      { error: "Internal server error while generating certificate" },
      { status: 500 },
    );
  }
}
