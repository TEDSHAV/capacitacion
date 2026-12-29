"use client";

import { useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BatchMissingCarnetParticipant, BatchUpdateData } from "@/types";
import {
  batchUpdateCertificatesAction,
  getOSIsWithCertificatesAction,
  getBatchCertificateDetailsAction,
  getFacilitatorsForFilters,
  getActiveCoursesForBatchEdit,
  lookupOsiForBatchReassignAction,
} from "@/app/actions/certificados";
import {
  generateCarnetsForBatchAction,
  deleteCarnetsForBatchAction,
} from "@/app/actions/carnets";
import { toTitleCase } from "@/utils/string-utils";
import {
  Loader2,
  X,
  AlertCircle,
  Info,
  Search,
  ChevronDown,
  Check,
  RefreshCw,
  BookOpen,
  CreditCard,
  Trash2,
} from "lucide-react";

const RichTextEditor = dynamic(
  () => import("@/components/ui/rich-text-editor"),
  { ssr: false },
);

interface BatchEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialOsi?: string;
  initialCourse?: string;
  initialDate?: string;
  initialCourseId?: number;
  canDeleteCarnets?: boolean;
}

interface OSILookup {
  nro_osi: number;
  id_curso: number;
  id_empresa?: number | null;
  company_name: string;
  course_name: string;
  fecha_emision?: string | null;
  certificate_count?: number;
}

interface FacilitatorLookup {
  id: number;
  nombre_apellido: string;
}

interface CourseLookup {
  id: number;
  nombre: string;
  subtitulo?: string | null;
  contenido_curso?: string | null;
  carga_horaria_std?: number | null;
}

