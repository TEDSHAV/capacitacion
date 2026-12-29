"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  CourseTopic,
  CertificateGeneration,
  CertificateParticipant,
  CertificateOSI,
  CarnetGeneration,
  ManualOSIInput,
  Empresa,
  City,
} from "@/types";
import OSISearch from "./components/osi-search";
import { CertificateForm } from "./components/certificate-form";
import { ManualOSIInput as ManualOSIInputComponent } from "./components/manual-osi-input";
import { useCertificateDraft, CertificateDraft } from "./components/certificate-form/use-certificate-draft";
import { DraftRestoreBanner } from "./components/certificate-form/DraftRestoreBanner";
import {
  saveCertificatesToDatabase,
  updateCertificateAction,
  getPreviousParticipantsByOSIAction,
} from "@/app/actions/certificados";
import { getFacilitatorByOSI } from "@/app/actions/facilitador-portal";
import { normalizeFacilitatorData } from "@/lib/facilitator-utils";
import {
  pickDefaultShaSignature,
  resolveShaSignatureImage,
} from "@/lib/sha-signature";
import { getCompaniesAndCities } from "@/app/actions/companies-cities";
import { updateParticipant } from "@/app/actions/participants";
import { generateDocumentsServer } from "@/lib/document-server-actions";
import {
  getDocumentFileName,
  getDefaultFirmante,
} from "@/lib/document-client-utils";
import { clearSwrModuleCache } from "@/lib/offline/use-swr-cached-data";
import { clearCachedPortalDataByType } from "@/lib/offline/portal-data-cache";

interface GeneracionCertificadoClientProps {
  user: any;
  initialData: any;
  editData?: any;
  initialOsiParam?: string | null;
}

export default function GeneracionCertificadoClient({
  user,
  initialData,
  editData,
  initialOsiParam,
}: GeneracionCertificadoClientProps) {
  const router = useRouter();
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationProgress, setGenerationProgress] = useState({
    currentPhase: "",
    percentage: 0,
    currentCertificate: 0,
    totalCertificates: 0,
  });
  const [selectedOSI, setSelectedOSI] = useState<CertificateOSI | null>(null);
  const [selectedCourseTopic, setSelectedCourseTopic] =
    useState<CourseTopic | null>(null);
  const [courseTopics, setCourseTopics] = useState<CourseTopic[]>([]);
  const [carnetTemplates, setCarnetTemplates] = useState<any[]>(
    initialData.allCarnetTemplates || [],
  );
  const [certificateTemplates, setCertificateTemplates] = useState<any[]>(
    initialData.allCertificateTemplates || [],
  );

  // Manual mode state
  const [osiInputMode, setOsiInputMode] = useState<"automatic" | "manual">(
    "automatic",
  );
  const [manualOSIData, setManualOSIData] = useState<ManualOSIInput>({});
  const [companies, setCompanies] = useState<Empresa[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [hasAttemptedManualSubmission, setHasAttemptedManualSubmission] =
    useState(false);
  const [manualOSIHasAnyCertificates, setManualOSIHasAnyCertificates] =
    useState(false);
  const [manualOSIHasCourseCertificates, setManualOSIHasCourseCertificates] =
    useState(false);
  const [certificateData, setCertificateData] = useState<CertificateGeneration>(
    {
      osi_id: "",
      certificate_title: "",
      certificate_subtitle: "",
      carnet_title: "",
      carnet_subtitle: "",
      passing_grade: 14,
      course_topic_id: "",
      course_topic_data: undefined,
      course_template_id: undefined,
      course_content: "",
      participants: [],
      location: "",
      date: new Date().toISOString().split("T")[0],
      horas_estimadas: undefined,
      facilitator_id: undefined,
      facilitator_data: undefined,
      sha_signature_id: undefined,
      fecha_vencimiento: (() => {
        const exp = new Date();
        exp.setFullYear(exp.getFullYear() + 2);
        return exp.toISOString().split("T")[0];
      })(),
      id_estado: undefined,
      id_plantilla_certificado: undefined,
      generate_documents: true, // Always true
      include_previous_participants: false,
      paperSize: "half-letter-custom", // New default format
      uso_verificacion_facilitador: undefined,
    },
  );

  // Draft restore safeguard: prevents auto-selection effects from clobbering
  // restored draft values (template, course_content, certificate_title, fecha_vencimiento)
  const isRestoringDraftRef = useRef(false);
  // Race condition safeguard: prevents draft restore while handleOSISelect's
  // async facilitator fetch is still in flight
  const [isOSILoading, setIsOSILoading] = useState(false);

  // Use initial data from server component
  const osis = initialData.osis || [];
  const courses = initialData.courses || [];

  // Comprehensive error handling to ensure we always have a string or null
  const error = (() => {
    if (!initialData.error) return null;

    // If it's already a string, return it
    if (typeof initialData.error === "string") return initialData.error;

    // If it's an object with a message property, return the message
    if (
      initialData.error &&
      typeof initialData.error === "object" &&
      "message" in initialData.error
    ) {
      return initialData.error.message;
    }

    // If it's an object with an error property, return that
    if (
      initialData.error &&
      typeof initialData.error === "object" &&
      "error" in initialData.error
    ) {
      return typeof initialData.error.error === "string"
        ? initialData.error.error
        : "Error occurred";
    }

    // Fallback: convert to string if possible, otherwise return generic error
    try {
      return String(initialData.error);
    } catch {
      return "Error loading data";
    }
  })();

  // Auto-set active templates from server-provided data (no POST needed)
  useEffect(() => {
    if (carnetTemplates.length > 0) {
      const activeCarnetTemplate = carnetTemplates.find(
        (t: any) => t.is_active,
      );
      if (activeCarnetTemplate) {
        setCertificateData((prev) => ({
          ...prev,
          id_plantilla_carnet:
            prev.id_plantilla_carnet || activeCarnetTemplate.id,
        }));
      }
    }
    if (certificateTemplates.length > 0) {
      const activeTemplate = certificateTemplates.find((t: any) => t.is_active);
      if (activeTemplate) {
        setCertificateData((prev) => ({
          ...prev,
          id_plantilla_certificado:
            prev.id_plantilla_certificado || activeTemplate.id,
          plantilla_certificado_archivo:
            prev.plantilla_certificado_archivo || activeTemplate.archivo,
        }));
      }
    }
  }, []);

  // Load companies and cities on mount (needed for city lookup in both OSI and manual modes)
  useEffect(() => {
    if (companies.length > 0 && cities.length > 0) return;

    let cancelled = false;
    const loadCompaniesAndCities = async () => {
      try {
        const result = await getCompaniesAndCities();
        if (cancelled) return;
        if (result.success) {
          setCompanies(result.companies || []);
          setCities(result.cities || []);
        }
      } catch (error) {
        // Continue without companies/cities
      }
    };

    loadCompaniesAndCities();

    return () => {
      cancelled = true;
    };
  }, [osiInputMode, companies.length]);

  // Pre-fill form if in edit mode
  useEffect(() => {
    if (editData && editData.certificate) {
      const { certificate, snapshot } = editData;

      // Find OSI in initialData
      const osi = osis.find(
        (o: any) =>
          o.id === certificate.nro_osi?.toString() ||
          o.nro_osi === certificate.nro_osi,
      );
      if (osi) {
        setSelectedOSI(osi);
      } else if (snapshot?.osi) {
        // Fallback to snapshot data if OSI not in current list
        setSelectedOSI(snapshot.osi);
      }

      // Find Course Topic
      const course = courses.find(
        (c: any) =>
          c.id === certificate.id_curso?.toString() ||
          c.cursos_id === certificate.id_curso,
      );
      if (course) {
        setSelectedCourseTopic(course);
      } else if (snapshot?.curso) {
        setSelectedCourseTopic(snapshot.curso);
      }

      // Populate certificate data
      setCertificateData({
        osi_id: certificate.nro_osi?.toString() || "",
        osi_data: snapshot?.osi || osi,
        certificate_title:
          snapshot?.certificado_detalles?.title ||
          certificate.catalogo_servicios?.nombre ||
          certificate.cursos?.nombre ||
          "",
        certificate_subtitle: snapshot?.certificado_detalles?.subtitle || "",
        carnet_title:
          snapshot?.certificado_detalles?.carnet_title ||
          snapshot?.carnet_title ||
          "",
        carnet_subtitle:
          snapshot?.certificado_detalles?.carnet_subtitle ||
          snapshot?.subtitulo_carnet ||
          "",
        passing_grade: snapshot?.certificado_detalles?.passing_grade || 14,
        course_topic_id: certificate.id_curso?.toString() || "",
        course_topic_data: snapshot?.curso || course,
        course_template_id:
          snapshot?.plantilla?.id_plantilla_curso?.toString() ||
          "original-course",
        course_content:
          snapshot?.certificado_detalles?.course_content ||
          certificate.catalogo_servicios?.contenido_curso ||
          certificate.cursos?.contenido_curso ||
          "",
        participants: [
          {
            id: certificate.participantes_certificados?.id,
            name: certificate.participantes_certificados?.nombre || "",
            idNumber: certificate.participantes_certificados?.cedula || "",
            idType:
              certificate.participantes_certificados?.nacionalidad ===
                "extranjero" ||
              certificate.participantes_certificados?.cedula?.startsWith("E")
                ? "E-"
                : "V-",
            nationality:
              certificate.participantes_certificados?.nacionalidad ||
              "venezolano",
            score: certificate.calificacion || 0,
            company: certificate.empresas?.razon_social || "",
          },
        ],
        location: snapshot?.certificado_detalles?.location || "",
        date:
          certificate.fecha_emision || new Date().toISOString().split("T")[0],
        horas_estimadas:
          snapshot?.certificado_detalles?.horas_estimadas ||
          certificate.catalogo_servicios?.carga_horaria_std ||
          course?.horas_estimadas ||
          certificate.cursos?.horas_estimadas,
        facilitator_id: certificate.id_facilitador?.toString(),
        facilitator_data: snapshot?.firmas?.facilitator_data,
        sha_signature_id: snapshot?.firmas?.sha_signature_id,
        fecha_vencimiento: certificate.fecha_vencimiento || undefined,
        id_estado: certificate.id_estado,
        id_plantilla_certificado: certificate.id_plantilla_certificado,
        plantilla_certificado_archivo:
          snapshot?.plantilla?.archivo_plantilla_certificado,
        generate_documents: false, // Default to false for single edit
        skip_carnets: snapshot?.certificado_detalles?.skip_carnets === true,
        uso_verificacion_facilitador:
          certificate.uso_portal_facilitador ?? undefined,
      });
    }
  }, [editData, osis, courses]);

  // Effect to sync course content when selectedCourseTopic changes
  useEffect(() => {
    // Skip when restoring a draft — the draft's course_content/title should be preserved
    if (isRestoringDraftRef.current) return;
    if (selectedCourseTopic && !editData) {
      setCertificateData((prev) => ({
        ...prev,
        course_content: selectedCourseTopic.contenido_curso || "",
        certificate_title: prev.certificate_title || selectedCourseTopic.nombre,
        certificate_subtitle: selectedCourseTopic.subtitulo || prev.certificate_subtitle || "",
        carnet_title: prev.carnet_title || selectedCourseTopic.nombre,
      }));
    }
  }, [selectedCourseTopic?.id, selectedCourseTopic?.contenido_curso, editData]);

/**
 * Helper to match an OSI with its course topic using multi-stage matching:
 * 1. Direct ID match (id_curso)
 * 2. Exact normalized match (strip accents, punctuation, lowercase)
 * 3. Substring inclusion
 * 4. Multi-word token overlap
 */
function findBestCourseMatch(osi: CertificateOSI, allCourses: CourseTopic[]): CourseTopic | null {
  if (!allCourses || allCourses.length === 0) return null;

  // 1. Direct ID match
  if (osi.id_curso) {
    const idStr = osi.id_curso.toString();
    const matched = allCourses.find((c) => c.id === idStr);
    if (matched) return matched;
  }

  // Normalization helper
  const normalize = (str?: string | null): string => {
    if (!str) return "";
    return str
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  };

  const rawTargets = [osi.curso_nombre, osi.detalle_capacitacion].filter(Boolean) as string[];
  const targets = rawTargets.map(normalize).filter(Boolean);
  if (targets.length === 0) return null;

  // 2. Exact normalized match
  for (const target of targets) {
    const matched = allCourses.find((c) => {
      const cNorm = normalize(c.nombre || c.name);
      return cNorm === target;
    });
    if (matched) return matched;
  }

  // 3. Substring inclusion match (e.g. "trabajo en alturas" vs "trabajo seguro en alturas")
  for (const target of targets) {
    if (target.length < 4) continue;
    const matched = allCourses.find((c) => {
      const cNorm = normalize(c.nombre || c.name);
      if (!cNorm) return false;
      return cNorm.includes(target) || target.includes(cNorm);
    });
    if (matched) return matched;
  }

  // 4. Multi-word token overlap
  for (const target of targets) {
    const targetWords = target.split(" ").filter((w) => w.length > 3);
    if (targetWords.length === 0) continue;
    let bestCourse: CourseTopic | null = null;
    let maxOverlap = 0;
    for (const c of allCourses) {
      const cNorm = normalize(c.nombre || c.name);
      const cWords = new Set(cNorm.split(" ").filter((w) => w.length > 3));
      const overlap = targetWords.filter((w) => cWords.has(w)).length;
      if (overlap > maxOverlap && overlap >= Math.min(2, targetWords.length)) {
        maxOverlap = overlap;
        bestCourse = c;
      }
    }
    if (bestCourse) return bestCourse;
  }

  return null;
}

  const handleOSISelect = async (osi: CertificateOSI | null) => {
    if (osi && osi.has_certificates && !editData) {
      const confirmMsg = `La OSI ${osi.nro_osi} ya tiene certificados generados. ¿Estás seguro de que deseas generar otro lote de certificados para esta misma OSI?`;
      if (!confirm(confirmMsg)) {
        return;
      }
    }

    const osiWithOriginals: CertificateOSI | undefined = osi
      ? {
          ...osi,
          original_empresa_id: osi.original_empresa_id ?? osi.empresa_id,
          original_cliente_nombre_empresa:
            osi.original_cliente_nombre_empresa ?? osi.cliente_nombre_empresa,
          is_company_override: false,
        }
      : undefined;

    setSelectedOSI(osiWithOriginals || null);

    if (osi) {
      setIsOSILoading(true);
      try {
      // 1. Determine default date from OSI
      const osiDate =
        osi.fecha_servicio ||
        new Date().toISOString().split("T")[0];
      const formattedDate =
        typeof osiDate === "string"
          ? osiDate.split("T")[0]
          : new Date(osiDate).toISOString().split("T")[0];

      // 2. Fetch the assigned facilitator for this OSI
      const facilitatorResult = await getFacilitatorByOSI(parseInt(osi.id));
      console.log(`[GeneracionCertificado] Facilitator search result for OSI ${osi.id}:`, facilitatorResult);

      // 3. Find matching course with smart multi-stage matching
      const selectedCourse = findBestCourseMatch(osi, courses);

      // 4. Determine pre-population data with fallbacks
      const title = selectedCourse?.nombre || selectedCourse?.name || osi.curso_nombre || osi.detalle_capacitacion || "";
      const hours = selectedCourse?.horas_estimadas || osi.nro_horas || undefined;
      const courseTemplateId = selectedCourse ? "original-course" : "";
      const location = (() => {
        if (osi.id_ciudad) {
          const city = cities.find((c) => c.id === osi.id_ciudad);
          if (city) return city.nombre_ciudad;
        }
        return "";
      })();

      // 5. Perform SINGLE state update to avoid race conditions
      setCertificateData((prev) => ({
        ...prev,
        osi_id: osi.id,
        osi_data: osiWithOriginals,
        course_topic_id: selectedCourse?.id || "",
        course_topic_data: selectedCourse || undefined,
        course_content: selectedCourse?.contenido_curso || "",
        course_template_id: courseTemplateId,
        date: formattedDate,
        location: location,
        passing_grade: selectedCourse?.nota_aprobatoria ?? 14,
        horas_estimadas: hours,
        certificate_title: title,
        certificate_subtitle: selectedCourse?.subtitulo || prev.certificate_subtitle || "",
        carnet_title: prev.carnet_title || title,
        // Pre-populate facilitator if found in database
        facilitator_id: facilitatorResult?.data?.id?.toString() || prev.facilitator_id,
        facilitator_data: facilitatorResult?.data
          ? (normalizeFacilitatorData(facilitatorResult.data) as any)
          : prev.facilitator_data,
        id_plantilla_certificado:
          selectedCourse?.id_plantilla_certificado ||
          prev.id_plantilla_certificado,
      }));

      setSelectedCourseTopic(selectedCourse);
      } finally {
        setIsOSILoading(false);
      }
    } else {
      setCertificateData((prev) => ({
        ...prev,
        osi_id: "",
        osi_data: undefined,
        course_topic_id: "",
        course_topic_data: undefined,
        course_content: "",
        passing_grade: 14,
        certificate_title: "",
        carnet_title: "",
        carnet_subtitle: "",
        location: "",
        horas_estimadas: undefined,
        facilitator_id: undefined,
        facilitator_data: undefined,
      }));
      setSelectedCourseTopic(null);
    }
  };

  // Auto-select OSI if passed via initialOsiParam (e.g. from alerts radar)
  const hasAutoSelectedRef = useRef(false);
  useEffect(() => {
    if (!initialOsiParam || editData || hasAutoSelectedRef.current) return;
    if (!osis || osis.length === 0 || !courses || courses.length === 0) return;

    const cleanParam = initialOsiParam.replace(/[^\d]/g, "");
    const target = osis.find(
      (o: CertificateOSI) =>
        o.nro_osi?.toString() === initialOsiParam ||
        o.id?.toString() === initialOsiParam ||
        (cleanParam && o.nro_osi && o.nro_osi.toString().replace(/[^\d]/g, "") === cleanParam),
    );
    if (target) {
      hasAutoSelectedRef.current = true;
      handleOSISelect(target);
    }
  }, [initialOsiParam, osis, courses, editData]);

  const handleCompanyChange = (
    companyId: number | null,
    companyName: string,
  ) => {
    if (!selectedOSI) return;

    const origId = selectedOSI.original_empresa_id ?? selectedOSI.empresa_id;
    const origName =
      selectedOSI.original_cliente_nombre_empresa ??
      selectedOSI.cliente_nombre_empresa;
    const isOverride =
      (companyId !== null && companyId !== origId) ||
      companyName.trim().toLowerCase() !== origName.trim().toLowerCase();

    // If companyId is not provided (e.g. manual input), check if name matches an existing company in catalog
    let resolvedCompanyId = companyId;
    if (!resolvedCompanyId && companies && companies.length > 0) {
      const match = companies.find(
        (c) =>
          c.razon_social &&
          c.razon_social.trim().toLowerCase() === companyName.trim().toLowerCase(),
      );
      if (match?.id) {
        resolvedCompanyId = typeof match.id === "string" ? parseInt(match.id, 10) : match.id;
      }
    }

    const updatedOSI: CertificateOSI = {
      ...selectedOSI,
      original_empresa_id: origId,
      original_cliente_nombre_empresa: origName,
      empresa_id: resolvedCompanyId ?? 0,
      cliente_nombre_empresa: companyName,
      is_company_override: isOverride,
    };

    setSelectedOSI(updatedOSI);
    setCertificateData((prev) => ({
      ...prev,
      osi_data: updatedOSI,
    }));
  };

  const handleCertificateDataChange = (
    field: keyof CertificateGeneration,
    value: any,
  ) => {
    if (field === "course_topic_id") {
      const selectedTopic = courses.find(
        (topic: CourseTopic) => topic.id === value,
      );

      if (selectedTopic) {
        const passingGrade = selectedTopic.nota_aprobatoria ?? 14;

        setCertificateData((prev) => ({
          ...prev,
          [field]: value,
          course_topic_data: selectedTopic,
          course_content: selectedTopic.contenido_curso || "",
          course_template_id: "original-course",
          passing_grade: passingGrade,
          horas_estimadas: selectedTopic.horas_estimadas,
          certificate_title: prev.certificate_title || selectedTopic.name,
          certificate_subtitle: selectedTopic.subtitulo || prev.certificate_subtitle || "",
          id_plantilla_certificado:
            selectedTopic.id_plantilla_certificado ||
            prev.id_plantilla_certificado,
          fecha_vencimiento: selectedTopic.emite_carnet
            ? prev.fecha_vencimiento
            : undefined,
        }));
        setSelectedCourseTopic(selectedTopic);
      } else {
        setCertificateData((prev) => ({
          ...prev,
          [field]: value,
          course_content: "",
          passing_grade: 14,
          fecha_vencimiento: undefined,
        }));
        setSelectedCourseTopic(null);
      }
    } else {
      setCertificateData((prev) => ({
        ...prev,
        [field]: value,
      }));
    }
  };

  const handleParticipantsChange = (participants: CertificateParticipant[]) => {
    setCertificateData((prev) => ({
      ...prev,
      participants,
    }));
  };

  // Draft restore handler — overlays the draft's certificateData onto the form
  // while keeping the live OSI object and clearing sha_signature_data so the
  // existing effect in use-certificate-form.ts re-resolves it from the ID.
  const handleRestoreDraft = (d: CertificateDraft) => {
    if (isOSILoading) return; // Safeguard: don't restore during OSI load
    isRestoringDraftRef.current = true; // Safeguard: prevent effect clobbering
    const data = d.certificateData;
    const restoredOsiData = data.osi_data || certificateData.osi_data;
    setCertificateData({
      ...data,
      osi_id: certificateData.osi_id, // keep live OSI ref
      osi_data: restoredOsiData, // keep live OSI object
      sha_signature_data: undefined, // re-resolved by effect in use-certificate-form.ts
    });
    if (restoredOsiData) {
      setSelectedOSI(restoredOsiData);
    }
    if (data.course_topic_id) {
      const course = courses.find((c: CourseTopic) => c.id === data.course_topic_id);
      if (course) setSelectedCourseTopic(course);
    }
    if (d.osiInputMode === "manual" && d.manualOSIData) {
      setManualOSIData(d.manualOSIData);
    }
  };

  // Draft save/restore hook — per-OSI localStorage drafts
  const osiNumber = selectedOSI?.nro_osi || manualOSIData?.osi_number || null;
  const {
    draft,
    saveDraft,
    restoreDraft,
    dismissDraft,
    clearDraft,
    justSaved,
  } = useCertificateDraft({
    userId: user?.sub || user?.id || "anonymous",
    osiNumber,
    enabled: !editData,
    certificateData,
    manualOSIData,
    osiInputMode,
    onRestore: handleRestoreDraft,
  });

  // Helper function to build mock OSI object from manual inputs
  const buildMockOSI = (manualData: ManualOSIInput): CertificateOSI => {
    // If company_id is set but company_name is not, look up the company name from the companies array
    let companyName = manualData.company_name || "";
    if (!companyName && manualData.company_id) {
      // Handle both string and numeric IDs for comparison
      const company = companies.find(
        (c) => c.id.toString() === (manualData.company_id?.toString() || ""),
      );
      if (company) {
        companyName = company.razon_social || "";
        console.log(
          "Looking up company name from company_id:",
          manualData.company_id,
          "found:",
          companyName,
        );
      }
    }
    console.log(
      "buildMockOSI - company_id:",
      manualData.company_id,
      "company_name:",
      manualData.company_name,
      "final companyName:",
      companyName,
    );

    return {
      id: "manual",
      nro_osi: manualData.osi_number || "MANUAL",
      tipo_servicio: "Manual",
      cliente_nombre_empresa: companyName,
      id_curso: null,
      empresa_id: manualData.company_id ? parseInt(manualData.company_id) : 0,
      direccion_ejecucion: "",
      fecha_servicio: undefined,
      fecha_emision: undefined,
      id_ciudad: manualData.city_id,
      id_sede: manualData.sede_id || null,
      sede: manualData.sede_nombre || null,
      is_active: true,
      has_certificates:
        manualOSIHasCourseCertificates || manualOSIHasAnyCertificates,
      // Add other required fields with sensible defaults
    };
  };

  // Handler for manual OSI data changes
  const handleManualOSIDataChange = (
    field: keyof ManualOSIInput,
    value: any,
  ) => {
    setManualOSIData((prev) => {
      const newData = {
        ...prev,
        [field]: value,
      };

      // If city_id changed, also update certificateData.location
      if (field === "city_id") {
        const city = cities.find((c) => c.id === value);
        if (city) {
          setCertificateData((cPrev) => ({
            ...cPrev,
            location: city.nombre_ciudad,
          }));
        }
      }

      return newData;
    });
  };

  // Synchronize manualOSIData with selectedOSI in manual mode reactively
  // This allows the CourseTemplate hook in CertificateForm to detect company/course changes
  useEffect(() => {
    if (
      osiInputMode === "manual" &&
      (manualOSIData.company_id || manualOSIData.osi_number || manualOSIData.city_id)
    ) {
      const mockOSI = buildMockOSI(manualOSIData);

      // Update selectedOSI for the hook in CertificateForm
      setSelectedOSI((prev) => {
        // Only update if actually different to prevent unnecessary re-renders
        if (
          prev &&
          prev.id === mockOSI.id &&
          prev.empresa_id === mockOSI.empresa_id &&
          prev.nro_osi === mockOSI.nro_osi &&
          prev.id_ciudad === mockOSI.id_ciudad &&
          prev.has_certificates === mockOSI.has_certificates
        ) {
          return prev;
        }
        return mockOSI;
      });

      // Update certificateData to ensure it has the latest OSI data
      setCertificateData((prev) => {
        if (
          prev.osi_id === mockOSI.id &&
          prev.osi_data?.empresa_id === mockOSI.empresa_id &&
          prev.osi_data?.nro_osi === mockOSI.nro_osi
        ) {
          return prev;
        }
        return {
          ...prev,
          osi_id: mockOSI.id,
          osi_data: mockOSI,
          manual_mode: true,
          manual_osi_data: manualOSIData,
        };
      });
    }
  }, [
    osiInputMode,
    manualOSIData,
    manualOSIHasAnyCertificates,
    manualOSIHasCourseCertificates,
  ]);

  // Handler for preview - build mock OSI if in manual mode
  const handlePreview = async () => {
    if (osiInputMode === "manual") {
      // Always validate manual data in manual mode
      // Check for truthy values (not just non-null/undefined)
      const missingFields = [];
      if (!manualOSIData.osi_number?.trim()) {
        missingFields.push("Número OSI");
      }
      // Check for either company_id (from dropdown) or company_name (manual input)
      if (!manualOSIData.company_id && !manualOSIData.company_name?.trim()) {
        missingFields.push("Empresa");
      }
      if (!manualOSIData.city_id) {
        missingFields.push("Ciudad");
      }

      if (missingFields.length > 0) {
        alert(
          `Por favor completa los siguientes campos del modo manual: ${missingFields.join(", ")}`,
        );
        return false;
      }

      // Build mock OSI for preview in manual mode
      const mockOSI = buildMockOSI(manualOSIData);
      setSelectedOSI(mockOSI);
      setCertificateData((prev) => ({
        ...prev,
        osi_id: mockOSI.id,
        osi_data: mockOSI,
        manual_mode: true,
        manual_osi_data: manualOSIData,
      }));
      // Wait a tick for state to update
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return true;
  };

  const handleModeSwitch = (mode: "automatic" | "manual") => {
    // Warn if data has been entered
    if (osiInputMode === "automatic" && selectedOSI) {
      if (
        !confirm("Cambiar de modo borrará la OSI seleccionada. ¿Continuar?")
      ) {
        return;
      }
    }
    if (
      osiInputMode === "manual" &&
      (manualOSIData.osi_number || manualOSIData.company_name)
    ) {
      if (
        !confirm(
          "Cambiar de modo borrará los datos ingresados manualmente. ¿Continuar?",
        )
      ) {
        return;
      }
    }

    setOsiInputMode(mode);
    setSelectedOSI(null);
    setManualOSIData({});
    setSelectedCourseTopic(null);
    setCertificateData((prev) => ({
      ...prev,
      osi_id: "",
      osi_data: undefined,
      course_topic_id: "",
      course_topic_data: undefined,
      course_content: "",
      location: "",
      manual_mode: mode === "manual",
      manual_osi_data: mode === "manual" ? {} : undefined,
      date: new Date().toISOString().split("T")[0],
    }));
  };

  const handleGenerateCertificate = async () => {
    // Manual mode validation
    if (osiInputMode === "manual") {
      setHasAttemptedManualSubmission(true);
      // Check for either company_id (from dropdown) or company_name (manual input)
      if (
        !manualOSIData.osi_number ||
        (!manualOSIData.company_id && !manualOSIData.company_name) ||
        !manualOSIData.city_id
      ) {
        alert(
          "Por favor completa todos los campos obligatorios del modo manual",
        );
        return;
      }

      // Warning for existing certificates in manual mode
      const hasCerts =
        manualOSIHasCourseCertificates || manualOSIHasAnyCertificates;
      if (hasCerts && !editData) {
        const confirmMsg = `La OSI ${manualOSIData.osi_number} ya tiene certificados generados. ¿Estás seguro de que deseas generar otro lote de certificados para esta misma OSI?`;
        if (!confirm(confirmMsg)) {
          return;
        }
      }

      // Build mock OSI and set it
      const mockOSI = buildMockOSI(manualOSIData);
      setSelectedOSI(mockOSI);
      setCertificateData((prev) => ({
        ...prev,
        osi_id: mockOSI.id,
        osi_data: mockOSI,
        manual_mode: true,
        manual_osi_data: manualOSIData,
      }));
    }

    if (
      (!certificateData.manual_mode && !certificateData.osi_id) ||
      !certificateData.certificate_title ||
      !certificateData.course_topic_id ||
      certificateData.participants.length === 0
    ) {
      alert("Por favor completa todos los campos obligatorios");
      return;
    }

    if (
      selectedCourseTopic?.emite_carnet &&
      !certificateData.skip_carnets &&
      !certificateData.fecha_vencimiento
    ) {
      alert(
        "Este curso emite carnet, por lo que la fecha de vencimiento es requerida",
      );
      return;
    }

    try {
      setIsGenerating(true);
      setGenerationProgress({
        currentPhase: editData
          ? "Actualizando certificado..."
          : "Guardando certificados en base de datos...",
        percentage: 5,
        currentCertificate: 0,
        totalCertificates: certificateData.participants.length,
      });

      let dbResult;
      if (editData && editData.certificate) {
        // Update single certificate
        const updateResult = await updateCertificateAction(
          editData.certificate.id,
          certificateData,
          certificateData.participants[0],
        );

        if (!updateResult.success) {
          alert(`Error actualizando certificado: ${updateResult.message}`);
          return;
        }

        alert("¡Certificado actualizado exitosamente!");
        clearDraft();
        clearSwrModuleCache();
        await clearCachedPortalDataByType("dash_certs").catch(() => {});
        router.push("/dashboard/capacitacion/gestion-certificados");
        return;
      } else {
        // Sync any DB-sourced participants whose name or ID was modified
        for (const participant of certificateData.participants) {
          if (
            participant.dbId &&
            (participant.name !== participant.dbOriginalName ||
              participant.idNumber !== participant.dbOriginalIdNumber)
          ) {
            try {
              await updateParticipant(participant.dbId, {
                nombre: participant.name,
                cedula: participant.idNumber,
                nacionalidad: participant.nationality || "venezolano",
              });
            } catch (e) {
              console.error(
                `[Participant Sync] Failed to update participant ${participant.dbId}:`,
                e,
              );
            }
          }
        }

        // Create new certificates
        dbResult = await saveCertificatesToDatabase(
          certificateData,
          certificateData.participants,
        );
      }

      if (!dbResult.success) {
        alert(
          `Error guardando certificados en base de datos: ${dbResult.message}`,
        );
        return;
      }

      if (
        !dbResult.certificateNumbers ||
        dbResult.certificateNumbers.length === 0
      ) {
        alert(
          "Error: No se pudieron obtener los números de control de la base de datos",
        );
        return;
      }

      if (dbResult.failedParticipants && dbResult.failedParticipants.length > 0) {
        const failedSummary = dbResult.failedParticipants
          .map((f) => `${f.name}${f.cedula ? ` (${f.cedula})` : ""}: ${f.reason}`)
          .join("\n");
        alert(
          `Advertencia: ${dbResult.failedParticipants.length} participante(s) no se pudieron guardar en la base de datos y serán omitidos de los PDFs:\n${failedSummary}`,
        );
      }

      // Align saved entries strictly with what the DB actually inserted (never index raw participants[])
      const savedEntries = (dbResult.certificateIds || []).map((certId, savedIdx) => {
        const origIdx = dbResult.savedParticipantIndices?.[savedIdx] ?? savedIdx;
        return {
          certificateId: certId,
          participantId: dbResult.participantIds?.[savedIdx] || 0,
          controlNumbers: dbResult.certificateNumbers![savedIdx],
          participant: certificateData.participants[origIdx],
        };
      }).filter((e) => Boolean(e.participant && e.controlNumbers));

      // Prepare data for additional documents with control numbers
      const certificateRecords = savedEntries.map(({ participant, controlNumbers }) => ({
        participant_name: participant.name,
        participant_id_number: participant.idNumber,
        participant_id_type: participant.idType,
        participant_nationality: participant.nationality,
        course_title: certificateData.certificate_title,
        course_subtitle: certificateData.certificate_subtitle,
        company_name: selectedOSI?.cliente_nombre_empresa || "",
        osi_number: selectedOSI?.nro_osi || "",
        city: certificateData.location || "",
        location: certificateData.location || "",
        execution_address: selectedOSI?.direccion_ejecucion || "",
        execution_date: certificateData.date,
        control_number: controlNumbers.nro_control,
        score: participant.score,
      }));

      // Use existing certificate generation
      const { CertificateGenerator } =
        await import("@/lib/certificate-generator");
      const certificateGenerator = new CertificateGenerator();

      setGenerationProgress({
        currentPhase: "Cargando assets...",
        percentage: 10,
        currentCertificate: 0,
        totalCertificates: certificateData.participants.length,
      });

      // Determine certificate template image URL from active template
      // Priority: initialData.activeCertificateTemplate (from server) > certificateData.id_plantilla_certificado > default
      let templateImageUrl = "/templates/certificado.png"; // fallback

      if (initialData.activeCertificateTemplate?.archivo) {
        templateImageUrl = `/templates/${initialData.activeCertificateTemplate.archivo.toLowerCase()}`;
      } else if (
        certificateData.id_plantilla_certificado &&
        certificateTemplates.length > 0
      ) {
        const selectedCertTemplate = certificateTemplates.find(
          (t: any) => t.id === certificateData.id_plantilla_certificado,
        );
        if (selectedCertTemplate?.archivo) {
          templateImageUrl = `/templates/${selectedCertTemplate.archivo.toLowerCase()}`;
        }
      } else if (certificateData.plantilla_certificado_archivo) {
        templateImageUrl = `/templates/${certificateData.plantilla_certificado_archivo.toLowerCase()}`;
      }

      const sealImageUrl = "/templates/sello.png";

      // Helper function to preload images as base64 standard PNG.
      // Uses canvas conversion to normalise palette/indexed PNGs (colour type 3)
      // that jsPDF cannot render, without any CORS risk (data: URL never taints canvas).
      async function preloadImage(url: string): Promise<string> {
        // Convert relative URLs to absolute URLs for production compatibility
        const absoluteUrl = url.startsWith("http")
          ? url
          : `${window.location.origin}${url}`;
        const response = await fetch(absoluteUrl);
        if (!response.ok) {
          throw new Error(
            `Failed to load image: ${absoluteUrl} (${response.status})`,
          );
        }
        const blob = await response.blob();
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const originalDataUrl = reader.result as string;
            const img = new Image();
            img.onload = () => {
              try {
                const canvas = document.createElement("canvas");
                canvas.width = img.naturalWidth || 1;
                canvas.height = img.naturalHeight || 1;
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                  resolve(originalDataUrl);
                  return;
                }
                ctx.drawImage(img, 0, 0);
                resolve(canvas.toDataURL("image/png"));
              } catch {
                resolve(originalDataUrl);
              }
            };
            img.onerror = () => resolve(originalDataUrl);
            img.src = originalDataUrl;
          };
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      }

      // Pre-fetch shared assets in parallel before generation loop
      let facilitatorData: any = null;
      let facilitatorSignatureBase64 = "";
      let selloBase64 = "";
      let templateBase64 = "";
      let shaSignatureBase64 = "";
      let shaSignatureDataToUse = certificateData.sha_signature_data;

      setGenerationProgress({
        currentPhase: "Cargando recursos...",
        percentage: 10,
        currentCertificate: 0,
        totalCertificates: certificateData.participants.length,
      });

      const assetPromises = [];

      // 1. Facilitator data and signature
      if (certificateData.facilitator_id) {
        assetPromises.push(
          (async () => {
            try {
              const facilitatorResponse = await fetch(
                `/api/facilitators/${certificateData.facilitator_id}`,
              );
              facilitatorData = await facilitatorResponse.json();

              // Check for base64 image first (new column - no preloading needed)
              if (facilitatorData?.signature_data?.imagen_base64) {
                facilitatorSignatureBase64 = `data:image/png;base64,${facilitatorData.signature_data.imagen_base64}`;
              }
              // Fall back to URL fields if base64 not available
              else if (
                facilitatorData?.signature_data?.url_imagen ||
                facilitatorData?.signature_data?.firma
              ) {
                const signatureUrl =
                  facilitatorData.signature_data.url_imagen ||
                  facilitatorData.signature_data.firma;
                facilitatorSignatureBase64 = await preloadImage(signatureUrl);
              }
              // Legacy fallback
              else if (facilitatorData?.firma) {
                facilitatorSignatureBase64 = await preloadImage(
                  facilitatorData.firma,
                );
              }
            } catch (error) {
              console.error("Failed to preload facilitator assets:", error);
            }
          })(),
        );
      }

      // 2. Seal image
      assetPromises.push(
        (async () => {
          try {
            selloBase64 = await preloadImage(sealImageUrl);
          } catch (error) {
            console.error("Failed to preload seal image:", error);
          }
        })(),
      );

      // 3. Template image
      assetPromises.push(
        (async () => {
          try {
            try {
              templateBase64 = await preloadImage(templateImageUrl);
            } catch (preloadError) {
              console.warn(
                `Failed to preload custom certificate template ${templateImageUrl}, falling back to default`,
                preloadError,
              );
              if (templateImageUrl !== "/templates/certificado.png") {
                templateImageUrl = "/templates/certificado.png";
                templateBase64 = await preloadImage(templateImageUrl);
              } else {
                throw preloadError;
              }
            }
          } catch (error) {
            console.error("Failed to preload template image:", error);
          }
        })(),
      );

      // 4. SHA Signature
      assetPromises.push(
        (async () => {
          try {
            // Priority: certificateData.sha_signature_data > certificateData.sha_signature_id > active from server
            if (certificateData.sha_signature_data) {
              shaSignatureDataToUse = certificateData.sha_signature_data;
            }

            // If still no data, try the ID from certificateData
            if (!shaSignatureDataToUse && certificateData.sha_signature_id) {
              const response = await fetch(
                `/api/signatures/${certificateData.sha_signature_id}`,
              );
              if (response.ok) {
                shaSignatureDataToUse = await response.json();
              }
            }

            // If still no data, use the active SHA signature from server
            if (!shaSignatureDataToUse && initialData.signatures) {
              const activeShaFromServer = pickDefaultShaSignature(initialData.signatures);
              if (activeShaFromServer) {
                shaSignatureDataToUse = activeShaFromServer;
              }
            }

            // Resolve the image (base64 > URL > full row by id)
            if (shaSignatureDataToUse) {
              try {
                const resolved = await resolveShaSignatureImage(
                  shaSignatureDataToUse,
                  preloadImage,
                );
                shaSignatureBase64 = resolved.image;
                shaSignatureDataToUse = resolved.data;
              } catch (preloadError) {
                console.warn(
                  "Failed to preload primary SHA signature. Attempting to find a fallback.",
                  preloadError,
                );
              }

              // Fallback: Fetch all signatures and try to find another active representante_sha
              if (!shaSignatureBase64) {
                try {
                  const allSigsResponse = await fetch("/api/signatures");
                  if (allSigsResponse.ok) {
                    const allSigs = await allSigsResponse.json();
                    const preferred = pickDefaultShaSignature(allSigs);
                    const otherSigs = [
                      ...(preferred ? [preferred] : []),
                      ...allSigs.filter(
                        (sig: any) =>
                          sig.tipo === "representante_sha" &&
                          sig.is_active &&
                          sig.id !== preferred?.id &&
                          sig.id !== shaSignatureDataToUse?.id,
                      ),
                    ];

                    for (const sig of otherSigs) {
                      try {
                        const resolved = await resolveShaSignatureImage(
                          sig,
                          preloadImage,
                        );
                        if (resolved.image) {
                          shaSignatureBase64 = resolved.image;
                          shaSignatureDataToUse = resolved.data; // Update the data to use as well
                          break;
                        }
                      } catch (e) {
                        // Try next one
                      }
                    }
                  }
                } catch (fallbackError) {
                  console.error(
                    "Failed to fetch fallback signatures",
                    fallbackError,
                  );
                }
              }
            }
          } catch (error) {
            console.error("Failed to preload SHA signature:", error);
          }
        })(),
      );

      await Promise.all(assetPromises);

      console.log("Assets loaded. Starting batch generation...");

      setGenerationProgress({
        currentPhase: "Generando certificados...",
        percentage: 15,
        currentCertificate: 0,
        totalCertificates: certificateData.participants.length,
      });

      // Start additional document generation in parallel
      const additionalDocsPromise = certificateData.generate_documents
        ? (async () => {
            try {
              // 🔍 FETCH PREVIOUS PARTICIPANTS FOR THIS OSI AND COURSE IF ENABLED
              let allParticipants = [...certificateRecords];

              if (
                certificateData.include_previous_participants === true &&
                selectedOSI?.nro_osi &&
                selectedCourseTopic?.id
              ) {
                const nroOsiNum = parseInt(
                  selectedOSI.nro_osi.replace(/[^\d]/g, ""),
                );
                const courseIdNum = parseInt(selectedCourseTopic.id);

                if (!isNaN(nroOsiNum) && !isNaN(courseIdNum)) {
                  const previousResult =
                    await getPreviousParticipantsByOSIAction(
                      nroOsiNum,
                      courseIdNum,
                    );

                  if (
                    previousResult.success &&
                    previousResult.data &&
                    previousResult.data.length > 0
                  ) {
                    console.log(
                      `Merging ${previousResult.data.length} previous participants into additional documents`,
                    );

                    // Filter out any duplicates if the user is regenerating someone in the current batch
                    const existingCidNumbers = new Set(
                      certificateRecords.map((r) => r.participant_id_number),
                    );

                    // Enrich previous participants with common data needed for documents
                    const enrichedPrevious = previousResult.data
                      .filter(
                        (p: any) =>
                          !existingCidNumbers.has(p.participant_id_number),
                      )
                      .map((p: any) => ({
                        ...p,
                        course_title: certificateData.certificate_title,
                        company_name: selectedOSI?.cliente_nombre_empresa || "",
                        osi_number: selectedOSI?.nro_osi || "",
                        city: certificateData.location || "",
                        location: certificateData.location || "",
                        execution_address:
                          selectedOSI?.direccion_ejecucion || "",
                        execution_date: certificateData.date,
                      }));

                    // Combine lists
                    allParticipants = [
                      ...enrichedPrevious,
                      ...certificateRecords,
                    ];
                  }
                }
              }

              const result = await generateDocumentsServer({
                certificates: allParticipants,
                osiData: {
                  ...(selectedOSI || {}),
                  ciudad: certificateData.location,
                },
                firmanteData: {
                  nombre: "DPTO. CAPACITACIÓN / SHA DE VENEZUELA, C.A.",
                  cargo: "Jefe de Capacitación",
                },
                options: {
                  includeCertificacionCompetencias: true,
                  includeNotaEntrega: true,
                  includeValidacionDatos: true,
                },
              });
              return result;
            } catch (error) {
              return {
                success: false,
                message:
                  error instanceof Error ? error.message : "Unknown error",
              };
            }
          })()
        : Promise.resolve(null);

      // Generate certificates concurrently in batches
      const certificates: { participant: any; blob: Blob }[] = [];
      const failedCertificates: { participant: any; error: any }[] = [];
      const BATCH_SIZE = 15;

      for (
        let i = 0;
        i < savedEntries.length;
        i += BATCH_SIZE
      ) {
        const batch = savedEntries.slice(i, i + BATCH_SIZE);

        const batchPromises = batch.map(async (entry) => {
          const { participant, controlNumbers, certificateId } = entry;

          try {
            const blob = await certificateGenerator.generateCertificate({
              participant,
              certificateData,
              templateImage: templateBase64 || templateImageUrl,
              sealImage: selloBase64 || sealImageUrl,
              controlNumbers,
              isPreview: false,
              certificateId,
              paperSize: certificateData.paperSize,
              preloadedAssets: {
                facilitator: facilitatorData,
                facilitatorSignature: facilitatorSignatureBase64,
                shaSignature: shaSignatureBase64,
              },
            });
            return { success: true, participant, blob };
          } catch (error) {
            console.error(
              `Failed to generate certificate for participant ${participant.name}:`,
              error,
            );
            return { success: false, participant, error };
          }
        });

        const results = await Promise.all(batchPromises);

        results.forEach((result) => {
          if (result.success) {
            certificates.push({
              participant: result.participant,
              blob: result.blob!,
            });
          } else {
            failedCertificates.push({
              participant: result.participant,
              error: result.error,
            });
          }
        });

        // Update progress after each batch
        const completedCount = Math.min(
          i + BATCH_SIZE,
          certificateData.participants.length,
        );
        const progressPercentage =
          15 + (completedCount / certificateData.participants.length) * 50;
        setGenerationProgress({
          currentPhase: `Generando certificados... (${completedCount}/${certificateData.participants.length})`,
          percentage: progressPercentage,
          currentCertificate: completedCount,
          totalCertificates: certificateData.participants.length,
        });
      }

      // Notify user about failed certificates
      if (failedCertificates.length > 0) {
        const failedNames = failedCertificates
          .map((f) => f.participant.name)
          .join(", ");
        alert(
          `Error: ${failedCertificates.length} certificate(s) failed to generate: ${failedNames}. Please check the console for details.`,
        );
      }

      // Carnets are now created automatically by saveCertificatesToDatabase if emite_carnet is true
      let carnetsGenerated = 0;
      const carnetBlobs: { participant: any; blob: Blob }[] = [];
      if (selectedCourseTopic?.emite_carnet && !certificateData.skip_carnets) {
        setGenerationProgress({
          currentPhase: "Generando carnets...",
          percentage: 65,
          currentCertificate: certificateData.participants.length,
          totalCertificates: certificateData.participants.length,
        });

        try {
          const { CarnetGenerator } = await import("@/lib/carnet-generator");
          const carnetGenerator = new CarnetGenerator();

          // Carnets were already created server-side, now generate PDFs for download
          if (dbResult.certificateIds && dbResult.certificateIds.length > 0) {
            // Preload carnet template image as base64
            let carnetTemplateBase64 = "";
            let finalCarnetTemplateUrl = "/templates/carnet.png"; // Default fallback

            try {
              // Priority: initialData.activeCarnetTemplate (from server) > certificateData.id_plantilla_carnet > default
              if (initialData.activeCarnetTemplate?.archivo) {
                finalCarnetTemplateUrl = `/templates/${initialData.activeCarnetTemplate.archivo}`;
              } else if (certificateData.id_plantilla_carnet) {
                const selectedTemplate = carnetTemplates.find(
                  (template: any) =>
                    template.id === certificateData.id_plantilla_carnet,
                );
                if (
                  selectedTemplate?.archivo &&
                  selectedTemplate.archivo !== "carnet.png"
                ) {
                  finalCarnetTemplateUrl = `/templates/${selectedTemplate.archivo}`;
                }
              }

              // Try to preload the determined URL
              try {
                carnetTemplateBase64 = await preloadImage(
                  finalCarnetTemplateUrl,
                );
              } catch (preloadError) {
                console.warn(
                  `Failed to preload carnet template ${finalCarnetTemplateUrl}, falling back to default carnet.png`,
                  preloadError,
                );
                // If it wasn't already the default, try the default
                if (finalCarnetTemplateUrl !== "/templates/carnet.png") {
                  finalCarnetTemplateUrl = "/templates/carnet.png";
                  carnetTemplateBase64 = await preloadImage(
                    finalCarnetTemplateUrl,
                  );
                } else {
                  throw preloadError; // Already failed on default
                }
              }
            } catch (error) {
              console.error("Failed to load any carnet template:", error);
            }

            // Generate carnet PDFs concurrently in batches
            // Only for saved participants who approved (score >= passing_grade)
            const carnetPassingGrade = certificateData.passing_grade || 14;
            const isTeoriaPractica = Boolean(
              selectedCourseTopic?.evaluacion_teorica_practica ||
                savedEntries.some(
                  ({ participant }) =>
                    participant.tipo_evaluacion === "teoria_practica" ||
                    (participant.score_teorica != null &&
                      participant.score_practica != null),
                ),
            );
            const carnetEligibleEntries = savedEntries.filter(
              ({ participant }) => {
                const scoreToCheck =
                  isTeoriaPractica && participant.score_promedio != null
                    ? Number(participant.score_promedio)
                    : Number(participant.score);
                return (
                  scoreToCheck !== null &&
                  scoreToCheck !== undefined &&
                  !isNaN(scoreToCheck) &&
                  scoreToCheck >= carnetPassingGrade
                );
              },
            );

            const carnetRequests = carnetEligibleEntries.map(
              ({ participant, certificateId, participantId, controlNumbers }) => {
                // Use preloaded base64 if available, otherwise use final URL
                const templateImage =
                  carnetTemplateBase64 || finalCarnetTemplateUrl;

                return {
                  participant,
                  carnetData: {
                    id_certificado: certificateId,
                    id_participante: participantId,
                    id_empresa: selectedOSI?.empresa_id || null,
                    id_curso: certificateData.course_topic_data?.id
                      ? parseInt(certificateData.course_topic_data.id)
                      : null,
                    id_osi: selectedOSI?.id ? (typeof selectedOSI.id === 'string' ? parseInt(selectedOSI.id) : selectedOSI.id) : null,
                    titulo_curso:
                      certificateData.carnet_title?.trim() ||
                      certificateData.certificate_title,
                    subtitulo_curso:
                      certificateData.carnet_subtitle?.trim() ||
                      certificateData.certificate_subtitle ||
                      null,
                    fecha_emision: certificateData.date,
                    fecha_vencimiento:
                      certificateData.fecha_vencimiento || null,
                    nombre_participante: participant.name,
                    cedula_participante: participant.idNumber,
                    empresa_participante: participant.company || null,
                    nro_control: controlNumbers.nro_control,
                  },
                  templateImage,
                  isPreview: false,
                };
              },
            );

            // Generate carnet PDFs in batches
            const CARNET_BATCH_SIZE = 15;
            for (let i = 0; i < carnetRequests.length; i += CARNET_BATCH_SIZE) {
              const batch = carnetRequests.slice(i, i + CARNET_BATCH_SIZE);

              const batchPromises = batch.map(async (carnetReq) => {

                // Generate QR code for carnet using the certificate ID
                let qrDataURL: string | undefined;
                try {
                  const { QRService } = await import("@/lib/qr-service");
                  const certificateId = carnetReq.carnetData.id_certificado;
                  const qrData = QRService.generateQRData(certificateId);
                  qrDataURL = await QRService.generateQRDataURL({
                    data: qrData,
                    size: 60,
                    level: "M",
                    includeMargin: true,
                  });
                } catch (qrError) {
                  // Continue without QR code - carnet generator will use placeholder
                }

                const carnetReqWithQR = {
                  ...carnetReq,
                  qrDataURL,
                };

                try {
                  const blob =
                    await carnetGenerator.generateCarnet(carnetReqWithQR);
                  return {
                    success: true,
                    participant: carnetReq.participant,
                    blob,
                  };
                } catch (error) {
                  console.error(
                    `Failed to generate carnet for participant ${carnetReq.participant.name}:`,
                    error,
                  );
                  return {
                    success: false,
                    participant: carnetReq.participant,
                    error,
                  };
                }
              });

              const results = await Promise.all(batchPromises);

              results.forEach((result) => {
                if (result.success) {
                  carnetBlobs.push({
                    participant: result.participant,
                    blob: result.blob!,
                  });
                }
              });

              // Update progress after each carnet batch
              const completedCount = Math.min(
                i + CARNET_BATCH_SIZE,
                carnetRequests.length,
              );
              const progressPercentage =
                65 + (completedCount / carnetRequests.length) * 10;
              setGenerationProgress({
                currentPhase: `Generando carnets... (${completedCount}/${carnetRequests.length})`,
                percentage: progressPercentage,
                currentCertificate: certificateData.participants.length,
                totalCertificates: certificateData.participants.length,
              });
            }

            carnetsGenerated = carnetBlobs.length;
          } else {
            alert(
              "Error: Carnets no se generaron correctamente. Por favor revise los logs del servidor.",
            );
          }
        } catch (error) {
          alert(
            "Error generando carnets. Los certificados se generaron correctamente. Error: " +
              (error instanceof Error ? error.message : "Unknown error"),
          );
        }
      }

      // Generate and download additional documents (already running in parallel)
      let documentsGenerated = 0;
      let additionalDocsData: { [key: string]: string } | null = null;

      setGenerationProgress({
        currentPhase: "Generando documentos adicionales...",
        percentage: 75,
        currentCertificate: certificateData.participants.length,
        totalCertificates: certificateData.participants.length,
      });

      try {
        const additionalDocsResult = await additionalDocsPromise;

        if (
          additionalDocsResult &&
          "success" in additionalDocsResult &&
          additionalDocsResult.success &&
          "documents" in additionalDocsResult &&
          additionalDocsResult.documents
        ) {
          additionalDocsData = additionalDocsResult.documents;
          documentsGenerated = Object.keys(
            additionalDocsResult.documents,
          ).length;
        } else if (additionalDocsResult && "error" in additionalDocsResult) {
          console.error(
            "Document generation error:",
            additionalDocsResult.error,
          );
          alert(
            `Error generando documentos adicionales: ${additionalDocsResult.error}`,
          );
        }
      } catch (error) {
        console.error("Document generation exception:", error);
        alert(
          `Error generando documentos adicionales: ${error instanceof Error ? error.message : "Error desconocido"}`,
        );
      }

      setGenerationProgress({
        currentPhase: "Creando archivo ZIP...",
        percentage: 85,
        currentCertificate: certificateData.participants.length,
        totalCertificates: certificateData.participants.length,
      });

      // Initialize JSZip and create folders
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      const certFolder = zip.folder("Certificados");
      const docsFolder = zip.folder("Documentos_Adicionales");
      const carnetsFolder = zip.folder("Carnets");

      // Add certificates to ZIP
      for (const { participant, blob } of certificates) {
        const filename = `certificado_${participant.name.replace(/\s+/g, "_")}_${participant.idNumber}.pdf`;
        certFolder?.file(filename, blob);
      }

      // Add carnets to ZIP if generated
      for (const { participant, blob } of carnetBlobs) {
        const filename = `carnet_${participant.name.replace(/\s+/g, "_")}_${participant.idNumber}.pdf`;
        carnetsFolder?.file(filename, blob);
      }

      // Add additional documents to ZIP
      if (additionalDocsData) {
        const documentEntries = Object.entries(additionalDocsData);
        for (const [docType, base64String] of documentEntries) {
          const filename = getDocumentFileName(docType, selectedOSI?.nro_osi);
          docsFolder?.file(filename, base64String, { base64: true });
        }
      }

      // Generate and download the ZIP file
      try {
        setGenerationProgress({
          currentPhase: "Descargando archivo...",
          percentage: 95,
          currentCertificate: certificateData.participants.length,
          totalCertificates: certificateData.participants.length,
        });

        const zipBlob = await zip.generateAsync({
          type: "blob",
          compression: "STORE", // Skip compression for PDFs (already compressed)
        });
        const osiNumber = selectedOSI?.nro_osi || "S-N";
        const clientName = (
          selectedOSI?.cliente_nombre_empresa || "Cliente"
        ).replace(/\s+/g, "_");
        const courseName = (selectedOSI?.curso_nombre || "Curso").replace(
          /\s+/g,
          "_",
        );
        const topicName = (certificateData.certificate_title || "Tema").replace(
          /\s+/g,
          "_",
        );

        const zipFilename = `${osiNumber}_${clientName}_${courseName}_${topicName}.zip`;

        const url = window.URL.createObjectURL(zipBlob);
        const link = document.createElement("a");
        link.href = url;
        link.download = zipFilename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);

        setGenerationProgress({
          currentPhase: "¡Completado!",
          percentage: 100,
          currentCertificate: certificateData.participants.length,
          totalCertificates: certificateData.participants.length,
        });
      } catch (error) {
        console.error("Error bundling files into ZIP:", error);
        alert("Error creando archivo ZIP. Por favor intente nuevamente.");
      }

      const documentText =
        documentsGenerated > 0
          ? ` y ${documentsGenerated} documentos adicionales`
          : "";

      const successMessage = editData
        ? `¡Certificado ${carnetsGenerated > 0 ? "y carnet " : ""}actualizado exitosamente!`
        : `Se generaron y guardaron ${certificates.length} certificados${carnetsGenerated > 0 ? ` y ${carnetsGenerated} carnets` : ""}${documentText} exitosamente!`;
      alert(successMessage);

      if (editData) {
        router.push("/dashboard/capacitacion/gestion-certificados");
        return;
      }

      // Wipe the draft for this OSI now that certificates are generated
      clearDraft();
      clearSwrModuleCache();
      await clearCachedPortalDataByType("dash_certs").catch(() => {});

      // Reset form
      setCertificateData({
        osi_id: "",
        certificate_title: "",
        carnet_title: "",
        carnet_subtitle: "",
        certificate_subtitle: "",
        passing_grade: 14,
        course_topic_id: "",
        course_content: "",
        course_template_id: undefined,
        participants: [],
        location: "",
        date: new Date().toISOString().split("T")[0],
        horas_estimadas: undefined,
        facilitator_id: undefined,
        facilitator_data: undefined,
        sha_signature_id: undefined,
        fecha_vencimiento: undefined,
        id_estado: undefined,
        id_plantilla_certificado: undefined,
        plantilla_certificado_archivo: undefined,
        generate_documents: true, // Reset to true
        include_previous_participants: false,
        skip_carnets: false,
      });
      setSelectedOSI(null);
      setSelectedCourseTopic(null);

      // Refresh the page data to update 'Generated' badges in the OSI list
      router.refresh();
    } catch (error) {
      alert("Error generando certificados. Por favor intente nuevamente.");
    } finally {
      setIsGenerating(false);
    }
  };

  if (error) {
    return (
      <div className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8 bg-white">
        <div className="bg-red-50 border border-red-200 rounded-md p-4">
          <div className="flex">
            <div className="flex-shrink-0">
              <svg
                className="h-5 w-5 text-red-400"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                  clipRule="evenodd"
                />
              </svg>
            </div>
            <div className="ml-3">
              <h3 className="text-sm font-medium text-red-800">
                Error al cargar los datos
              </h3>
              <div className="mt-2 text-sm text-red-700">
                <p>{error || "Error desconocido"}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8 bg-white">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900">
          {editData
            ? "Edición/Reedición de Certificado"
            : "Generación de Certificados"}
        </h1>
        <p className="mt-2 text-gray-600">
          {editData
            ? "Modifica los datos del certificado existente. Los números de control se mantendrán."
            : "Crea certificados personalizados para los participantes de capacitaciones"}
        </p>
      </div>

      <div className="space-y-6">
        {/* Draft Restore Banner - only show when not loading OSI and not in edit mode */}
        {draft && !isOSILoading && !editData && (
          <DraftRestoreBanner
            draft={draft}
            onRestore={restoreDraft}
            onDismiss={dismissDraft}
          />
        )}

        {/* Mode Toggle - Only show if not in edit mode */}
        {!editData && (
          <div className="bg-white border border-gray-200 rounded-lg p-4">
            <div className="flex space-x-4">
              <button
                type="button"
                onClick={() => handleModeSwitch("automatic")}
                className={`flex-1 px-4 py-3 rounded-md font-medium transition-colors ${
                  osiInputMode === "automatic"
                    ? "bg-blue-600 text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                Seleccionar OSI (Automático)
              </button>
              <button
                type="button"
                onClick={() => handleModeSwitch("manual")}
                className={`flex-1 px-4 py-3 rounded-md font-medium transition-colors ${
                  osiInputMode === "manual"
                    ? "bg-blue-600 text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                Ingreso Manual
              </button>
            </div>
          </div>
        )}

        {/* <CarnetDebug 
          selectedCourseTopic={selectedCourseTopic} 
          certificateData={certificateData} 
        /> */}

        {/* Conditional rendering based on mode */}
        {!editData && osiInputMode === "automatic" ? (
          <OSISearch
            osis={osis}
            selectedOSI={selectedOSI}
            onSelect={handleOSISelect}
            matchedCourse={selectedCourseTopic}
            allCourses={courses}
            disabled={!!editData}
            companies={companies}
            onCompanyChange={handleCompanyChange}
          />
        ) : !editData && osiInputMode === "manual" ? (
          <ManualOSIInputComponent
            companies={companies}
            cities={cities}
            courseTopics={courses}
            data={manualOSIData}
            onDataChange={handleManualOSIDataChange}
            onCourseSelect={(courseTopic) => {
              setSelectedCourseTopic(courseTopic);
              const passingGrade = courseTopic.nota_aprobatoria ?? 14;
              setCertificateData((prev) => ({
                ...prev,
                course_topic_id: courseTopic.id,
                course_topic_data: courseTopic,
                // Don't set content here - let the hook in CertificateForm handle it
                // to ensure company templates are applied correctly
                course_content: "",
                course_template_id: "",
                passing_grade: passingGrade,
                horas_estimadas: courseTopic.horas_estimadas,
                certificate_title: prev.certificate_title || courseTopic.name,
                certificate_subtitle: courseTopic.subtitulo || prev.certificate_subtitle || "",
                carnet_title: prev.carnet_title || courseTopic.name,
                id_plantilla_certificado:
                  courseTopic.id_plantilla_certificado ||
                  prev.id_plantilla_certificado,
                fecha_vencimiento: courseTopic.emite_carnet
                  ? prev.fecha_vencimiento
                  : undefined,
              }));
            }}
            selectedCourseTopic={selectedCourseTopic}
            hasAttemptedSubmission={hasAttemptedManualSubmission}
            onHasAnyCertificatesChange={setManualOSIHasAnyCertificates}
            onHasCourseCertificatesChange={setManualOSIHasCourseCertificates}
          />
        ) : null}

        {/* Course Topic Search - Show in manual mode or when OSI is selected in automatic mode */}
        {!editData &&
          ((osiInputMode === "manual" && selectedCourseTopic) ||
            (osiInputMode === "automatic" && selectedOSI)) && (
            <div className="bg-white border border-gray-200 rounded-lg p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">
                Curso Seleccionado
              </h3>
              {selectedCourseTopic && (
                <div className="p-4 bg-blue-50 border border-blue-200 rounded-md">
                  <div className="font-medium text-blue-900">
                    {selectedCourseTopic.nombre}
                  </div>
                  <div className="text-sm text-blue-700 mt-1">
                    {selectedCourseTopic.horas_estimadas &&
                      `Horas: ${selectedCourseTopic.horas_estimadas}`}
                    {selectedCourseTopic.emite_carnet && " • Emite carnet"}
                  </div>
                </div>
              )}
            </div>
          )}

        <CertificateForm
          certificateData={certificateData}
          selectedOSI={selectedOSI}
          selectedCourseTopic={selectedCourseTopic}
          courseTopics={courses}
          initialSignatures={initialData.signatures}
          isGenerating={isGenerating}
          isEditMode={!!editData}
          generationProgress={generationProgress}
          onDataChange={handleCertificateDataChange}
          onParticipantsChange={handleParticipantsChange}
          onGenerate={handleGenerateCertificate}
          onPreview={handlePreview}
          cities={cities}
          onSaveDraft={saveDraft}
          canSaveDraft={!!osiNumber && !editData}
          justSavedDraft={justSaved}
          isRestoringDraftRef={isRestoringDraftRef}
        />
      </div>
    </div>
  );
}