export function BatchEditModal({
  isOpen,
  onClose,
  onSuccess,
  initialOsi = "",
  initialCourse = "",
  initialDate = "",
  initialCourseId,
  canDeleteCarnets = false,
}: BatchEditModalProps) {
  const [osiNumber, setOsiNumber] = useState(initialOsi);
  const [loading, setLoading] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [osis, setOsis] = useState<OSILookup[]>([]);
  const [loadingOsis, setLoadingOsis] = useState(false);
  const [osiSearchTerm, setOsiSearchTerm] = useState("");
  const [isOsiDropdownOpen, setIsOsiDropdownOpen] = useState(false);
  const [selectedOsiData, setSelectedOsiData] = useState<OSILookup | null>(null);
  const [facilitators, setFacilitators] = useState<FacilitatorLookup[]>([]);
  const [facilitatorSearchTerm, setFacilitatorSearchTerm] = useState("");
  const [isFacilitatorDropdownOpen, setIsFacilitatorDropdownOpen] = useState(false);
  const [selectedFacilitator, setSelectedFacilitator] = useState<FacilitatorLookup | null>(null);

  const [courses, setCourses] = useState<CourseLookup[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [courseSearchTerm, setCourseSearchTerm] = useState("");
  const [isCourseDropdownOpen, setIsCourseDropdownOpen] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState<CourseLookup | null>(null);

  const [catalogCourseContent, setCatalogCourseContent] = useState("");

  interface BatchCarnetStats {
    total_certificates: number;
    total_carnets: number;
    total_any_carnets?: number;
    mismatched_carnets?: number;
    carnets_missing: number;
  }
  const [batchStats, setBatchStats] = useState<BatchCarnetStats | null>(null);
  const [missingCarnetParticipants, setMissingCarnetParticipants] = useState<
    BatchMissingCarnetParticipant[]
  >([]);
  const [selectedCarnetCertIds, setSelectedCarnetCertIds] = useState<Set<number>>(
    new Set(),
  );
  const [generateCarnets, setGenerateCarnets] = useState(false);
  const [generatingCarnetsDirectly, setGeneratingCarnetsDirectly] = useState(false);
  const [deletingCarnetsDirectly, setDeletingCarnetsDirectly] = useState(false);
  const [checkingReassignOsi, setCheckingReassignOsi] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    mode: "batch_update" | "direct_carnets" | "delete_carnets";
    reassignTarget?: {
      targetNroOsi: string;
      nombre_empresa?: string;
      servicio?: string | null;
      fecha_inicio_real?: string | null;
    };
    carnetsCount: number;
  } | null>(null);

  const [updates, setUpdates] = useState<BatchUpdateData>({
    certificate_title: "",
    certificate_subtitle: "",
    carnet_title: "",
    carnet_subtitle: "",
    date: "",
    fecha_vencimiento: "",
    location: "",
    horas_estimadas: "",
    id_facilitador: "",
    course_content: "",
    new_nro_osi: "",
  });

  // Load OSIs on mount
  useEffect(() => {
    if (isOpen) {
      const loadOsis = async () => {
        try {
          if (osis.length === 0) {
            setLoadingOsis(true);
          }
          const data = await getOSIsWithCertificatesAction();
          setOsis(data);
          
          // If initial OSI is provided, find and select it
          if (initialOsi) {
            setOsiSearchTerm(initialOsi); // Set search term to show all courses/batches for this OSI
            const numericInitial = parseInt(initialOsi.replace(/[^\d]/g, ""));
            const matches = data.filter(o => o.nro_osi === numericInitial);

            // Try to find specific batch match if course or date params are provided
            let specificMatch: OSILookup | undefined;
            if (initialCourseId || initialDate || initialCourse) {
              specificMatch = matches.find(o => {
                const courseIdMatch = !initialCourseId || o.id_curso === initialCourseId;
                const dateMatch = !initialDate || o.fecha_emision === initialDate;
                const courseNameMatch = !initialCourse ||
                  o.course_name.trim().toLowerCase() === initialCourse.trim().toLowerCase();
                return courseIdMatch && dateMatch && courseNameMatch;
              });

              if (!specificMatch && (initialCourseId || initialDate)) {
                specificMatch = matches.find(o => {
                  const courseIdMatch = !initialCourseId || o.id_curso === initialCourseId;
                  const dateMatch = !initialDate || o.fecha_emision === initialDate;
                  return courseIdMatch && dateMatch;
                });
              }

              if (!specificMatch && initialDate) {
                specificMatch = matches.find(o => o.fecha_emision === initialDate);
              }
              if (!specificMatch && initialCourseId) {
                specificMatch = matches.find(o => o.id_curso === initialCourseId);
              }
              if (!specificMatch && initialCourse) {
                specificMatch = matches.find(o =>
                  o.course_name.trim().toLowerCase() === initialCourse.trim().toLowerCase()
                );
              }
            }

            if (specificMatch) {
              setSelectedOsiData(specificMatch);
              handleOsiSelect(specificMatch);
            } else if (matches.length === 1) {
              setSelectedOsiData(matches[0]);
              handleOsiSelect(matches[0]);
            } else if (matches.length > 1) {
              // Multiple batches exist for this OSI: open dropdown so the user can choose which one
              setIsOsiDropdownOpen(true);
            }
          }
        } catch (error) {
          console.error("Error loading OSIs:", error);
        } finally {
          setLoadingOsis(false);
        }
      };
      loadOsis();

      // Load facilitators (only if not yet loaded)
      if (facilitators.length === 0) {
        (async () => {
          try {
            const facilitatorData = await getFacilitatorsForFilters();
            setFacilitators(facilitatorData);
          } catch (error) {
            console.error("Error loading facilitators:", error);
          }
        })();
      }

      // Load active courses (only if not yet loaded)
      if (courses.length === 0) {
        (async () => {
          try {
            setLoadingCourses(true);
            const courseData = await getActiveCoursesForBatchEdit();
            setCourses(courseData);
          } catch (error) {
            console.error("Error loading active courses:", error);
          } finally {
            setLoadingCourses(false);
          }
        })();
      }
    }
  }, [isOpen, initialOsi, initialCourse, initialDate, initialCourseId]);

  // Load details when OSI is selected
  const handleOsiSelect = async (osi: OSILookup) => {
    setSelectedOsiData(osi);
    setOsiNumber(osi.nro_osi.toString());
    setIsOsiDropdownOpen(false);
    
    try {
      setLoadingDetails(true);
      const result = await getBatchCertificateDetailsAction(
        osi.nro_osi,
        osi.id_curso,
        osi.company_name,
        osi.id_empresa,
        osi.fecha_emision || undefined,
      );
      if (result.success && result.data) {
        const facilitatorId = result.data.id_facilitador || "";
        const foundFacilitator = facilitatorId
          ? facilitators.find(f => f.id.toString() === facilitatorId)
          : null;
        setSelectedFacilitator(foundFacilitator || null);

        const foundCourse = (osi.id_curso && courses.length > 0)
          ? courses.find(c => c.id === osi.id_curso)
          : (courses.find(c => c.nombre.trim().toLowerCase() === (result.data.certificate_title || "").trim().toLowerCase()) || null);
        setSelectedCourse(foundCourse || null);

        setCatalogCourseContent(result.data.catalog_course_content || "");
        setUpdates({
          certificate_title: result.data.certificate_title || "",
          certificate_subtitle: result.data.certificate_subtitle || "",
          carnet_title: (result.data as any).carnet_title || "",
          carnet_subtitle: (result.data as any).carnet_subtitle || "",
          date: result.data.date || "",
          fecha_vencimiento: result.data.fecha_vencimiento || "",
          location: result.data.location || "",
          horas_estimadas: result.data.horas_estimadas || "",
          id_facilitador: facilitatorId,
          course_content: result.data.course_content || "",
          new_nro_osi: "",
          id_curso: foundCourse?.id || osi.id_curso,
        });
        const stats = {
          total_certificates: (result.data as any).total_certificates ?? 0,
          total_carnets: (result.data as any).total_carnets ?? 0,
          total_any_carnets: (result.data as any).total_any_carnets ?? (result.data as any).total_carnets ?? 0,
          mismatched_carnets: (result.data as any).mismatched_carnets ?? 0,
          carnets_missing: (result.data as any).carnets_missing ?? 0,
        };
        const missingList: BatchMissingCarnetParticipant[] =
          (result.data as any).missing_carnet_participants ?? [];
        setBatchStats(stats);
        setMissingCarnetParticipants(missingList);
        setSelectedCarnetCertIds(
          new Set(missingList.filter((p) => p.approved).map((p) => p.certificate_id)),
        );
        setGenerateCarnets(false);
      }
    } catch (error) {
      console.error("Error loading batch details:", error);
    } finally {
      setLoadingDetails(false);
    }
  };

  const filteredOsis = useMemo(() => {
    if (!osiSearchTerm.trim()) return osis.slice(0, 100);
    const term = osiSearchTerm.toLowerCase();
    return osis.filter(o => 
      o.nro_osi.toString().includes(term) || 
      o.company_name.toLowerCase().includes(term) || 
      o.course_name.toLowerCase().includes(term) ||
      (o.fecha_emision && o.fecha_emision.includes(term))
    ).slice(0, 100);
  }, [osis, osiSearchTerm]);

  const filteredFacilitators = useMemo(() => {
    if (!facilitatorSearchTerm.trim()) return facilitators.slice(0, 50);
    const term = facilitatorSearchTerm.toLowerCase();
    return facilitators.filter(f =>
      f.id.toString().includes(term) ||
      f.nombre_apellido.toLowerCase().includes(term)
    ).slice(0, 50);
  }, [facilitators, facilitatorSearchTerm]);

  const filteredCourses = useMemo(() => {
    if (!courseSearchTerm.trim()) return courses.slice(0, 100);
    const term = courseSearchTerm.toLowerCase();
    return courses.filter(c =>
      c.nombre.toLowerCase().includes(term) ||
      (c.subtitulo && c.subtitulo.toLowerCase().includes(term))
    ).slice(0, 100);
  }, [courses, courseSearchTerm]);

  const handleFacilitatorSelect = (facilitator: FacilitatorLookup) => {
    setSelectedFacilitator(facilitator);
    handleUpdateChange("id_facilitador", facilitator.id.toString());
    setIsFacilitatorDropdownOpen(false);
    setFacilitatorSearchTerm("");
  };

  const handleCourseSelect = (course: CourseLookup) => {
    setSelectedCourse(course);
    setIsCourseDropdownOpen(false);
    setCourseSearchTerm("");
    setUpdates((prev) => ({
      ...prev,
      certificate_title: course.nombre,
      id_curso: course.id,
      ...(course.subtitulo && !prev.certificate_subtitle ? { certificate_subtitle: course.subtitulo } : {}),
      ...(course.carga_horaria_std && !prev.horas_estimadas ? { horas_estimadas: course.carga_horaria_std.toString() } : {}),
    }));
    if (course.contenido_curso) {
      setCatalogCourseContent(course.contenido_curso);
    }
  };

  // Prevent scrolling when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "unset";
    }
    return () => {
      document.body.style.overflow = "unset";
    };
  }, [isOpen]);

  // Sync selectedFacilitator when facilitators list loads after id_facilitador is set
  useEffect(() => {
    if (updates.id_facilitador && facilitators.length > 0 && !selectedFacilitator) {
      const found = facilitators.find(f => f.id.toString() === updates.id_facilitador);
      if (found) setSelectedFacilitator(found);
    }
  }, [facilitators, updates.id_facilitador, selectedFacilitator]);

  // Sync selectedCourse when courses list loads after certificate_title or id_curso is set
  useEffect(() => {
    if (courses.length > 0 && !selectedCourse) {
      if (updates.id_curso) {
        const found = courses.find(c => c.id === updates.id_curso);
        if (found) setSelectedCourse(found);
      } else if (selectedOsiData?.id_curso) {
        const found = courses.find(c => c.id === selectedOsiData.id_curso);
        if (found) {
          setSelectedCourse(found);
          setUpdates(prev => ({ ...prev, id_curso: found.id }));
        }
      } else if (updates.certificate_title) {
        const targetTitle = updates.certificate_title.trim().toLowerCase();
        const found = courses.find(c => c.nombre.trim().toLowerCase() === targetTitle);
        if (found) {
          setSelectedCourse(found);
          setUpdates(prev => ({ ...prev, id_curso: found.id }));
        }
      }
    }
  }, [courses, updates.id_curso, updates.certificate_title, selectedOsiData, selectedCourse]);

  const handleUpdateChange = (field: keyof BatchUpdateData, value: any) => {
    setUpdates((prev) => ({ ...prev, [field]: value }));
  };

  const toggleCarnetParticipant = (certificateId: number) => {
    setSelectedCarnetCertIds((prev) => {
      const next = new Set(prev);
      if (next.has(certificateId)) next.delete(certificateId);
      else next.add(certificateId);
      return next;
    });
  };

  const selectAllApprovedCarnetParticipants = () => {
    setSelectedCarnetCertIds(
      new Set(
        missingCarnetParticipants
          .filter((p) => p.approved)
          .map((p) => p.certificate_id),
      ),
    );
  };

  const clearCarnetParticipants = () => {
    setSelectedCarnetCertIds(new Set());
  };

  const executeGenerateCarnetsDirectly = async () => {
    if (!selectedOsiData || !updates.fecha_vencimiento) return;
    const selectedIds = Array.from(selectedCarnetCertIds);
    if (selectedIds.length === 0) return;

    try {
      setGeneratingCarnetsDirectly(true);
      const res = await generateCarnetsForBatchAction(
        selectedOsiData.nro_osi,
        selectedOsiData.id_curso,
        updates.fecha_vencimiento,
        selectedOsiData.company_name,
        selectedOsiData.id_empresa,
        selectedOsiData.fecha_emision || undefined,
        selectedIds,
        updates.carnet_title,
        updates.carnet_subtitle,
      );

      if (res.success) {
        alert(res.message);
        const refreshed = await getBatchCertificateDetailsAction(
          selectedOsiData.nro_osi,
          selectedOsiData.id_curso,
          selectedOsiData.company_name,
          selectedOsiData.id_empresa,
          selectedOsiData.fecha_emision || undefined,
        );
        if (refreshed.success && refreshed.data) {
          setBatchStats({
            total_certificates: (refreshed.data as any).total_certificates ?? 0,
            total_carnets: (refreshed.data as any).total_carnets ?? 0,
            total_any_carnets: (refreshed.data as any).total_any_carnets ?? (refreshed.data as any).total_carnets ?? 0,
            mismatched_carnets: (refreshed.data as any).mismatched_carnets ?? 0,
            carnets_missing: (refreshed.data as any).carnets_missing ?? 0,
          });
          const missingList: BatchMissingCarnetParticipant[] =
            (refreshed.data as any).missing_carnet_participants ?? [];
          setMissingCarnetParticipants(missingList);
          setSelectedCarnetCertIds(
            new Set(missingList.filter((p) => p.approved).map((p) => p.certificate_id)),
          );
          setGenerateCarnets(false);
        }
        onSuccess();
      } else {
        alert(`Error al generar carnets: ${res.message}`);
      }
    } catch (err) {
      console.error("Error generating carnets directly:", err);
      alert("Ocurrió un error inesperado al generar los carnets.");
    } finally {
      setGeneratingCarnetsDirectly(false);
    }
  };

  const handleGenerateCarnetsDirectly = () => {
    if (!selectedOsiData) return;
    if (!updates.fecha_vencimiento) {
      alert("Por favor indique la Fecha de Vencimiento para poder generar los carnets.");
      return;
    }
    const selectedCount = selectedCarnetCertIds.size;
    if (selectedCount <= 0) {
      alert("Seleccione al menos un participante aprobado para generar carnets.");
      return;
    }

    setPendingConfirm({
      mode: "direct_carnets",
      carnetsCount: selectedCount,
    });
  };

  const handleDeleteBatchCarnets = () => {
    if (!selectedOsiData || !batchStats || !canDeleteCarnets) return;
    const countToDelete = Math.max(
      batchStats.total_carnets,
      batchStats.total_any_carnets ?? 0,
    );
    if (countToDelete <= 0) return;

    setPendingConfirm({
      mode: "delete_carnets",
      carnetsCount: countToDelete,
    });
  };

  const executeDeleteBatchCarnets = async () => {
    if (!selectedOsiData || !canDeleteCarnets) return;

    try {
      setDeletingCarnetsDirectly(true);
      const res = await deleteCarnetsForBatchAction(
        selectedOsiData.nro_osi,
        selectedOsiData.id_curso,
        selectedOsiData.company_name,
        selectedOsiData.id_empresa,
        selectedOsiData.fecha_emision || undefined,
      );

      if (res.success) {
        alert(res.message);
        setUpdates((prev) => ({ ...prev, fecha_vencimiento: "" }));
        const refreshed = await getBatchCertificateDetailsAction(
          selectedOsiData.nro_osi,
          selectedOsiData.id_curso,
          selectedOsiData.company_name,
          selectedOsiData.id_empresa,
          selectedOsiData.fecha_emision || undefined,
        );
        if (refreshed.success && refreshed.data) {
          setBatchStats({
            total_certificates: (refreshed.data as any).total_certificates ?? 0,
            total_carnets: (refreshed.data as any).total_carnets ?? 0,
            total_any_carnets:
              (refreshed.data as any).total_any_carnets ??
              (refreshed.data as any).total_carnets ??
              0,
            mismatched_carnets: (refreshed.data as any).mismatched_carnets ?? 0,
            carnets_missing: (refreshed.data as any).carnets_missing ?? 0,
          });
          const missingList: BatchMissingCarnetParticipant[] =
            (refreshed.data as any).missing_carnet_participants ?? [];
          setMissingCarnetParticipants(missingList);
          setSelectedCarnetCertIds(
            new Set(
              missingList.filter((p) => p.approved).map((p) => p.certificate_id),
            ),
          );
          setGenerateCarnets(false);
        }
        onSuccess();
      } else {
        alert(`Error al eliminar carnets: ${res.message}`);
      }
    } catch (err) {
      console.error("Error deleting batch carnets:", err);
      alert("Ocurrió un error inesperado al eliminar los carnets del lote.");
    } finally {
      setDeletingCarnetsDirectly(false);
    }
  };

  const executeBatchUpdate = async (numericOsi: number) => {
    if (!selectedOsiData) return;

    try {
      setLoading(true);
      const selectedIds = Array.from(selectedCarnetCertIds);
      const updatesToSend: BatchUpdateData = {
        ...updates,
        new_nro_osi: updates.new_nro_osi?.trim() || undefined,
        generate_missing_carnets: generateCarnets && selectedIds.length > 0,
        carnet_certificate_ids:
          generateCarnets && selectedIds.length > 0 ? selectedIds : undefined,
      };

      const result = await batchUpdateCertificatesAction(
        numericOsi,
        updatesToSend,
        selectedOsiData.id_curso,
        selectedOsiData.company_name,
        selectedOsiData.id_empresa,
        selectedOsiData.fecha_emision || undefined,
      );
      
      if (result.success) {
        alert(result.message);
        onSuccess();
        onClose();
        // Reset form
        setUpdates({
          certificate_title: "",
          certificate_subtitle: "",
          carnet_title: "",
          carnet_subtitle: "",
          date: "",
          fecha_vencimiento: "",
          location: "",
          horas_estimadas: "",
          id_facilitador: "",
          course_content: "",
          new_nro_osi: "",
        });
        setBatchStats(null);
        setMissingCarnetParticipants([]);
        setSelectedCarnetCertIds(new Set());
        setGenerateCarnets(false);
        setPendingConfirm(null);
        setCatalogCourseContent("");
        setSelectedOsiData(null);
        setSelectedFacilitator(null);
        setSelectedCourse(null);
        setOsis([]);
        setOsiNumber("");
        setOsiSearchTerm("");
        setFacilitatorSearchTerm("");
        setCourseSearchTerm("");
        setIsOsiDropdownOpen(false);
        setIsFacilitatorDropdownOpen(false);
        setIsCourseDropdownOpen(false);
      } else {
        alert(`Error: ${result.message}`);
      }
    } catch (error) {
      console.error("Batch update error:", error);
      alert("Ocurrió un error inesperado al actualizar el lote.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    const numericOsi = parseInt(osiNumber.replace(/[^\d]/g, ""));
    if (isNaN(numericOsi) || !selectedOsiData) {
      alert("Por favor seleccione un número de OSI válido");
      return;
    }

    const selectedCarnetCount = selectedCarnetCertIds.size;
    if (generateCarnets && selectedCarnetCount > 0 && !updates.fecha_vencimiento) {
      alert("Para generar los carnets faltantes debe indicar la Fecha de Vencimiento.");
      return;
    }

    const willGenerateCarnets = generateCarnets && selectedCarnetCount > 0;
    let reassignTarget:
      | {
          targetNroOsi: string;
          nombre_empresa?: string;
          servicio?: string | null;
          fecha_inicio_real?: string | null;
        }
      | undefined;

    const rawTargetOsi = updates.new_nro_osi?.trim() || "";
    if (rawTargetOsi) {
      const cleanTargetOsi = rawTargetOsi.replace(/[^\d]/g, "");
      if (!cleanTargetOsi) {
        alert("El nuevo número de OSI proporcionado no es válido.");
        return;
      }

      if (cleanTargetOsi !== String(numericOsi)) {
        try {
          setCheckingReassignOsi(true);
          const lookup = await lookupOsiForBatchReassignAction(cleanTargetOsi);
          if (!lookup.found) {
            alert(`No se encontró la OSI de destino con número ${cleanTargetOsi}. Verifique que exista en el sistema.`);
            return;
          }
          reassignTarget = {
            targetNroOsi: lookup.nro_osi || cleanTargetOsi,
            nombre_empresa: lookup.nombre_empresa,
            servicio: lookup.servicio,
            fecha_inicio_real: lookup.fecha_inicio_real,
          };
        } catch (err) {
          console.error("Error looking up target OSI:", err);
          alert("Ocurrió un error al verificar la OSI de destino.");
          return;
        } finally {
          setCheckingReassignOsi(false);
        }
      }
    }

    if (reassignTarget || willGenerateCarnets) {
      setPendingConfirm({
        mode: "batch_update",
        reassignTarget,
        carnetsCount: willGenerateCarnets ? selectedCarnetCount : 0,
      });
      return;
    }

    await executeBatchUpdate(numericOsi);
  };

  const formatDisplayDate = (d?: string | null) => {
    if (!d || d === "Sin fecha") return "";
    try {
      const parts = d.split("-");
      if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
      return d;
    } catch {
      return d;
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm transition-all">
      <div className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-in fade-in zoom-in duration-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between shrink-0 bg-white">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-50 rounded-lg">
              <Info className="h-5 w-5 text-blue-600" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">Edición por Lote (OSI)</h2>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-all"
            disabled={loading}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <form id="batch-edit-form" onSubmit={handleSubmit} className="space-y-6">
            <div className="space-y-2 relative">
              <Label className="text-sm font-semibold text-gray-700">
                Seleccionar Lote (OSI)
              </Label>
              <div 
                className={`w-full px-4 h-12 border rounded-xl flex items-center justify-between cursor-pointer transition-all ${
                  isOsiDropdownOpen ? "border-blue-500 ring-2 ring-blue-500/20" : "border-gray-200 hover:border-gray-300"
                } ${loadingOsis ? "bg-gray-50 opacity-70 cursor-not-allowed" : "bg-white"}`}
                onClick={() => {
                  if (!loadingOsis) {
                    setIsOsiDropdownOpen(!isOsiDropdownOpen);
                    setIsCourseDropdownOpen(false);
                    setIsFacilitatorDropdownOpen(false);
                  }
                }}
              >
                <div className="flex flex-col truncate">
                  {selectedOsiData ? (
                    <>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-gray-900">OSI: {selectedOsiData.nro_osi}</span>
                        <span className="text-[10px] font-bold text-blue-800 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                          {selectedOsiData.company_name}
                        </span>
                        {selectedOsiData.fecha_emision && (
                          <span className="text-[10px] font-semibold text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded">
                            {formatDisplayDate(selectedOsiData.fecha_emision)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-gray-600 truncate font-medium">{selectedOsiData.course_name}</span>
                        {selectedOsiData.certificate_count !== undefined && (
                          <span className="text-[10px] text-gray-500 font-medium">
                            ({selectedOsiData.certificate_count} {selectedOsiData.certificate_count === 1 ? 'cert.' : 'certs.'})
                          </span>
                        )}
                      </div>
                    </>
                  ) : (
                    <span className="text-sm text-gray-400">Buscar por N° OSI, Empresa o Fecha...</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {loadingOsis ? (
                    <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                  ) : (
                    <ChevronDown className={`h-4 w-4 text-gray-400 transition-transform ${isOsiDropdownOpen ? "rotate-180" : ""}`} />
                  )}
                </div>
              </div>

              {isOsiDropdownOpen && (
                <div className="absolute z-[60] w-full mt-1 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden flex flex-col animate-in fade-in slide-in-from-top-2 duration-200">
                  <div className="p-3 border-b border-gray-100 flex items-center gap-2 bg-gray-50">
                    <Search className="h-4 w-4 text-gray-400 shrink-0" />
                    <input
                      type="text"
                      autoFocus
                      placeholder="Escriba para filtrar por OSI, curso, empresa o fecha..."
                      value={osiSearchTerm}
                      onChange={(e) => setOsiSearchTerm(e.target.value)}
                      className="w-full bg-transparent border-none focus:ring-0 text-sm p-0 h-6"
                      onClick={(e) => e.stopPropagation()}
                    />
                  </div>
                  <div className="max-h-60 overflow-y-auto py-1">
                    {filteredOsis.length > 0 ? (
                      filteredOsis.map((osi) => {
                        const isSelected =
                          selectedOsiData?.nro_osi === osi.nro_osi &&
                          selectedOsiData?.id_curso === osi.id_curso &&
                          selectedOsiData?.fecha_emision === osi.fecha_emision &&
                          selectedOsiData?.company_name.trim().toLowerCase() === osi.company_name.trim().toLowerCase();

                        return (
                          <div
                            key={`${osi.nro_osi}-${osi.id_curso}-${osi.fecha_emision || 'none'}-${osi.company_name}`}
                            onClick={() => handleOsiSelect(osi)}
                            className={`px-4 py-3 cursor-pointer flex items-center justify-between hover:bg-blue-50 transition-colors ${
                              isSelected ? "bg-blue-50" : ""
                            }`}
                          >
                            <div className="flex flex-col min-w-0">
                              <div className="flex items-center gap-2">
                                <span className={`text-sm font-bold ${isSelected ? "text-blue-700" : "text-gray-900"}`}>
                                  OSI: {osi.nro_osi}
                                </span>
                                <span className="text-[10px] font-bold text-blue-800 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                                  {osi.company_name}
                                </span>
                                {osi.fecha_emision && (
                                  <span className="text-[10px] font-semibold text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded">
                                    {formatDisplayDate(osi.fecha_emision)}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-[11px] text-gray-600 truncate font-medium">{osi.course_name}</span>
                                {osi.certificate_count !== undefined && (
                                  <span className="text-[10px] text-gray-500 font-medium">
                                    ({osi.certificate_count} {osi.certificate_count === 1 ? 'cert.' : 'certs.'})
                                  </span>
                                )}
                              </div>
                            </div>
                            {isSelected && (
                              <Check className="h-4 w-4 text-blue-600 shrink-0" />
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <div className="px-4 py-8 text-center text-gray-500 text-sm italic">
                        No se encontraron lotes con certificados activos
                      </div>
                    )}
                  </div>
                </div>
              )}

              <p className="text-[11px] text-amber-600 flex items-center gap-1 font-medium">
                <AlertCircle className="h-3 w-3" />
                Se actualizarán únicamente los certificados del lote seleccionado (curso, fecha y empresa bajo esta OSI).
              </p>
            </div>
            
            <div className={`border-t border-gray-100 pt-6 space-y-5 transition-opacity duration-300 ${!selectedOsiData ? "opacity-40 pointer-events-none" : "opacity-100"}`}>
              <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100/50 flex items-center gap-3">
                <Info className="h-4 w-4 text-blue-500 shrink-0" />
                <p className="text-xs text-blue-700 font-medium">
                  {loadingDetails ? "Cargando datos actuales..." : "Los campos se han pre-poblado con los valores actuales. Modifique solo lo necesario."}
                </p>
              </div>
              
              <div className="space-y-4">
                {/* Reasignar a otra OSI (Opcional) */}
                <div className="p-4 bg-amber-50/70 rounded-xl border border-amber-200/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="new_nro_osi" className="text-xs font-bold text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
                      <span>Reasignar Lote a otra OSI (Opcional)</span>
                    </Label>
                    {selectedOsiData && (
                      <span className="text-[11px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded border border-amber-200">
                        OSI Actual: {selectedOsiData.nro_osi}
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="new_nro_osi"
                      value={updates.new_nro_osi || ""}
                      onChange={(e) => handleUpdateChange("new_nro_osi", e.target.value)}
                      className="h-10 bg-white border-amber-300 focus:border-amber-500 rounded-lg text-sm"
                      placeholder={`Deje en blanco para mantener la OSI actual (${selectedOsiData?.nro_osi || ""}), o ingrese nuevo número (ej. 3634)`}
                      disabled={loading || loadingDetails}
                    />
                  </div>
                  <p className="text-[11px] text-amber-800/90 leading-tight">
                    Si este lote de certificados y carnets fue registrado bajo un número de OSI erróneo, ingrese el número de la OSI correcta para transferirlos automáticamente.
                  </p>
                </div>

                <div className="space-y-2 relative">
                  <Label className="text-sm font-semibold text-gray-700">
                    Título del Curso (Catálogo Activo)
                  </Label>
                  <div
                    className={`w-full px-4 h-11 border rounded-xl flex items-center justify-between cursor-pointer transition-all ${
                      isCourseDropdownOpen ? "border-blue-500 ring-2 ring-blue-500/20" : "border-gray-200 hover:border-gray-300"
                    } ${loading || loadingDetails || loadingCourses ? "bg-gray-50 opacity-70 cursor-not-allowed" : "bg-white"}`}
                    onClick={() => {
                      if (!(loading || loadingDetails || loadingCourses)) {
                        setIsCourseDropdownOpen(!isCourseDropdownOpen);
                        setIsOsiDropdownOpen(false);
                        setIsFacilitatorDropdownOpen(false);
                      }
                    }}
                  >
                    <div className="flex flex-col truncate">
                      {selectedCourse ? (
                        <span className="text-sm font-medium text-gray-900 truncate">
                          {selectedCourse.nombre}
                        </span>
                      ) : updates.certificate_title ? (
                        <span className="text-sm font-medium text-gray-900 truncate">
                          {updates.certificate_title}
                        </span>
                      ) : (
                        <span className="text-sm text-gray-400">Seleccionar curso activo...</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {loadingCourses || loadingDetails ? (
                        <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                      ) : (
                        <ChevronDown className={`h-4 w-4 text-gray-400 transition-transform ${isCourseDropdownOpen ? "rotate-180" : ""}`} />
                      )}
                    </div>
                  </div>

                  {isCourseDropdownOpen && (
                    <div className="absolute z-[60] w-full mt-1 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden flex flex-col animate-in fade-in slide-in-from-top-2 duration-200">
                      <div className="p-3 border-b border-gray-100 flex items-center gap-2 bg-gray-50">
                        <Search className="h-4 w-4 text-gray-400 shrink-0" />
                        <input
                          type="text"
                          autoFocus
                          placeholder="Buscar curso activo..."
                          value={courseSearchTerm}
                          onChange={(e) => setCourseSearchTerm(e.target.value)}
                          className="w-full bg-transparent border-none focus:ring-0 text-sm p-0 h-6"
                          onClick={(e) => e.stopPropagation()}
                        />
                      </div>
                      <div className="max-h-52 overflow-y-auto py-1">
                        {filteredCourses.length > 0 ? (
                          filteredCourses.map((course) => {
                            const isSelected =
                              selectedCourse?.id === course.id ||
                              updates.certificate_title?.trim().toLowerCase() === course.nombre.trim().toLowerCase();

                            return (
                              <div
                                key={course.id}
                                onClick={() => handleCourseSelect(course)}
                                className={`px-4 py-3 cursor-pointer flex items-center justify-between hover:bg-blue-50 transition-colors ${
                                  isSelected ? "bg-blue-50" : ""
                                }`}
                              >
                                <div className="flex flex-col min-w-0 pr-2">
                                  <span className={`text-sm font-medium ${isSelected ? "text-blue-700 font-semibold" : "text-gray-900"}`}>
                                    {course.nombre}
                                  </span>
                                  {course.subtitulo && (
                                    <span className="text-[11px] text-gray-500 truncate mt-0.5">
                                      {course.subtitulo}
                                    </span>
                                  )}
                                </div>
                                {isSelected && (
                                  <Check className="h-4 w-4 text-blue-600 shrink-0" />
                                )}
                              </div>
                            );
                          })
                        ) : (
                          <div className="px-4 py-6 text-center text-gray-500 text-sm italic">
                            No se encontraron cursos activos
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="subtitle" className="text-sm font-semibold text-gray-700">
                    Subtítulo
                  </Label>
                  <div className="relative">
                    <Input
                      id="subtitle"
                      value={updates.certificate_subtitle}
                      onChange={(e) => handleUpdateChange("certificate_subtitle", e.target.value)}
                      className="h-11 border-gray-200 focus:border-blue-500 rounded-xl"
                      placeholder="Subtítulo opcional"
                      disabled={loading || loadingDetails}
                    />
                    {loadingDetails && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-gray-400" />}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="carnet_title" className="text-sm font-semibold text-gray-700">
                    Título del Carnet (opcional)
                  </Label>
                  <div className="relative">
                    <Input
                      id="carnet_title"
                      value={updates.carnet_title ?? ""}
                      onChange={(e) => handleUpdateChange("carnet_title", e.target.value)}
                      className="h-11 border-gray-200 focus:border-blue-500 rounded-xl"
                      placeholder={updates.certificate_title || "Igual al título del certificado"}
                      disabled={loading || loadingDetails}
                    />
                    {loadingDetails && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-gray-400" />}
                  </div>
                  <p className="text-xs text-gray-500">
                    Título exclusivo para el carnet PVC. Si se deja vacío, usa el título del certificado.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="carnet_subtitle" className="text-sm font-semibold text-gray-700">
                    Subtítulo del Carnet (opcional)
                  </Label>
                  <div className="relative">
                    <Input
                      id="carnet_subtitle"
                      value={updates.carnet_subtitle ?? ""}
                      onChange={(e) => handleUpdateChange("carnet_subtitle", e.target.value)}
                      className="h-11 border-gray-200 focus:border-blue-500 rounded-xl"
                      placeholder={updates.certificate_subtitle || "Ej: (40 hrs)"}
                      disabled={loading || loadingDetails}
                    />
                    {loadingDetails && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-gray-400" />}
                  </div>
                  <p className="text-xs text-gray-500">
                    Subtítulo centrado en fuente reducida (6pt) debajo del título del carnet. Si se deja vacío, usa el subtítulo del certificado.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="date" className="text-sm font-semibold text-gray-700">
                      Fecha de Emisión
                    </Label>
                    <div className="relative">
                      <Input
                        id="date"
                        type="date"
                        value={updates.date}
                        onChange={(e) => handleUpdateChange("date", e.target.value)}
                        className="h-11 border-gray-200 focus:border-blue-500 rounded-xl"
                        disabled={loading || loadingDetails}
                      />
                      {loadingDetails && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-gray-400" />}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="expiry" className="text-sm font-semibold text-gray-700">
                      Vencimiento
                    </Label>
                    <div className="relative">
                      <Input
                        id="expiry"
                        type="date"
                        value={updates.fecha_vencimiento}
                        onChange={(e) => handleUpdateChange("fecha_vencimiento", e.target.value)}
                        className="h-11 border-gray-200 focus:border-blue-500 rounded-xl"
                        disabled={loading || loadingDetails}
                      />
                      {loadingDetails && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-gray-400" />}
                    </div>
                  </div>
                </div>

                {/* Carnets Section */}
                {selectedOsiData && batchStats && (
                  <div className="rounded-xl border border-purple-100 bg-purple-50/40 p-4 space-y-3 transition-all">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-purple-100 text-purple-700 rounded-lg">
                          <CreditCard className="h-4 w-4" />
                        </div>
                        <div>
                          <span className="text-sm font-bold text-gray-900 block leading-tight">
                            Carnets PVC del Lote
                          </span>
                          <span className="text-[11px] text-gray-500">
                            Emisión vinculada a los certificados de este curso
                          </span>
                        </div>
                      </div>
                      <span
                        className={`text-xs px-2.5 py-1 rounded-full font-bold inline-flex items-center gap-1 ${
                          batchStats.carnets_missing === 0
                            ? "bg-green-100 text-green-800 border border-green-200"
                            : "bg-amber-100 text-amber-900 border border-amber-200"
                        }`}
                      >
                        {batchStats.carnets_missing === 0 && <Check className="h-3 w-3" />}
                        {batchStats.total_carnets} de {batchStats.total_certificates} generados
                      </span>
                    </div>

                    {(batchStats.mismatched_carnets ?? 0) > 0 && (
                      <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                        <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                        <span>
                          Se detectaron{" "}
                          <strong>{batchStats.mismatched_carnets}</strong> carnet(s) vinculado(s) a un participante distinto al del certificado. Contacte a TED para corregir la vinculación antes de imprimir.
                        </span>
                      </div>
                    )}

                    {batchStats.carnets_missing > 0 ? (
                      <div className="space-y-2.5 pt-1 border-t border-purple-100/70">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs text-gray-600">
                            Hay <strong>{batchStats.carnets_missing}</strong> certificado{batchStats.carnets_missing > 1 ? "s" : ""} sin carnet en este lote ({selectedCarnetCertIds.size} seleccionado{selectedCarnetCertIds.size === 1 ? "" : "s"}).
                          </p>
                          <div className="flex items-center gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={selectAllApprovedCarnetParticipants}
                              disabled={loading || generatingCarnetsDirectly}
                              className="text-purple-700 hover:text-purple-900 font-semibold hover:underline disabled:opacity-50"
                            >
                              Seleccionar aprobados
                            </button>
                            <span className="text-gray-300">|</span>
                            <button
                              type="button"
                              onClick={clearCarnetParticipants}
                              disabled={loading || generatingCarnetsDirectly}
                              className="text-gray-600 hover:text-gray-900 font-medium hover:underline disabled:opacity-50"
                            >
                              Limpiar
                            </button>
                          </div>
                        </div>

                        {missingCarnetParticipants.length > 0 && (
                          <div className="max-h-44 overflow-y-auto bg-white rounded-lg border border-purple-100 divide-y divide-gray-100">
                            {missingCarnetParticipants.map((p) => {
                              const checked = selectedCarnetCertIds.has(p.certificate_id);
                              return (
                                <label
                                  key={p.certificate_id}
                                  className={`flex items-center justify-between gap-2 px-3 py-2 text-xs ${
                                    p.approved
                                      ? "cursor-pointer hover:bg-purple-50/40"
                                      : "opacity-60 cursor-not-allowed bg-gray-50/70"
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={!p.approved || loading || generatingCarnetsDirectly}
                                      onChange={() => toggleCarnetParticipant(p.certificate_id)}
                                      className="h-3.5 w-3.5 text-purple-600 focus:ring-purple-500 border-gray-300 rounded shrink-0"
                                    />
                                    <span className="font-medium text-gray-800 truncate">
                                      {p.nombre}
                                    </span>
                                    {p.cedula && (
                                      <span className="text-[11px] text-gray-400 shrink-0">
                                        {p.cedula}
                                      </span>
                                    )}
                                  </span>
                                  <span className="flex items-center gap-1.5 shrink-0">
                                    <span className="text-[11px] text-gray-500">
                                      Nota: {p.calificacion}
                                    </span>
                                    {!p.approved && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-semibold">
                                        No aprobó
                                      </span>
                                    )}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-lg border border-purple-100 shadow-sm">
                          <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={generateCarnets}
                              onChange={(e) => setGenerateCarnets(e.target.checked)}
                              className="h-4 w-4 text-purple-600 focus:ring-purple-500 border-gray-300 rounded"
                              disabled={loading || generatingCarnetsDirectly || selectedCarnetCertIds.size === 0}
                            />
                            <span>Generar carnets seleccionados al actualizar el lote</span>
                          </label>

                          <Button
                            type="button"
                            size="sm"
                            onClick={handleGenerateCarnetsDirectly}
                            disabled={
                              loading ||
                              generatingCarnetsDirectly ||
                              !updates.fecha_vencimiento ||
                              selectedCarnetCertIds.size === 0
                            }
                            className="h-8 px-3 text-xs bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-lg shadow-sm shrink-0"
                            title={
                              !updates.fecha_vencimiento
                                ? "Indique primero la Fecha de Vencimiento arriba"
                                : selectedCarnetCertIds.size === 0
                                  ? "Seleccione al menos un participante"
                                  : "Generar carnets ahora"
                            }
                          >
                            {generatingCarnetsDirectly ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                                Generando...
                              </>
                            ) : (
                              <>
                                <CreditCard className="h-3.5 w-3.5 mr-1.5" />
                                Generar {selectedCarnetCertIds.size} carnet{selectedCarnetCertIds.size === 1 ? "" : "s"} ahora
                              </>
                            )}
                          </Button>
                        </div>

                        {!updates.fecha_vencimiento && (
                          <p className="text-[11px] text-amber-600 flex items-center gap-1 font-medium">
                            <AlertCircle className="h-3 w-3 shrink-0" />
                            Debe indicar la Fecha de Vencimiento arriba para poder emitir los carnets.
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-green-700 font-medium flex items-center gap-1.5 pt-1 border-t border-purple-100/70">
                        <Check className="h-3.5 w-3.5 text-green-600 shrink-0" />
                        Todos los certificados cuentan con su respectivo carnet PVC activo.
                      </p>
                    )}

                    {canDeleteCarnets &&
                      (batchStats.total_carnets > 0 ||
                        (batchStats.total_any_carnets ?? 0) > 0) && (
                        <div className="pt-2.5 border-t border-red-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="text-[11px] text-gray-600">
                            <span className="inline-block font-bold uppercase tracking-wider text-[10px] text-red-700 bg-red-100 px-1.5 py-0.5 rounded mr-1.5">
                              Solo TED
                            </span>
                            Elimina los carnets emitidos de este lote sin afectar los certificados.
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            onClick={handleDeleteBatchCarnets}
                            disabled={
                              loading ||
                              generatingCarnetsDirectly ||
                              deletingCarnetsDirectly
                            }
                            className="h-8 px-3 text-xs bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg shadow-sm shrink-0"
                          >
                            {deletingCarnetsDirectly ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                                Eliminando...
                              </>
                            ) : (
                              <>
                                <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                                Eliminar carnets del lote
                              </>
                            )}
                          </Button>
                        </div>
                      )}
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="location" className="text-sm font-semibold text-gray-700">
                    Ciudad / Ubicación
                  </Label>
                  <div className="relative">
                    <Input
                      id="location"
                      value={updates.location}
                      onChange={(e) => handleUpdateChange("location", e.target.value)}
                      className="h-11 border-gray-200 focus:border-blue-500 rounded-xl"
                      placeholder="Ej: Puerto La Cruz, Anzoátegui"
                      disabled={loading || loadingDetails}
                    />
                    {loadingDetails && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-gray-400" />}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="horas" className="text-sm font-semibold text-gray-700">
                      Número de Horas
                    </Label>
                    <div className="relative">
                      <Input
                        id="horas"
                        type="number"
                        value={updates.horas_estimadas}
                        onChange={(e) => handleUpdateChange("horas_estimadas", e.target.value)}
                        className="h-11 border-gray-200 focus:border-blue-500 rounded-xl"
                        placeholder="Ej: 8"
                        disabled={loading || loadingDetails}
                      />
                      {loadingDetails && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-gray-400" />}
                    </div>
                  </div>

                  <div className="space-y-2 relative">
                    <Label className="text-sm font-semibold text-gray-700">
                      Facilitador
                    </Label>
                    <div
                      className={`w-full px-4 h-11 border rounded-xl flex items-center justify-between cursor-pointer transition-all ${
                        isFacilitatorDropdownOpen ? "border-blue-500 ring-2 ring-blue-500/20" : "border-gray-200 hover:border-gray-300"
                      } ${loading || loadingDetails ? "bg-gray-50 opacity-70 cursor-not-allowed" : "bg-white"}`}
                      onClick={() => {
                        if (!(loading || loadingDetails)) {
                          setIsFacilitatorDropdownOpen(!isFacilitatorDropdownOpen);
                          setIsOsiDropdownOpen(false);
                          setIsCourseDropdownOpen(false);
                        }
                      }}
                    >
                      <div className="flex flex-col truncate">
                        {selectedFacilitator ? (
                          <span className="text-sm font-medium text-gray-900 truncate">{toTitleCase(selectedFacilitator.nombre_apellido)}</span>
                        ) : (
                          <span className="text-sm text-gray-400">Seleccionar...</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {loadingDetails ? (
                          <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                        ) : (
                          <ChevronDown className={`h-4 w-4 text-gray-400 transition-transform ${isFacilitatorDropdownOpen ? "rotate-180" : ""}`} />
                        )}
                      </div>
                    </div>

                    {isFacilitatorDropdownOpen && (
                      <div className="absolute z-[60] w-full mt-1 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden flex flex-col animate-in fade-in slide-in-from-top-2 duration-200">
                        <div className="p-3 border-b border-gray-100 flex items-center gap-2 bg-gray-50">
                          <Search className="h-4 w-4 text-gray-400 shrink-0" />
                          <input
                            type="text"
                            autoFocus
                            placeholder="Buscar facilitador..."
                            value={facilitatorSearchTerm}
                            onChange={(e) => setFacilitatorSearchTerm(e.target.value)}
                            className="w-full bg-transparent border-none focus:ring-0 text-sm p-0 h-6"
                            onClick={(e) => e.stopPropagation()}
                          />
                        </div>
                        <div className="max-h-48 overflow-y-auto py-1">
                          {filteredFacilitators.length > 0 ? (
                            filteredFacilitators.map((facilitator) => (
                              <div
                                key={facilitator.id}
                                onClick={() => handleFacilitatorSelect(facilitator)}
                                className={`px-4 py-3 cursor-pointer flex items-center justify-between hover:bg-blue-50 transition-colors ${
                                  updates.id_facilitador === facilitator.id.toString() ? "bg-blue-50" : ""
                                }`}
                              >
                                <span className={`text-sm font-medium ${updates.id_facilitador === facilitator.id.toString() ? "text-blue-700" : "text-gray-900"}`}>
                                  {toTitleCase(facilitator.nombre_apellido)}
                                </span>
                                {updates.id_facilitador === facilitator.id.toString() && (
                                  <Check className="h-4 w-4 text-blue-600 shrink-0" />
                                )}
                              </div>
                            ))
                          ) : (
                            <div className="px-4 py-6 text-center text-gray-500 text-sm italic">
                              No se encontraron facilitadores
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Course Content Editor */}
                <div className="space-y-2 pt-3 border-t border-gray-100">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="course_content" className="text-sm font-semibold text-gray-700 flex items-center gap-1.5">
                      <BookOpen className="h-4 w-4 text-blue-600" />
                      Contenido Programático del Curso
                    </Label>
                    {catalogCourseContent && (
                      <button
                        type="button"
                        onClick={() => handleUpdateChange("course_content", catalogCourseContent)}
                        className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 font-semibold hover:underline bg-blue-50 px-2.5 py-1 rounded-md transition-colors"
                        title="Sobrescribir con el contenido más reciente del catálogo de cursos"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Cargar desde catálogo
                      </button>
                    )}
                  </div>

                  {catalogCourseContent && updates.course_content !== catalogCourseContent && (
                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between text-xs text-amber-800 gap-2">
                      <span className="flex items-center gap-1.5">
                        <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        El contenido actual en los certificados difiere del registrado en el catálogo de cursos.
                      </span>
                      <button
                        type="button"
                        onClick={() => handleUpdateChange("course_content", catalogCourseContent)}
                        className="font-bold underline text-amber-900 hover:text-amber-700 shrink-0"
                      >
                        Actualizar al del catálogo
                      </button>
                    </div>
                  )}

                  <div className="relative">
                    <RichTextEditor
                      value={updates.course_content || ""}
                      onChange={(html) => handleUpdateChange("course_content", html)}
                      rows={6}
                    />
                    {loadingDetails && (
                      <div className="absolute inset-0 bg-white/70 backdrop-blur-[1px] flex items-center justify-center rounded-lg">
                        <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
                      </div>
                    )}
                  </div>

                  <div className="flex justify-between items-center text-[11px] text-gray-500">
                    <span>
                      Este contenido se imprimirá en el reverso de los certificados seleccionados.
                    </span>
                    <span className="font-semibold text-gray-400">
                      {updates.course_content?.length || 0} caracteres
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </form>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex gap-3 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setUpdates({
                certificate_title: "",
                certificate_subtitle: "",
                carnet_title: "",
                carnet_subtitle: "",
                date: "",
                fecha_vencimiento: "",
                location: "",
                horas_estimadas: "",
                id_facilitador: "",
                course_content: "",
                new_nro_osi: "",
              });
              setBatchStats(null);
              setGenerateCarnets(false);
              setPendingConfirm(null);
              setCatalogCourseContent("");
              setSelectedOsiData(null);
              setSelectedFacilitator(null);
              setSelectedCourse(null);
              setOsiNumber("");
              setOsiSearchTerm("");
              setFacilitatorSearchTerm("");
              setCourseSearchTerm("");
              setIsOsiDropdownOpen(false);
              setIsFacilitatorDropdownOpen(false);
              setIsCourseDropdownOpen(false);
              onClose();
            }}
            className="flex-1 h-12 rounded-xl font-semibold border-gray-300 text-gray-700 hover:bg-white transition-all"
            disabled={loading}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            form="batch-edit-form"
            className="flex-1 h-12 rounded-xl font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-200 transition-all disabled:opacity-70 disabled:grayscale"
            disabled={loading || checkingReassignOsi || !selectedOsiData || loadingDetails}
          >
            {loading || checkingReassignOsi ? (
              <div className="flex items-center gap-2">
                <Loader2 className="h-5 w-5 animate-spin" />
                <span>{checkingReassignOsi ? "Verificando OSI..." : "Actualizando..."}</span>
              </div>
            ) : (
              "Actualizar Lote"
            )}
          </Button>
        </div>

        {/* Confirmation Dialog for OSI Reassignment, Carnet Generation, or TED Carnet Deletion */}
        {pendingConfirm && selectedOsiData && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
            <div
              className={`bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 border space-y-4 ${
                pendingConfirm.mode === "delete_carnets"
                  ? "border-red-200"
                  : "border-amber-200"
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`p-2.5 rounded-xl shrink-0 ${
                    pendingConfirm.mode === "delete_carnets"
                      ? "bg-red-100 text-red-700"
                      : "bg-amber-100 text-amber-700"
                  }`}
                >
                  {pendingConfirm.mode === "delete_carnets" ? (
                    <Trash2 className="h-6 w-6" />
                  ) : (
                    <AlertCircle className="h-6 w-6" />
                  )}
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900">
                    {pendingConfirm.mode === "delete_carnets"
                      ? "Confirmar eliminación de carnets PVC"
                      : pendingConfirm.reassignTarget && pendingConfirm.carnetsCount > 0
                        ? "Confirmar reasignación y emisión de carnets"
                        : pendingConfirm.reassignTarget
                          ? "Confirmar reasignación de OSI"
                          : "Confirmar generación de carnets PVC"}
                  </h3>
                  <p className="text-xs text-gray-600 mt-0.5">
                    {pendingConfirm.mode === "delete_carnets" ? (
                      <>
                        Está a punto de eliminar permanentemente{" "}
                        <span className="font-bold text-red-700">
                          {pendingConfirm.carnetsCount} carnet(s) PVC
                        </span>{" "}
                        de este lote. Dejarán de mostrarse en portales, verificación QR, descargas ZIP y métricas.{" "}
                        <span className="font-semibold text-gray-900">
                          Los certificados permanecerán activos e intactos.
                        </span>
                      </>
                    ) : pendingConfirm.reassignTarget ? (
                      <>
                        Está a punto de mover{" "}
                        <span className="font-bold text-gray-900">
                          {batchStats?.total_certificates ?? "todos los"} certificado(s)
                        </span>{" "}
                        y sus carnets asociados a otra OSI
                        {pendingConfirm.carnetsCount > 0 ? (
                          <>
                            {" "}
                            y emitir{" "}
                            <span className="font-bold text-purple-800">
                              {pendingConfirm.carnetsCount} carnet(s) PVC
                            </span>
                          </>
                        ) : null}
                        .
                      </>
                    ) : (
                      <>
                        Está a punto de emitir{" "}
                        <span className="font-bold text-purple-800">
                          {pendingConfirm.carnetsCount} carnet(s) PVC
                        </span>{" "}
                        para este lote. Asegúrese de que el curso corresponda a emisión de carnet.
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="bg-gray-50 rounded-xl p-3.5 border border-gray-200 space-y-2.5 text-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block">
                    {pendingConfirm.reassignTarget ? "OSI Actual (Origen)" : "Lote Seleccionado"}
                  </span>
                  <p className="font-bold text-gray-900">
                    OSI {selectedOsiData.nro_osi} — {selectedOsiData.company_name}
                  </p>
                  <p className="text-gray-600">{selectedOsiData.course_name}</p>
                </div>

                {pendingConfirm.reassignTarget && (
                  <div className="border-t border-gray-200 pt-2.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 block">
                      Nueva OSI (Destino)
                    </span>
                    <p className="font-bold text-amber-900">
                      OSI {pendingConfirm.reassignTarget.targetNroOsi}
                      {pendingConfirm.reassignTarget.nombre_empresa ? ` — ${pendingConfirm.reassignTarget.nombre_empresa}` : ""}
                    </p>
                    {pendingConfirm.reassignTarget.servicio && (
                      <p className="text-gray-700">{pendingConfirm.reassignTarget.servicio}</p>
                    )}
                    {pendingConfirm.reassignTarget.fecha_inicio_real && (
                      <p className="text-gray-500">
                        Fecha ejecución: {formatDisplayDate(pendingConfirm.reassignTarget.fecha_inicio_real)}
                      </p>
                    )}
                  </div>
                )}

                {pendingConfirm.carnetsCount > 0 &&
                  pendingConfirm.mode !== "delete_carnets" && (
                    <div className="border-t border-gray-200 pt-2.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-purple-700 block">
                        Emisión de Carnets PVC
                      </span>
                      <p className="font-bold text-purple-900">
                        Se generarán {pendingConfirm.carnetsCount} carnet(s) nuevo(s)
                      </p>
                      {updates.fecha_vencimiento && (
                        <p className="text-gray-600">
                          Vencimiento: {formatDisplayDate(updates.fecha_vencimiento)}
                        </p>
                      )}
                    </div>
                  )}

                {pendingConfirm.mode === "delete_carnets" && (
                  <div className="border-t border-gray-200 pt-2.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-red-700 block">
                      Eliminación Permanente (Solo TED)
                    </span>
                    <p className="font-bold text-red-900">
                      Se eliminarán {pendingConfirm.carnetsCount} carnet(s) PVC
                    </p>
                  </div>
                )}
              </div>

              <div className="flex gap-3 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPendingConfirm(null)}
                  disabled={loading || generatingCarnetsDirectly || deletingCarnetsDirectly}
                  className="flex-1 h-10 rounded-xl font-semibold border-gray-300"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  disabled={loading || generatingCarnetsDirectly || deletingCarnetsDirectly}
                  onClick={async () => {
                    const actionMode = pendingConfirm.mode;
                    setPendingConfirm(null);
                    if (actionMode === "delete_carnets") {
                      await executeDeleteBatchCarnets();
                    } else if (actionMode === "direct_carnets") {
                      await executeGenerateCarnetsDirectly();
                    } else {
                      const numericOsi = parseInt(osiNumber.replace(/[^\d]/g, ""));
                      if (!isNaN(numericOsi)) {
                        await executeBatchUpdate(numericOsi);
                      }
                    }
                  }}
                  className={`flex-1 h-10 rounded-xl font-bold text-white ${
                    pendingConfirm.mode === "delete_carnets"
                      ? "bg-red-600 hover:bg-red-700"
                      : "bg-amber-600 hover:bg-amber-700"
                  }`}
                >
                  {pendingConfirm.mode === "delete_carnets"
                    ? "Sí, eliminar carnets"
                    : pendingConfirm.mode === "direct_carnets"
                      ? "Sí, generar carnets"
                      : pendingConfirm.reassignTarget
                        ? "Sí, reasignar y actualizar"
                        : "Sí, actualizar y generar"}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
