"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Plus,
  Trash2,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Search,
  AlertTriangle,
  X,
  ShieldCheck,
  ClipboardCheck,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCheck,
  Sparkles,
  Layers,
  Calendar,
  Copy,
  Zap,
  RotateCcw,
} from "lucide-react";
import {
  saveParticipants,
  getOSIAttachments,
  markSessionCompletedDev,
  getOSIParticipants,
  syncDigitalEvaluationsToRoster,
} from "@/app/actions/facilitador-portal";
import { enqueueOp } from "@/lib/offline/sync-queue";
import { toTitleCase } from "@/utils/string-utils";
import { AttachmentUploadSection } from "./attachment-upload-section";
import { SeniatVerificationPopover } from "@/app/dashboard/capacitacion/generacion-certificado/components/certificate-form/SeniatVerificationPopover";
import { ParticipantScannerModal } from "@/app/dashboard/capacitacion/generacion-certificado/components/certificate-form/ParticipantScannerModal";
import {
  ParticipantVerificationResult,
  ExtractedParticipant,
  CertificateParticipant,
  OSIAttachment,
} from "@/types";
import { driver, type DriveStep } from "driver.js";
import "driver.js/dist/driver.css";
import ISOComplianceBanner from "./ISOComplianceBanner";
import OSIWorkflowStepper, { WizardStepId, getWizardSteps } from "./OSIWorkflowStepper";

export interface Participant {
  nombre_apellido: string;
  cedula: string;
  score: string | number;
  score_pre?: string | number | null;
  score_post?: string | number | null;
  score_teorica?: string | number | null;
  score_practica?: string | number | null;
  score_promedio?: string | number | null;
  tipo_evaluacion?: "standard" | "pre_post" | "teoria_practica";
  nationality?: "venezolano" | "extranjero";
  seniatVerification?: ParticipantVerificationResult;
}

export interface ParticipantFormProps {
  osiId: number;
  facilitadorId: number;
  facilitadorNombre?: string;
  initialParticipants: Participant[];
  osi?: Record<string, unknown>;
  /** Specific session assigned to this facilitador, or null if they need to pick */
  assignedSession?: number | null;
  /** True if facilitador is assigned to all/multiple sessions and must choose per upload */
  needsSessionPicker?: boolean;
  /** Total number of sessions for this OSI */
  sessionCount?: number;
  /** List of specific session numbers the facilitador is assigned to (empty if all-sessions only) */
  assignedSessions?: number[];
  /** True if facilitador has an all-sessions (NULL nro_sesion) assignment */
  hasAllSessionsAssignment?: boolean;
  isFinal?: boolean;
  initialSession?: number | null;
  initialFinalizedSessions?: number[];
  notaAprobatoria?: number | null;
  sessionsInfo?: Array<{
    nro_sesion: number;
    fecha: string | null;
    hora_inicio?: string | null;
    hora_fin?: string | null;
  }>;
  hasCertificates?: boolean;
  isPlanta?: boolean;
  evaluacionTeoricaPractica?: boolean;
  hasDigitalEvaluation?: boolean;
  digitalSubmissionsCount?: number;
  digitalExamTitle?: string;
}

function formatSessionDate(dateStr?: string | null): string {
  if (!dateStr) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split("-");
    return `${d}/${m}/${y}`;
  }
  try {
    return new Date(dateStr).toLocaleDateString("es-VE");
  } catch {
    return dateStr;
  }
}

const DISCLAIMER_TEXT =
  "Declaro bajo mi responsabilidad que he revisado exhaustivamente las calificaciones y datos de los participantes, y que la información aquí suministrada es veraz y ha sido contrastada con la lista de asistencia firmada.";

const OSI_TOUR_KEY = "facilitador-osi-tour-v4";

export const ParticipantForm = ({
  osiId,
  facilitadorId,
  facilitadorNombre = "Facilitador",
  initialParticipants,
  osi,
  assignedSession = null,
  needsSessionPicker = false,
  sessionCount = 1,
  assignedSessions = [],
  hasAllSessionsAssignment = false,
  isFinal: initialIsFinal = false,
  initialSession = null,
  initialFinalizedSessions = [],
  notaAprobatoria = 14,
  sessionsInfo = [],
  hasCertificates = false,
  isPlanta = false,
  evaluacionTeoricaPractica = false,
  hasDigitalEvaluation = false,
  digitalSubmissionsCount = 0,
  digitalExamTitle,
}: ParticipantFormProps) => {
  const passingGrade = typeof notaAprobatoria === "number" ? notaAprobatoria : 14;
  const isParticipationOnly = passingGrade === 0;

  const initialHasPrePost = useMemo(() => {
    return (initialParticipants as any[]).some(
      (p) =>
        p.score_pre != null &&
        p.score_pre !== "" &&
        Number(p.score_pre) > 0 &&
        p.score_post != null &&
        p.score_post !== "" &&
        Number(p.score_post) > 0
    );
  }, [initialParticipants]);

  // Pre/Post toggle state: only active if course does NOT require Teoría y Práctica (Teoría/Práctica takes precedence)
  const [isPrePostEnabled, setIsPrePostEnabled] = useState<boolean>(() => {
    if (evaluacionTeoricaPractica) return false;
    return initialHasPrePost || Boolean(isPlanta);
  });

  const effectiveEvaluationMode: "standard" | "pre_post" | "teoria_practica" = useMemo(() => {
    if (evaluacionTeoricaPractica) return "teoria_practica";
    if (isPrePostEnabled) return "pre_post";
    return "standard";
  }, [evaluacionTeoricaPractica, isPrePostEnabled]);

  const handleTogglePrePost = (checked: boolean) => {
    setIsPrePostEnabled(checked);
    setParticipants((prev) => {
      const next = prev.map((p) => {
        if (checked) {
          const postVal = p.score_post !== "" && p.score_post != null ? p.score_post : p.score;
          const preVal = p.score_pre ?? "";
          let avg: string | number = "";
          if (preVal !== "" && postVal !== "" && Number(preVal) > 0 && Number(postVal) > 0) {
            avg = Math.round(((Number(preVal) + Number(postVal)) / 2) * 100) / 100;
          }
          return {
            ...p,
            score: postVal ?? "",
            score_post: postVal ?? "",
            score_pre: preVal,
            score_promedio: avg,
            tipo_evaluacion: "pre_post" as const,
          };
        } else {
          const fallbackScore =
            p.score_post !== "" && p.score_post != null && Number(p.score_post) > 0
              ? p.score_post
              : (p.score !== "" && p.score != null && Number(p.score) > 0
                  ? p.score
                  : (p.score_pre !== "" && p.score_pre != null && Number(p.score_pre) > 0
                      ? p.score_pre
                      : (p.score_post || p.score || p.score_pre || "")));
          return {
            ...p,
            score: fallbackScore,
            score_promedio: "",
            tipo_evaluacion: "standard" as const,
          };
        }
      });
      persistLocalDraft(next, checked);
      return next;
    });
  };

  const steps = useMemo(() => getWizardSteps(), []);

  // Wizard active step state (starts on Step 1: Lista de Asistencia)
  const [activeStep, setActiveStep] = useState<WizardStepId>("asistencia");

  const selectableSessionsList = useMemo(() => {
    if (assignedSession !== null) {
      return [assignedSession];
    }
    if (hasAllSessionsAssignment) {
      return Array.from({ length: sessionCount }, (_, i) => i + 1);
    }
    if (assignedSessions.length > 0) {
      return [...assignedSessions].sort((a, b) => a - b);
    }
    return Array.from({ length: sessionCount }, (_, i) => i + 1);
  }, [assignedSession, hasAllSessionsAssignment, assignedSessions, sessionCount]);

  const defaultInitialSession =
    initialSession ??
    assignedSession ??
    (assignedSessions.length > 0 && !hasAllSessionsAssignment ? assignedSessions[0] : 1);

  const [selectedSession, setSelectedSession] = useState<number>(defaultInitialSession);

  const [finalizedSessions, setFinalizedSessions] = useState<Set<number>>(() => {
    const set = new Set<number>(initialFinalizedSessions || []);
    for (const p of (initialParticipants as any[])) {
      if (p.status === "final") {
        set.add(p.nro_sesion ?? 1);
      }
    }
    return set;
  });

  const [participantsBySession, setParticipantsBySession] = useState<Record<number, Participant[]>>(() => {
    const map: Record<number, Participant[]> = {};
    const raw = (initialParticipants as any[]) || [];
    for (const p of raw) {
      const sesNum = p.nro_sesion ?? 1;
      if (!map[sesNum]) map[sesNum] = [];
      const rawScore =
        p.score !== "" && p.score != null && Number(p.score) > 0
          ? String(p.score)
          : (p.score_post !== "" && p.score_post != null && Number(p.score_post) > 0
              ? String(p.score_post)
              : (p.score_pre !== "" && p.score_pre != null && Number(p.score_pre) > 0
                  ? String(p.score_pre)
                  : (p.score != null ? String(p.score) : "")));

      map[sesNum].push({
        nombre_apellido: toTitleCase(p.nombre_apellido),
        cedula: p.cedula,
        score: rawScore,
        score_pre: p.score_pre != null ? String(p.score_pre) : "",
        score_post: p.score_post != null ? String(p.score_post) : "",
        score_teorica: p.score_teorica != null ? String(p.score_teorica) : "",
        score_practica: p.score_practica != null ? String(p.score_practica) : "",
        score_promedio: p.score_promedio != null ? String(p.score_promedio) : "",
        tipo_evaluacion: p.tipo_evaluacion || undefined,
        nationality: p.nationality || "venezolano",
      });
    }
    return map;
  });

  const initialList: Participant[] =
    participantsBySession[defaultInitialSession] && participantsBySession[defaultInitialSession].length > 0
      ? participantsBySession[defaultInitialSession]
      : sessionCount <= 1 && initialParticipants.length > 0
      ? initialParticipants.map((p) => {
          const rawScore =
            p.score !== "" && p.score != null && Number(p.score) > 0
              ? String(p.score)
              : (p.score_post !== "" && p.score_post != null && Number(p.score_post) > 0
                  ? String(p.score_post)
                  : (p.score_pre !== "" && p.score_pre != null && Number(p.score_pre) > 0
                      ? String(p.score_pre)
                      : (p.score != null ? String(p.score) : "")));
          return {
            nombre_apellido: toTitleCase(p.nombre_apellido),
            cedula: p.cedula,
            score: rawScore,
            score_pre: p.score_pre != null ? String(p.score_pre) : "",
            score_post: p.score_post != null ? String(p.score_post) : "",
            score_teorica: p.score_teorica != null ? String(p.score_teorica) : "",
            score_practica: p.score_practica != null ? String(p.score_practica) : "",
            score_promedio: p.score_promedio != null ? String(p.score_promedio) : "",
            tipo_evaluacion: p.tipo_evaluacion || undefined,
            nationality: (p.nationality === "extranjero" ? "extranjero" : "venezolano") as "venezolano" | "extranjero",
          };
        })
      : [{ nombre_apellido: "", cedula: "", score: "", score_pre: "", score_post: "", score_teorica: "", score_practica: "", score_promedio: "", nationality: "venezolano" as const }];

  const [participants, setParticipants] = useState<Participant[]>(initialList);
  const [isFinal, setIsFinal] = useState<boolean>(finalizedSessions.has(defaultInitialSession) || initialIsFinal);
  const [hasAcknowledged, setHasAcknowledged] = useState<boolean>(finalizedSessions.has(defaultInitialSession) || initialIsFinal);

  const isDirtyRef = useRef<boolean>(false);
  const autoSavingRef = useRef<boolean>(false);
  const draftStorageKey = `facilitador_participants_draft_${osiId}_${selectedSession}`;

  // Restore unsaved sessionStorage draft if the tab was reloaded mid-flow (e.g. mobile camera picker)
  useEffect(() => {
    if (isFinal) return;
    try {
      const raw = sessionStorage.getItem(draftStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.participants) && parsed.participants.length > 0) {
        const hasAnyData = parsed.participants.some(
          (p: Participant) => (p.nombre_apellido || "").trim() || (p.cedula || "").trim(),
        );
        if (hasAnyData) {
          setParticipants(parsed.participants);
          if (typeof parsed.isPrePostEnabled === "boolean" && !evaluacionTeoricaPractica) {
            setIsPrePostEnabled(parsed.isPrePostEnabled);
          }
          isDirtyRef.current = true;
        }
      }
    } catch {}
    // Only run on mount or session change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftStorageKey, isFinal]);

  const persistLocalDraft = useCallback(
    (nextList: Participant[], nextPrePost?: boolean) => {
      if (isFinal) return;
      isDirtyRef.current = true;
      try {
        sessionStorage.setItem(
          draftStorageKey,
          JSON.stringify({
            participants: nextList,
            isPrePostEnabled: nextPrePost ?? isPrePostEnabled,
            updatedAt: Date.now(),
          }),
        );
      } catch {}
    },
    [draftStorageKey, isFinal, isPrePostEnabled],
  );

  const clearLocalDraft = useCallback(() => {
    isDirtyRef.current = false;
    try {
      sessionStorage.removeItem(draftStorageKey);
    } catch {}
  }, [draftStorageKey]);

  const [clipboardCount, setClipboardCount] = useState<number>(0);
  const [isSyncingEvaluations, setIsSyncingEvaluations] = useState<boolean>(false);

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(`facilitador_clipboard_${facilitadorId}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) setClipboardCount(parsed.length);
      }
    } catch {}
  }, [facilitadorId]);

  const handleSelectSession = useCallback((newSes: number) => {
    if (newSes === selectedSession) return;
    setParticipantsBySession((prev) => ({
      ...prev,
      [selectedSession]: participants,
    }));
    const nextList = participantsBySession[newSes];
    if (nextList && nextList.length > 0) {
      setParticipants(nextList);
    } else {
      setParticipants([{ nombre_apellido: "", cedula: "", score: "", nationality: "venezolano" }]);
    }
    setSelectedSession(newSes);
    const sesIsFinal = finalizedSessions.has(newSes);
    setIsFinal(sesIsFinal);
    setHasAcknowledged(sesIsFinal);
    setError(null);
  }, [selectedSession, participants, participantsBySession, finalizedSessions]);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [attendanceCount, setAttendanceCount] = useState(0);
  const [gradeSheetCount, setGradeSheetCount] = useState(0);
  const [photoCount, setPhotoCount] = useState(0);
  const [allAttachments, setAllAttachments] = useState<OSIAttachment[]>([]);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [selectedPortalFile, setSelectedPortalFile] = useState<File | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isScanningAttachment, setIsScanningAttachment] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [activeVerificationIndex, setActiveVerificationIndex] = useState<number | null>(null);
  const disclaimerRef = useRef<HTMLDivElement>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [pendingSync, setPendingSync] = useState(false);
  const [devCompleting, setDevCompleting] = useState(false);

  const handleDevComplete = async () => {
    setDevCompleting(true);
    try {
      const res = await markSessionCompletedDev(osiId, facilitadorId, selectedSession);
      if (res.success) {
        window.location.reload();
      } else {
        alert(res.error || "Error al completar en Dev");
      }
    } catch (e: any) {
      alert("Error: " + e.message);
    } finally {
      setDevCompleting(false);
    }
  };

  // Network offline listener
  useEffect(() => {
    setIsOffline(!navigator.onLine);
    const goOnline = () => {
      setIsOffline(false);
      setPendingSync(false);
    };
    const goOffline = () => setIsOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  useEffect(() => {
    if (success) {
      const timer = setTimeout(() => setSuccess(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [success]);

  // Helper to refresh attachment counts for the active session so completedSteps & summary cards are accurate
  const refreshAttachmentCounts = useCallback(async () => {
    try {
      const [asistenciaRes, califRes, photoRes, allRes] = await Promise.all([
        getOSIAttachments(osiId, facilitadorId, "lista_asistencia", selectedSession),
        getOSIAttachments(osiId, facilitadorId, "hoja_calificacion", selectedSession),
        getOSIAttachments(osiId, facilitadorId, "material_fotografico", selectedSession),
        getOSIAttachments(osiId, facilitadorId),
      ]);
      if (asistenciaRes.data) setAttendanceCount(asistenciaRes.data.length);
      if (califRes.data) setGradeSheetCount(califRes.data.length);
      if (photoRes.data) setPhotoCount(photoRes.data.length);
      if (allRes.data) setAllAttachments(allRes.data as OSIAttachment[]);
    } catch (err) {
      console.error("[ParticipantForm] Error fetching attachment counts:", err);
    }
  }, [osiId, facilitadorId, selectedSession]);

  useEffect(() => {
    refreshAttachmentCounts();
  }, [refreshAttachmentCounts]);

  // When facilitator navigates to "envio", re-fetch all counts to ensure fresh validation
  useEffect(() => {
    if (activeStep === "envio") {
      refreshAttachmentCounts();
    }
  }, [activeStep, refreshAttachmentCounts]);

  const getSessionStats = useCallback(
    (n: number) => {
      const forSes =
        sessionCount > 1 || selectableSessionsList.length > 1
          ? allAttachments.filter((a) => a.nro_sesion === n || (n === 1 && a.nro_sesion == null))
          : allAttachments.filter((a) => a.nro_sesion === n || a.nro_sesion == null);
      const asist = forSes.filter((a) => a.category === "lista_asistencia").length;
      const calif = forSes.filter((a) => a.category === "hoja_calificacion").length;
      const fotos = forSes.filter((a) => a.category === "material_fotografico").length;
      return { asist, calif, fotos, total: forSes.length };
    },
    [allAttachments, sessionCount, selectableSessionsList.length],
  );

  const renderSessionHeader = (categoryLabel: string) => {
    if (sessionCount <= 1) return null;

    const currentSessionDate = sessionsInfo?.find((s) => s.nro_sesion === selectedSession)?.fecha;

    return (
      <div className="p-4 bg-gradient-to-r from-sky-50 via-sky-50/70 to-blue-50/40 border border-sky-200/90 rounded-2xl space-y-2 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center font-bold text-xs shadow-xs">
              <Layers className="w-5 h-5" />
            </span>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold uppercase tracking-wider text-sky-950">
                  Sesión Activa:
                </span>
                <span className="text-xs font-extrabold bg-sky-600 text-white px-2.5 py-0.5 rounded-md shadow-2xs">
                  Sesión {selectedSession}
                </span>
                {currentSessionDate ? (
                  <span className="text-xs font-semibold text-slate-700 bg-white/80 border border-sky-200 px-2 py-0.5 rounded-md">
                    📅 {formatSessionDate(currentSessionDate)}
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                    📅 Fecha por confirmar
                  </span>
                )}
              </div>
              <p className="text-xs text-sky-800 mt-1">
                Estás gestionando {categoryLabel} para la <strong>Sesión {selectedSession}</strong>. Todos los recaudos cargados se registrarán para esta sesión.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // Derived statistics
  const hasOnlyEmptyRow =
    participants.length === 1 && !participants[0].nombre_apellido && !participants[0].cedula;
  const validParticipants = participants.filter((p) => p.nombre_apellido.trim() && p.cedula.trim());
  const hasValidParticipants = validParticipants.length > 0;

  const handleCopyParticipants = useCallback(() => {
    if (validParticipants.length === 0) return;
    const toCopy = validParticipants.map((p) => ({
      nombre_apellido: p.nombre_apellido.trim(),
      cedula: p.cedula.trim(),
      score: p.score ?? "",
      nationality: p.nationality || "venezolano",
    }));
    try {
      sessionStorage.setItem(`facilitador_clipboard_${facilitadorId}`, JSON.stringify(toCopy));
      setClipboardCount(toCopy.length);
      setSuccess(`📋 Se copiaron ${toCopy.length} participante(s) de la Sesión ${selectedSession}`);
      setTimeout(() => setSuccess(null), 3500);
    } catch (err) {
      console.error("[ParticipantForm] Error saving to clipboard:", err);
    }
  }, [validParticipants, facilitadorId, selectedSession]);

  const handlePasteParticipants = useCallback(() => {
    try {
      const stored = sessionStorage.getItem(`facilitador_clipboard_${facilitadorId}`);
      if (!stored) return;
      const parsed = JSON.parse(stored);
      if (!Array.isArray(parsed) || parsed.length === 0) return;

      const newItems: Participant[] = parsed.map((p: any) => ({
        nombre_apellido: toTitleCase(String(p.nombre_apellido || "")),
        cedula: String(p.cedula || "").trim(),
        score: p.score != null ? String(p.score) : "",
        nationality: p.nationality === "extranjero" ? "extranjero" : "venezolano",
      }));

      setParticipants(newItems);
      persistLocalDraft(newItems);
      setParticipantsBySession((prev) => ({
        ...prev,
        [selectedSession]: newItems,
      }));
      setSuccess(`📋 Se pegaron ${newItems.length} participante(s) en la Sesión ${selectedSession}`);
      setTimeout(() => setSuccess(null), 3500);
    } catch (err) {
      console.error("[ParticipantForm] Error pasting participants:", err);
    }
  }, [facilitadorId, selectedSession]);

  const handleSyncDigitalEvaluations = useCallback(async () => {
    setIsSyncingEvaluations(true);
    try {
      const res = await syncDigitalEvaluationsToRoster(osiId, facilitadorId, selectedSession);
      const participantRows = res.participants || [];
      if (res.success && participantRows.length > 0) {
        const freshList: Participant[] = participantRows.map((row: any) => ({
          nombre_apellido: toTitleCase(String(row.nombre_apellido || "")),
          cedula: String(row.cedula || "").trim().toUpperCase(),
          score: row.score !== null && row.score !== undefined ? String(row.score) : "",
          score_teorica: row.score_teorica !== null && row.score_teorica !== undefined ? String(row.score_teorica) : "",
          score_practica: row.score_practica !== null && row.score_practica !== undefined ? String(row.score_practica) : "",
          score_pre: row.score_pre !== null && row.score_pre !== undefined ? String(row.score_pre) : "",
          score_post: row.score_post !== null && row.score_post !== undefined ? String(row.score_post) : "",
          score_promedio: row.score_promedio !== null && row.score_promedio !== undefined ? String(row.score_promedio) : "",
          nationality: (row.nationality === "extranjero" ? "extranjero" : "venezolano") as "venezolano" | "extranjero",
        }));

        setParticipants((prev) => {
          const currentNonEmpty = prev.filter(
            (p) => p.cedula.trim() !== "" || p.nombre_apellido.trim() !== ""
          );
          const merged = [...currentNonEmpty];
          for (const fresh of freshList) {
            const idx = merged.findIndex(
              (m) => m.cedula.trim().toUpperCase() === fresh.cedula
            );
            if (idx >= 0) {
              merged[idx] = {
                ...merged[idx],
                score: fresh.score !== "" ? fresh.score : merged[idx].score,
                score_teorica: fresh.score_teorica !== "" ? fresh.score_teorica : merged[idx].score_teorica,
                nombre_apellido: fresh.nombre_apellido || merged[idx].nombre_apellido,
              };
            } else {
              merged.push(fresh);
            }
          }
          return merged.length > 0
            ? merged
            : [{ nombre_apellido: "", cedula: "", score: "", nationality: "venezolano" }];
        });

        setParticipantsBySession((prev) => ({
          ...prev,
          [selectedSession]: freshList,
        }));

        setSuccess(
          `✅ Se sincronizaron ${res.count || freshList.length} participante(s) con las evaluaciones del aula.`
        );
        setTimeout(() => setSuccess(null), 3500);
      } else {
        setSuccess("Aún no hay evaluaciones registradas en el servidor para este curso.");
        setTimeout(() => setSuccess(null), 3000);
      }
    } catch (err) {
      console.error("[handleSyncDigitalEvaluations] Error:", err);
      setError("Error al sincronizar las evaluaciones.");
    } finally {
      setIsSyncingEvaluations(false);
    }
  }, [osiId, facilitadorId, selectedSession]);

  const validCedulasCount = participants.filter((p) => p.cedula.trim()).length;

  const checkIsParticipantApproved = useCallback(
    (p: Participant) => {
      if (effectiveEvaluationMode === "teoria_practica") {
        if (p.score_promedio === "" || p.score_promedio == null) return false;
        const num = Number(p.score_promedio);
        if (isNaN(num)) return false;
        return isParticipationOnly ? true : num >= passingGrade;
      }
      if (effectiveEvaluationMode === "pre_post") {
        if (p.score_post === "" || p.score_post == null) return false;
        const num = Number(p.score_post);
        if (isNaN(num)) return false;
        return isParticipationOnly ? true : num >= passingGrade;
      }
      const num = Number(p.score);
      if (p.score === "" || isNaN(num)) return false;
      return isParticipationOnly ? true : num >= passingGrade;
    },
    [effectiveEvaluationMode, isParticipationOnly, passingGrade],
  );

  const checkIsParticipantFailed = useCallback(
    (p: Participant) => {
      if (isParticipationOnly) return false;
      if (effectiveEvaluationMode === "teoria_practica") {
        if (p.score_promedio === "" || p.score_promedio == null) return false;
        const num = Number(p.score_promedio);
        return !isNaN(num) && num < passingGrade;
      }
      if (effectiveEvaluationMode === "pre_post") {
        if (p.score_post === "" || p.score_post == null) return false;
        const num = Number(p.score_post);
        return !isNaN(num) && num < passingGrade;
      }
      if (p.score === "" || p.score == null) return false;
      const num = Number(p.score);
      return !isNaN(num) && num < passingGrade;
    },
    [effectiveEvaluationMode, isParticipationOnly, passingGrade],
  );

  const checkHasMissingScore = useCallback(
    (p: Participant) => {
      if (effectiveEvaluationMode === "teoria_practica") {
        return (
          p.score_teorica === "" || p.score_teorica == null ||
          p.score_practica === "" || p.score_practica == null
        );
      }
      if (effectiveEvaluationMode === "pre_post") {
        return (
          p.score_pre === "" || p.score_pre == null ||
          p.score_post === "" || p.score_post == null
        );
      }
      return p.score === "" || p.score == null;
    },
    [effectiveEvaluationMode],
  );

  const checkHasInvalidScore = useCallback(
    (p: Participant) => {
      if (effectiveEvaluationMode === "teoria_practica") {
        if (p.score_teorica !== "" && p.score_teorica != null) {
          const t = Number(p.score_teorica);
          if (isNaN(t) || t < 0 || t > 20) return true;
        }
        if (p.score_practica !== "" && p.score_practica != null) {
          const pr = Number(p.score_practica);
          if (isNaN(pr) || pr < 0 || pr > 20) return true;
        }
        return false;
      }
      if (effectiveEvaluationMode === "pre_post") {
        if (p.score_pre !== "" && p.score_pre != null) {
          const pre = Number(p.score_pre);
          if (isNaN(pre) || pre < 0 || pre > 20) return true;
        }
        if (p.score_post !== "" && p.score_post != null) {
          const post = Number(p.score_post);
          if (isNaN(post) || post < 0 || post > 20) return true;
        }
        return false;
      }
      if (p.score === "" || p.score == null) return false;
      const num = Number(p.score);
      return isNaN(num) || num < 0 || num > 20;
    },
    [effectiveEvaluationMode],
  );

  const isPassing = (scoreVal: string | number) => {
    if (scoreVal === "" || scoreVal === null || scoreVal === undefined) return false;
    const num = Number(scoreVal);
    if (isNaN(num) || num < 0 || num > 20) return false;
    return isParticipationOnly ? true : num >= passingGrade;
  };

  const isFailing = (scoreVal: string | number) => {
    if (scoreVal === "" || scoreVal === null || scoreVal === undefined) return false;
    const num = Number(scoreVal);
    if (isNaN(num) || num < 0 || num > 20) return false;
    return isParticipationOnly ? false : num < passingGrade;
  };

  const aprobadosCount = participants.filter(checkIsParticipantApproved).length;
  const reprobadosCount = participants.filter(checkIsParticipantFailed).length;

  // Grade count based on valid participants with name & cedula
  const sinNotaCount = validParticipants.filter(checkHasMissingScore).length;

  const filledParticipants = participants.filter((p) => {
    if (effectiveEvaluationMode === "teoria_practica") {
      return (
        p.nombre_apellido.trim() ||
        p.cedula.trim() ||
        (p.score_teorica !== "" && p.score_teorica != null) ||
        (p.score_practica !== "" && p.score_practica != null)
      );
    }
    if (effectiveEvaluationMode === "pre_post") {
      return (
        p.nombre_apellido.trim() ||
        p.cedula.trim() ||
        (p.score_pre !== "" && p.score_pre != null) ||
        (p.score_post !== "" && p.score_post != null)
      );
    }
    return (
      p.nombre_apellido.trim() ||
      p.cedula.trim() ||
      (p.score !== "" && p.score !== null && p.score !== undefined)
    );
  });
  const hasIncompleteRows = filledParticipants.some(
    (p) => !p.nombre_apellido.trim() || !p.cedula.trim()
  );

  // Check for scores out of 0-20 scale
  const hasInvalidScoreRange = validParticipants.some(checkHasInvalidScore);

  // Check which sessions are missing required attachments (hoja_calificacion is optional)
  const sessionsMissingAttachments = useMemo(() => {
    return selectableSessionsList.filter((n) => {
      const stats = getSessionStats(n);
      const hasAsist = stats.asist > 0;
      const hasFotos = stats.fotos > 0;
      return !hasAsist || !hasFotos;
    });
  }, [selectableSessionsList, getSessionStats]);

  const hasCompletedAllSessions = sessionsMissingAttachments.length === 0;

  // Active session prerequisites helpers for finalizing
  const currentSessionStats = getSessionStats(selectedSession);
  const hasCurrentSessionAttendance = currentSessionStats.asist > 0;
  const hasCurrentSessionGradeSheet = currentSessionStats.calif > 0;
  const hasCurrentSessionPhotos = currentSessionStats.fotos > 0;
  const isCurrentSessionAttachmentsComplete =
    hasCurrentSessionAttendance && hasCurrentSessionPhotos;

  // All-sessions helpers (kept for global executive overview)
  const hasCompletedAttendance =
    selectableSessionsList.length > 0 &&
    selectableSessionsList.every((n) => getSessionStats(n).asist > 0);
  const hasCompletedPhotos =
    selectableSessionsList.length > 0 &&
    selectableSessionsList.every((n) => getSessionStats(n).fotos > 0);
  const hasCompletedParticipants =
    hasValidParticipants &&
    sinNotaCount === 0 &&
    !hasIncompleteRows &&
    !hasInvalidScoreRange;

  const canFinalize =
    hasAcknowledged &&
    isCurrentSessionAttachmentsComplete &&
    hasCompletedParticipants;

  // Step completion status for indicators (reflects active session)
  const completedSteps: Partial<Record<WizardStepId, boolean>> = {
    asistencia: hasCurrentSessionAttendance,
    calificacion: hasCurrentSessionGradeSheet,
    participantes: hasCompletedParticipants,
    evidencias: hasCurrentSessionPhotos,
    envio: isFinal,
  };

  const currentStepIndex = steps.findIndex((s) => s.id === activeStep);
  const nextStep = steps[currentStepIndex + 1]?.id;
  const prevStep = steps[currentStepIndex - 1]?.id;

  const buildMappedParticipants = useCallback(
    (list: Participant[]) => {
      return list.map((p) => {
        let qualScore = 0;
        let computedPromedio: number | null = null;

        if (effectiveEvaluationMode === "teoria_practica") {
          const t = p.score_teorica !== "" && p.score_teorica != null ? Number(p.score_teorica) : null;
          const pr = p.score_practica !== "" && p.score_practica != null ? Number(p.score_practica) : null;
          if (t != null && pr != null && !isNaN(t) && !isNaN(pr)) {
            computedPromedio = Math.round(((t + pr) / 2) * 100) / 100;
            qualScore = computedPromedio;
          } else if (p.score !== "" && p.score != null && !isNaN(Number(p.score))) {
            qualScore = Number(p.score);
          }
          return {
            nombre_apellido: toTitleCase(p.nombre_apellido.trim()),
            cedula: p.cedula.trim(),
            score: qualScore,
            score_pre: null,
            score_post: null,
            score_teorica: t != null && !isNaN(t) ? t : null,
            score_practica: pr != null && !isNaN(pr) ? pr : null,
            score_promedio:
              p.score_promedio !== "" && p.score_promedio != null && !isNaN(Number(p.score_promedio))
                ? Number(p.score_promedio)
                : computedPromedio,
            tipo_evaluacion: "teoria_practica" as const,
          };
        }

        if (effectiveEvaluationMode === "pre_post") {
          const pre = p.score_pre !== "" && p.score_pre != null ? Number(p.score_pre) : null;
          const post = p.score_post !== "" && p.score_post != null ? Number(p.score_post) : null;
          if (post != null && !isNaN(post) && (post > 0 || pre == null)) {
            qualScore = post;
          } else if (pre != null && !isNaN(pre)) {
            qualScore = pre;
          } else if (p.score !== "" && p.score != null && !isNaN(Number(p.score))) {
            qualScore = Number(p.score);
          }
          if (pre != null && post != null && !isNaN(pre) && !isNaN(post) && (pre > 0 || post > 0)) {
            computedPromedio = Math.round(((pre + post) / 2) * 100) / 100;
          }
          return {
            nombre_apellido: toTitleCase(p.nombre_apellido.trim()),
            cedula: p.cedula.trim(),
            score: qualScore,
            score_pre: pre != null && !isNaN(pre) ? pre : null,
            score_post: post != null && !isNaN(post) ? post : null,
            score_teorica: null,
            score_practica: null,
            score_promedio:
              p.score_promedio !== "" && p.score_promedio != null && !isNaN(Number(p.score_promedio))
                ? Number(p.score_promedio)
                : computedPromedio,
            tipo_evaluacion: "pre_post" as const,
          };
        }

        qualScore = p.score !== "" && p.score != null && !isNaN(Number(p.score)) ? Number(p.score) : 0;
        return {
          nombre_apellido: toTitleCase(p.nombre_apellido.trim()),
          cedula: p.cedula.trim(),
          score: qualScore,
          score_pre: null,
          score_post: null,
          score_teorica: null,
          score_practica: null,
          score_promedio: null,
          tipo_evaluacion: "standard" as const,
        };
      });
    },
    [effectiveEvaluationMode],
  );

  const autoSaveDraftOnStepLeave = useCallback(async () => {
    if (isFinal || !isDirtyRef.current || autoSavingRef.current) return;
    const toSave = participants.filter((p) => p.nombre_apellido.trim() && p.cedula.trim());
    if (toSave.length === 0) return;

    autoSavingRef.current = true;
    const mapped = buildMappedParticipants(toSave);
    setParticipantsBySession((prev) => ({
      ...prev,
      [selectedSession]: participants,
    }));

    try {
      if (!navigator.onLine) {
        await enqueueOp(
          "saveParticipants",
          `osi_${osiId}_ses_${selectedSession}_participants`,
          {
            osiId,
            facilitadorId,
            nroSesion: selectedSession,
            participants: mapped,
            status: "draft",
            acknowledged: false,
          },
        );
        setPendingSync(true);
        clearLocalDraft();
      } else {
        const res = await saveParticipants(
          osiId,
          facilitadorId,
          mapped,
          "draft",
          false,
          undefined,
          selectedSession,
        );
        if (res.success) {
          clearLocalDraft();
        }
      }
    } catch (err) {
      console.warn("[ParticipantForm] Background draft auto-save failed:", err);
    } finally {
      autoSavingRef.current = false;
    }
  }, [
    isFinal,
    participants,
    buildMappedParticipants,
    selectedSession,
    osiId,
    facilitadorId,
    clearLocalDraft,
  ]);

  const goToStep = (stepId: WizardStepId) => {
    if (activeStep === "participantes" && stepId !== "participantes") {
      void autoSaveDraftOnStepLeave();
    }
    setActiveStep(stepId);
    window.scrollTo({ top: 120, behavior: "smooth" });
  };

  const activeStepRef = useRef(activeStep);
  activeStepRef.current = activeStep;

  // Helper to ensure target wizard step is mounted before driver.js queries and focuses the element
  const getStepTarget = useCallback(
    (targetWizardStep: WizardStepId, selector: string) => () => {
      if (activeStepRef.current !== targetWizardStep) {
        flushSync(() => {
          setActiveStep(targetWizardStep);
          activeStepRef.current = targetWizardStep;
        });
      }
      return (
        document.querySelector(selector) ||
        document.getElementById("tour-stepper") ||
        document.body
      );
    },
    []
  );

  const getStepHeaderTarget = useCallback(
    (stepId: WizardStepId) => () => {
      // Find desktop or mobile header button that is visible
      const desktop = document.getElementById(`tour-step-${stepId}`);
      if (desktop && desktop.offsetParent !== null) return desktop;
      const mobile = document.getElementById(`tour-step-mobile-${stepId}`);
      if (mobile && mobile.offsetParent !== null) return mobile;
      return desktop || mobile || document.getElementById("tour-stepper") || document.body;
    },
    []
  );

  // Interactive Guided Tour definition
  const tourSteps = useMemo<DriveStep[]>(() => {
    const list: DriveStep[] = [
      {
        element: () => document.getElementById("tour-stepper") || document.body,
        popover: {
          title: "Flujo Guiado Paso a Paso",
          description:
            "Este flujo guiado te acompaña en orden secuencial para registrar y finalizar tu capacitación. Puedes guardar tu avance en cualquier momento con 'Guardar borrador' sin perder ningún dato.",
        },
      },
    ];

    list.push(
      {
        element: getStepHeaderTarget("asistencia"),
        popover: {
          title: "Paso 1: Lista de Asistencia Física",
          description:
            "En esta sección debes cargar la lista de asistencia en papel firmada por los participantes durante la capacitación.",
        },
      },
      {
        element: getStepTarget("asistencia", "#tour-upload-section"),
        popover: {
          title: "Cargar Archivo de Asistencia",
          description:
            "Sube fotos nítidas o un archivo PDF de la lista firmada. Asegúrate de que las firmas, nombres y cédulas sean perfectamente legibles.",
        },
      },
      {
        element: getStepTarget("asistencia", "#tour-scan-button"),
        popover: {
          title: "¡Escanear con OCR Inteligente!",
          description:
            "¡Ahorra tiempo de digitación! Presiona este botón para que el sistema escanee la foto de la lista de asistencia y extraiga automáticamente los nombres y cédulas directamente a la nómina de participantes.",
        },
      },
      {
        element: getStepHeaderTarget("calificacion"),
        popover: {
          title: "Paso 2: Hoja de Calificación Física (Opcional)",
          description:
            "Si dispones de la hoja de calificaciones física con las notas y firmas del facilitador y participantes, puedes adjuntarla aquí. Este paso es opcional.",
        },
      },
      {
        element: getStepTarget("calificacion", "#tour-calificacion-upload"),
        popover: {
          title: "Cargar Hoja de Calificación (Opcional)",
          description:
            "Sube un archivo PDF o imagen nítida de la planilla de notas física si cuentas con ella, o continúa directamente al siguiente paso.",
        },
      },
      {
        element: getStepHeaderTarget("participantes"),
        popover: {
          title: "Paso 3: Participantes y Calificaciones",
          description:
            "Aquí revisas la nómina de participantes, corriges datos si es necesario y asignas las calificaciones de cada participante.",
        },
      },
      {
        element: getStepTarget("participantes", "#tour-participant-actions"),
        popover: {
          title: "Acciones de Participantes",
          description:
            "Puedes usar 'Escanear OCR' para procesar otra hoja de asistencia, o 'Agregar Fila' para añadir participantes manualmente si faltó alguno.",
        },
      },
      {
        element: getStepTarget("participantes", "#tour-participant-list"),
        popover: {
          title: "Validación y Calificaciones (Escala 0 a 20)",
          description:
            "Verifica que el nombre y cédula sean correctos e ingresa la nota (0 a 20). El sistema te indicará en tiempo real si el participante aprueba (según la nota mínima del curso) o reprueba para la emisión de su certificado.",
        },
      },
      {
        element: getStepHeaderTarget("evidencias"),
        popover: {
          title: "Paso 4: Registro Fotográfico",
          description:
            "Respaldo visual obligatorio de la realización del curso para los departamentos de Calidad y Capacitación.",
        },
      },
      {
        element: getStepTarget("evidencias", "#tour-evidencias-section"),
        popover: {
          title: "Fotos de la Actividad (Obligatorio)",
          description:
            "Adjunta al menos una foto clara de la sesión presencial o virtual (participantes, facilitador impartiendo el tema, o dinámicas). Sin al menos 1 foto, el sistema no permitirá enviar el servicio.",
        },
      },
      {
        element: getStepHeaderTarget("envio"),
        popover: {
          title: "Paso 5: Revisión y Envío Final",
          description:
            "Consolidación final de todos los soportes y remisión oficial del servicio.",
        },
      },
      {
        element: getStepTarget("envio", "#tour-summary-card"),
        popover: {
          title: "Resumen del Servicio",
          description:
            "Verifica el resumen: cantidad de participantes registrados, total de aprobados, lista de asistencia y fotos adjuntas.",
        },
      },
      {
        element: getStepTarget("envio", "#tour-disclaimer"),
        popover: {
          title: "Declaración Jurada de Veracidad",
          description:
            "Lee atentamente la declaración legal y marca obligatoriamente esta casilla para certificar la veracidad de la información y la asistencia real de los participantes.",
        },
      },
      {
        element: getStepTarget("envio", "#tour-submission-actions"),
        popover: {
          title: "Guardar Borrador y Envío a Capacitación",
          description:
            "Usa 'Guardar borrador' si deseas guardar tu progreso para continuar después. Cuando todo esté completo y verificado, haz clic en 'Finalizar y Enviar a Capacitación'.",
        },
      }
    );

    return list;
  }, [getStepHeaderTarget, getStepTarget]);

  const startTour = useCallback(() => {
    const driverInstance = driver({
      steps: tourSteps,
      showProgress: true,
      allowClose: true,
      smoothScroll: true,
      stagePadding: 8,
      stageRadius: 12,
      nextBtnText: "Siguiente",
      prevBtnText: "Anterior",
      doneBtnText: "¡Listo!",
      onDestroyed: () => {
        localStorage.setItem(OSI_TOUR_KEY, "completed");
      },
    });
    driverInstance.drive();
  }, [tourSteps]);

  useEffect(() => {
    const completed = localStorage.getItem(OSI_TOUR_KEY);
    if (!completed) {
      // Mark as seen immediately so it never auto-triggers again on reloads or tab switches
      localStorage.setItem(OSI_TOUR_KEY, "completed");
      const timer = setTimeout(() => {
        startTour();
      }, 700);
      return () => clearTimeout(timer);
    }
  }, [startTour]);

  const addParticipant = () => {
    setParticipants([
      ...participants,
      {
        nombre_apellido: "",
        cedula: "",
        score: "",
        score_pre: "",
        score_post: "",
        score_teorica: "",
        score_practica: "",
        score_promedio: "",
        tipo_evaluacion: effectiveEvaluationMode,
        nationality: "venezolano",
      },
    ]);
    setSuccess(null);
  };

  const removeParticipant = (index: number) => {
    const newParticipants = [...participants];
    newParticipants.splice(index, 1);
    setParticipants(newParticipants);
    persistLocalDraft(newParticipants);
    setSuccess(null);
  };

  const handleClearAll = () => {
    setParticipants([
      {
        nombre_apellido: "",
        cedula: "",
        score: "",
        score_pre: "",
        score_post: "",
        score_teorica: "",
        score_practica: "",
        score_promedio: "",
        tipo_evaluacion: effectiveEvaluationMode,
        nationality: "venezolano",
      },
    ]);
    setSuccess(null);
    setError(null);
    setUploadStatus(null);
    setShowClearConfirm(false);
  };

  const updateParticipant = (index: number, field: keyof Participant, value: string) => {
    const newParticipants = [...participants];
    const updated = { ...newParticipants[index], [field]: value };

    if (effectiveEvaluationMode === "teoria_practica") {
      const t = field === "score_teorica" ? value : updated.score_teorica;
      const pr = field === "score_practica" ? value : updated.score_practica;
      const numT = t !== "" && t !== null && t !== undefined ? Number(t) : null;
      const numP = pr !== "" && pr !== null && pr !== undefined ? Number(pr) : null;
      if (numT !== null && numP !== null && !isNaN(numT) && !isNaN(numP)) {
        const avg = Math.round(((numT + numP) / 2) * 100) / 100;
        updated.score_promedio = avg;
        updated.score = avg;
      } else {
        updated.score_promedio = "";
        updated.score = "";
      }
      updated.tipo_evaluacion = "teoria_practica";
    } else if (effectiveEvaluationMode === "pre_post") {
      const pre = field === "score_pre" ? value : updated.score_pre;
      const post = field === "score_post" ? value : updated.score_post;
      const numPre = pre !== "" && pre !== null && pre !== undefined ? Number(pre) : null;
      const numPost = post !== "" && post !== null && post !== undefined ? Number(post) : null;
      if (numPost !== null && !isNaN(numPost) && (numPost > 0 || numPre === null || numPre === 0)) {
        updated.score = numPost;
      } else if (numPre !== null && !isNaN(numPre) && numPre > 0) {
        updated.score = numPre;
      } else if (numPost !== null && !isNaN(numPost)) {
        updated.score = numPost;
      } else {
        updated.score = "";
      }
      if (
        numPre !== null &&
        numPost !== null &&
        !isNaN(numPre) &&
        !isNaN(numPost) &&
        pre !== "" &&
        post !== "" &&
        (numPre > 0 || numPost > 0)
      ) {
        const avg = Math.round(((numPre + numPost) / 2) * 100) / 100;
        updated.score_promedio = avg;
      } else {
        updated.score_promedio = "";
      }
      updated.tipo_evaluacion = "pre_post";
    } else {
      updated.tipo_evaluacion = "standard";
    }

    newParticipants[index] = updated;
    setParticipants(newParticipants);
    persistLocalDraft(newParticipants);
    setSuccess(null);
    setError(null);
  };

  const handleSave = async (status: "draft" | "final" = "draft") => {
    if (status === "final") {
      const stats = getSessionStats(selectedSession);
      const hasSessionAsist = stats.asist > 0;
      const hasSessionFotos = stats.fotos > 0;

      if (!hasSessionAsist) {
        setError(`Debes cargar la foto o archivo de la lista de asistencia física firmada para la Sesión ${selectedSession}.`);
        goToStep("asistencia");
        return;
      }

      if (!hasCompletedParticipants) {
        if (!hasValidParticipants) {
          setError("Debes registrar al menos un participante con nombre y cédula.");
        } else if (hasIncompleteRows) {
          setError("Por favor completa el nombre y cédula de todos los participantes ingresados.");
        } else if (hasInvalidScoreRange) {
          setError("Todas las calificaciones deben ser números válidos entre 0 y 20.");
        } else if (effectiveEvaluationMode === "teoria_practica") {
          setError("Todos los participantes deben tener calificación teórica y práctica asignadas (0 a 20).");
        } else if (effectiveEvaluationMode === "pre_post") {
          setError("Todos los participantes deben tener calificación de pre y post evaluación asignadas (0 a 20).");
        } else {
          setError("Todos los participantes deben tener su calificación asignada (escala de 0 a 20).");
        }
        goToStep("participantes");
        return;
      }

      if (!hasSessionFotos) {
        setError(`Debes adjuntar al menos una foto de la actividad como soporte de ejecución para la Sesión ${selectedSession}.`);
        goToStep("evidencias");
        return;
      }

      if (!hasAcknowledged) {
        setError("Debes confirmar la declaración para finalizar el envío.");
        goToStep("envio");
        disclaimerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }

    setSaving(true);
    setError(null);
    setSuccess(null);

    const participantsToSave =
      status === "draft"
        ? participants.filter((p) => p.nombre_apellido.trim() && p.cedula.trim())
        : participants;

    const mappedParticipants = buildMappedParticipants(participantsToSave);

    setParticipantsBySession((prev) => ({
      ...prev,
      [selectedSession]: participants,
    }));

    if (!navigator.onLine) {
      try {
        await enqueueOp(
          "saveParticipants",
          `osi_${osiId}_ses_${selectedSession}_participants`,
          {
            osiId,
            facilitadorId,
            nroSesion: selectedSession,
            participants: mappedParticipants,
            status,
            acknowledged: status === "final" ? hasAcknowledged : false,
            disclaimerText: status === "final" ? DISCLAIMER_TEXT : undefined,
          },
        );
        setPendingSync(true);
        clearLocalDraft();
        if (status === "final") {
          setIsFinal(true);
          setFinalizedSessions((prev) => new Set(prev).add(selectedSession));
        }
        setSuccess(
          status === "final"
            ? (selectableSessionsList.length > 1
                ? `Sesión ${selectedSession} finalizada — pendiente de sincronización`
                : "Listado finalizado — pendiente de sincronización")
            : "Guardado — pendiente de sincronización",
        );
      } catch (err) {
        setError("Error al guardar offline: " + (err as Error).message);
      }
      setSaving(false);
      return;
    }

    const result = await saveParticipants(
      osiId,
      facilitadorId,
      mappedParticipants,
      status,
      status === "final" ? hasAcknowledged : false,
      status === "final" ? DISCLAIMER_TEXT : undefined,
      selectedSession
    );

    if (result.success) {
      clearLocalDraft();
      if (status === "final") {
        setIsFinal(true);
        setFinalizedSessions((prev) => new Set(prev).add(selectedSession));
      }
      const remainingPending = selectableSessionsList.filter(
        (n) => n !== selectedSession && !finalizedSessions.has(n)
      );
      setSuccess(
        status === "final"
          ? (sessionCount > 1
              ? `¡Sesión ${selectedSession} finalizada y enviada con éxito!`
              : "¡Listado finalizado y enviado exitosamente a Capacitación!")
          : "Guardado correctamente",
      );
    } else {
      setError(result.error || "Error al guardar el listado");
    }
    setSaving(false);
  };

  const handleVerificationComplete = (
    index: number,
    result: ParticipantVerificationResult
  ) => {
    const newParticipants = [...participants];
    const currentName = (newParticipants[index].nombre_apellido || "").trim();
    const updatedName =
      !currentName && result.seniatName
        ? toTitleCase(result.seniatName)
        : newParticipants[index].nombre_apellido;

    newParticipants[index] = {
      ...newParticipants[index],
      nombre_apellido: updatedName,
      seniatVerification: result,
    };
    setParticipants(newParticipants);
    setActiveVerificationIndex(null);
  };

  const handleFileReadyToScan = (file: File, attachment: OSIAttachment) => {
    setScanError(null);
    setUploadStatus(null);
    setSelectedPortalFile(file);
    setIsScannerOpen(true);
  };

  const handleSelectAttachment = async (attachment: OSIAttachment) => {
    setIsScanningAttachment(true);
    setScanError(null);
    try {
      if (!attachment.publicUrl) throw new Error("Public URL missing");
      const response = await fetch(attachment.publicUrl);
      if (!response.ok) throw new Error(`Failed to fetch file: ${response.status}`);
      const blob = await response.blob();
      const file = new File([blob], attachment.file_name, { type: attachment.file_type });

      setSelectedPortalFile(file);
      setIsScannerOpen(true);
    } catch (e) {
      console.error("[handleSelectAttachment] Error:", e);
      setScanError("Error al cargar el archivo para escanear. Intenta usar el botón 'Escanear' manualmente.");
    } finally {
      setIsScanningAttachment(false);
    }
  };

  const handleAddScannedParticipants = (scanned: CertificateParticipant[]) => {
    const mapped: Participant[] = scanned.map((p) => {
      const sc = p.score != null && String(p.score).trim() !== "" ? String(p.score) : "";
      return {
        nombre_apellido: toTitleCase(p.name),
        cedula: p.idNumber,
        score: sc,
        score_pre: p.score_pre != null ? String(p.score_pre) : "",
        score_post: p.score_post != null ? String(p.score_post) : "",
        score_teorica: p.score_teorica != null ? String(p.score_teorica) : "",
        score_practica: p.score_practica != null ? String(p.score_practica) : "",
        score_promedio: p.score_promedio != null ? String(p.score_promedio) : "",
        tipo_evaluacion: effectiveEvaluationMode,
        nationality: p.nationality || "venezolano",
        seniatVerification: p.seniatVerification,
      };
    });

    const nextList = hasOnlyEmptyRow ? mapped : [...participants, ...mapped];
    setParticipants(nextList);
    persistLocalDraft(nextList);
    setSelectedPortalFile(null);
    setSuccess(null);
    setUploadStatus(mapped.length > 0 ? `✅ ${mapped.length} participante(s) extraídos correctamente con OCR` : null);
    goToStep("participantes");
  };

  return (
    <div className="space-y-6 pb-28 md:pb-24">
      {/* ─── 1. TOP INTERACTIVE STEPPER ─── */}
      <div id="tour-stepper">
        <OSIWorkflowStepper
          currentStepId={activeStep}
          onStepSelect={goToStep}
          isFinal={isFinal}
          completedSteps={completedSteps}
          onStartTour={startTour}
        />
      </div>

      {/* Save Progress Reminder Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-sky-50/70 border border-sky-200/80 text-xs text-slate-700 shadow-2xs">
        <div className="flex items-center gap-2.5">
          <Save className="w-4 h-4 text-sky-600 shrink-0" />
          <span>
            <strong>Progreso flexible:</strong> Puedes guardar tus avances en cualquier momento usando el botón <strong className="text-slate-900">&ldquo;Guardar borrador&rdquo;</strong> y retomar la carga cuando lo desees sin perder datos.
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => handleSave("draft")}
          disabled={saving}
          className="h-8 px-3 text-xs bg-white text-slate-700 border-slate-300 hover:bg-slate-50 font-semibold shrink-0 cursor-pointer self-end sm:self-auto shadow-2xs"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Save className="w-3.5 h-3.5 mr-1.5 text-sky-600" />}
          Guardar borrador
        </Button>
      </div>

      {/* Global Alerts / Messages */}
      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 text-red-800 text-xs sm:text-sm">
          <AlertCircle className="w-5 h-5 shrink-0 text-red-600 mt-0.5" />
          <div className="flex-1">
            <p className="font-bold">Atención requerida</p>
            <p className="text-red-700 mt-0.5">{error}</p>
          </div>
          <button onClick={() => setError(null)} className="shrink-0 text-red-500 hover:text-red-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {success && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3 text-emerald-900 text-xs sm:text-sm">
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600 mt-0.5" />
          <div className="flex-1">
            <p className="font-bold">Operación Exitosa</p>
            <p className="text-emerald-800 mt-0.5">{success}</p>
          </div>
          <button onClick={() => setSuccess(null)} className="shrink-0 text-emerald-600 hover:text-emerald-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Finalized Service Notice Banner */}
      {isFinal && (
        <div className="p-4 sm:p-5 bg-gradient-to-r from-emerald-50 via-emerald-50/80 to-teal-50/60 border border-emerald-200/90 rounded-2xl flex items-start gap-3.5 text-emerald-950 shadow-2xs">
          <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-200">
            <CheckCheck className="w-5 h-5" />
          </div>
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="text-sm font-bold text-emerald-950">
                Servicio Finalizado y Enviado
              </h4>
              <span className="text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full border border-emerald-200">
                Solo Lectura
              </span>
            </div>
            <p className="text-xs text-emerald-800 leading-relaxed">
              Los datos de participantes, calificaciones y soportes físicos/fotográficos fueron formalmente enviados a Capacitación. Por integridad del registro oficial, este servicio se encuentra bloqueado para edición y eliminación de archivos.
            </p>
          </div>
        </div>
      )}

      {/* ─── 2. ACTIVE STEP CONTAINER ─── */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden transition-all">
        {/* STEP 1: LISTA DE ASISTENCIA & OCR */}
        {activeStep === "asistencia" && (
          <div className="p-4 sm:p-6 space-y-6">
            {/* Step Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex items-center justify-center w-6 h-6 rounded-full bg-sky-600 text-white text-xs font-bold">
                    1
                  </span>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">
                    Cargar Lista de Asistencia Firmada
                  </h2>
                  <span className="text-[10px] font-bold uppercase text-red-600 bg-red-50 px-2 py-0.5 rounded border border-red-100">
                    Requerido
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-600">
                  Sube fotos legibles o el PDF de la lista física firmada por los participantes.
                </p>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsScannerOpen(true)}
                className="h-10 text-sky-700 bg-sky-50 border-sky-200 hover:bg-sky-100 font-bold self-start sm:self-auto cursor-pointer"
                id="tour-scan-button"
              >
                <Camera className="w-4 h-4 mr-1.5 text-sky-600" />
                <span>Escanear con OCR</span>
              </Button>
            </div>

            {/* Session Indicator & Selector */}
            {renderSessionHeader("la lista de asistencia")}

            {/* Upload Area */}
            <div id="tour-upload-section">
              <AttachmentUploadSection
                osiId={osiId}
                facilitadorId={facilitadorId}
                category="lista_asistencia"
                nroSesion={selectedSession}
                sessionDate={sessionsInfo?.find((s) => s.nro_sesion === selectedSession)?.fecha}
                title="Lista de Asistencia Física"
                description="Formatos JPG, PNG o PDF."
                badge="Requerido"
                badgeColor="red"
                onAttachmentCountChange={refreshAttachmentCounts}
                onScanAttachment={handleSelectAttachment}
                onFileReadyToScan={handleFileReadyToScan}
                onStatusChange={setUploadStatus}
                showScanButton={true}
                tourId="tour-upload-button"
                disabled={false}
                isFinal={isFinal}
              />
            </div>

            {uploadStatus && (
              <div
                className={`flex items-center gap-2 text-xs px-3.5 py-2.5 rounded-xl border ${uploadStatus.startsWith("✅")
                  ? "text-emerald-800 bg-emerald-50 border-emerald-200"
                  : uploadStatus.startsWith("❌") || uploadStatus.toLowerCase().includes("error")
                    ? "text-red-800 bg-red-50 border-red-200"
                    : "text-sky-800 bg-sky-50 border-sky-200"
                  }`}
              >
                {uploadStatus.startsWith("✅") ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                ) : uploadStatus.startsWith("❌") || uploadStatus.toLowerCase().includes("error") ? (
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                ) : (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0 text-sky-600" />
                )}
                <span className="flex-1 font-medium">{uploadStatus}</span>
                <button onClick={() => setUploadStatus(null)} className="shrink-0 text-slate-400 hover:text-slate-600">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Bottom step navigation callout */}
            <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-500">
                {attendanceCount > 0 ? (
                  <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" /> {attendanceCount} lista(s) física(s) cargada(s).
                  </span>
                ) : (
                  <span className="text-slate-500">
                    💡 Sube la lista física para habilitar el escaneo automático.
                  </span>
                )}
              </div>

              <Button
                type="button"
                onClick={() => goToStep("calificacion")}
                className="w-full sm:w-auto h-11 px-6 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-xs cursor-pointer"
              >
                <span>Continuar a Hoja de Calificación</span>
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP: HOJA DE CALIFICACION FISICA */}
        {activeStep === "calificacion" && (
          <div className="p-4 sm:p-6 space-y-6">
            {/* Step Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex items-center justify-center w-6 h-6 rounded-full bg-sky-600 text-white text-xs font-bold">
                    2
                  </span>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">
                    Cargar Hoja de Calificación Física
                  </h2>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                      hasDigitalEvaluation
                        ? "text-teal-700 bg-teal-50 border-teal-200"
                        : "text-sky-700 bg-sky-50 border-sky-200"
                    }`}
                  >
                    {hasDigitalEvaluation ? "Opcional (Digital Activo)" : "Opcional"}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-600">
                  Si cuentas con ella, sube foto legible o escaneo en PDF de la hoja de notas física y firmas de evaluación. Si no dispones de este soporte, puedes continuar al siguiente paso.
                </p>
              </div>
            </div>

            {hasDigitalEvaluation && (
              <div className="p-4 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-sm text-teal-950">
                  <Sparkles className="w-4 h-4 text-teal-600" />
                  <span>Evaluación Digital en Aula Habilitada</span>
                </div>
                <p className="text-xs text-teal-800 leading-relaxed">
                  Este servicio cuenta con evaluación digital interactiva vía QR y Kiosk en el aula.
                  Las calificaciones de los participantes se integran automáticamente en la nómina.
                  {digitalSubmissionsCount > 0 ? (
                    <strong className="block mt-1 text-teal-950">
                      Ya se han registrado {digitalSubmissionsCount} evaluación(es) digital(es). No es obligatorio cargar una hoja física de examen.
                    </strong>
                  ) : (
                    <span className="block mt-1 text-teal-800">
                      Una vez que los alumnos completen su evaluación digital, este adjunto en papel no será obligatorio.
                    </span>
                  )}
                </p>
              </div>
            )}

            {/* Session Indicator & Selector */}
            {renderSessionHeader("la hoja de calificación")}

            {/* Upload Area */}
            <div id="tour-calificacion-upload">
              <AttachmentUploadSection
                osiId={osiId}
                facilitadorId={facilitadorId}
                category="hoja_calificacion"
                nroSesion={selectedSession}
                sessionDate={sessionsInfo?.find((s) => s.nro_sesion === selectedSession)?.fecha}
                title="Hoja de Calificación Física"
                description="Formatos JPG, PNG o PDF con las notas y firmas físicas."
                badge={hasDigitalEvaluation ? "Opcional (Digital)" : "Opcional"}
                badgeColor={hasDigitalEvaluation ? "green" : "blue"}
                onAttachmentCountChange={refreshAttachmentCounts}
                onStatusChange={setUploadStatus}
                tourId="tour-calificacion-button"
                disabled={false}
                isFinal={isFinal}
              />
            </div>

            {uploadStatus && (
              <div
                className={`flex items-center gap-2 text-xs px-3.5 py-2.5 rounded-xl border ${uploadStatus.startsWith("✅")
                  ? "text-emerald-800 bg-emerald-50 border-emerald-200"
                  : uploadStatus.startsWith("❌") || uploadStatus.toLowerCase().includes("error")
                    ? "text-red-800 bg-red-50 border-red-200"
                    : "text-sky-800 bg-sky-50 border-sky-200"
                  }`}
              >
                {uploadStatus.startsWith("✅") ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                ) : uploadStatus.startsWith("❌") || uploadStatus.toLowerCase().includes("error") ? (
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                ) : (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0 text-sky-600" />
                )}
                <span className="flex-1 font-medium">{uploadStatus}</span>
                <button onClick={() => setUploadStatus(null)} className="shrink-0 text-slate-400 hover:text-slate-600">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Bottom step navigation callout */}
            <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-500">
                {gradeSheetCount > 0 ? (
                  <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" /> {gradeSheetCount} hoja(s) de calificación física(s) cargada(s).
                  </span>
                ) : (
                  <span className="text-slate-500 font-medium inline-flex items-center gap-1.5">
                    Paso opcional — si no tienes hoja de calificación física, puedes continuar.
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => goToStep("asistencia")}
                  className="w-1/2 sm:w-auto h-11 px-5 border-slate-300 text-slate-700 font-bold text-xs sm:text-sm rounded-xl cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4 mr-2" />
                  <span>Anterior</span>
                </Button>
                <Button
                  type="button"
                  onClick={() => goToStep("participantes")}
                  className="w-1/2 sm:w-auto h-11 px-6 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-xs cursor-pointer"
                >
                  <span>Continuar a Participantes</span>
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* STEP: PARTICIPANTES Y CALIFICACIONES */}
        {activeStep === "participantes" && (
          <div className="p-4 sm:p-6 space-y-6">
            {/* Session Indicator & Selector */}
            {renderSessionHeader("la lista de participantes")}

            {/* Step Header & Live Metrics Strip */}
            <div className="space-y-4 pb-4 border-b border-slate-100">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="flex items-center justify-center w-6 h-6 rounded-full bg-sky-600 text-white text-xs font-bold">
                      3
                    </span>
                    <h2 className="text-base sm:text-lg font-bold text-slate-900">
                      Registro de Participantes y Notas
                    </h2>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Ingresa los datos de los participantes, valida sus datos y califica (escala de 0 a 20).
                  </p>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap" id="tour-participant-actions">
                  {/* Copy button: allows copying valid participants even when finalized */}
                  {validParticipants.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleCopyParticipants}
                      className="h-10 text-slate-700 bg-white border-slate-300 hover:bg-slate-50 font-bold cursor-pointer"
                      title="Copiar lista de participantes de esta sesión al portapapeles"
                    >
                      <Copy className="w-4 h-4 mr-1.5 text-slate-600" />
                      <span>Copiar lista</span>
                    </Button>
                  )}

                  {!isFinal && (
                    <>
                      {clipboardCount > 0 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handlePasteParticipants}
                          className="h-10 text-emerald-800 bg-emerald-50 border-emerald-300 hover:bg-emerald-100 font-bold cursor-pointer"
                          title={`Pegar ${clipboardCount} participante(s) copiados de otra sesión`}
                        >
                          <ClipboardCheck className="w-4 h-4 mr-1.5 text-emerald-600" />
                          <span>Pegar participantes ({clipboardCount})</span>
                        </Button>
                      )}

                      {hasDigitalEvaluation && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleSyncDigitalEvaluations}
                          disabled={isSyncingEvaluations}
                          className="h-10 text-teal-800 bg-teal-50 border-teal-300 hover:bg-teal-100 font-bold cursor-pointer"
                          title="Cargar automáticamente participantes y notas registradas en las evaluaciones digitales"
                        >
                          {isSyncingEvaluations ? (
                            <Loader2 className="w-4 h-4 mr-1.5 animate-spin text-teal-600" />
                          ) : (
                            <RotateCcw className="w-4 h-4 mr-1.5 text-teal-600" />
                          )}
                          <span>
                            Sincronizar Exámenes
                            {digitalSubmissionsCount > 0 ? ` (${digitalSubmissionsCount})` : ""}
                          </span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setIsScannerOpen(true)}
                        className="h-10 text-sky-700 bg-sky-50 border-sky-200 hover:bg-sky-100 font-bold cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4 mr-1.5 text-sky-600" />
                        <span>Escanear OCR</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={addParticipant}
                        className="h-10 bg-sky-600 hover:bg-sky-700 text-white font-bold cursor-pointer"
                      >
                        <Plus className="w-4 h-4 mr-1.5" />
                        <span>Agregar Fila</span>
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {hasDigitalEvaluation && (
                <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-xs text-teal-900 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-teal-600 shrink-0" />
                    <span>
                      Evaluación Digital activa ({digitalExamTitle || "Examen de Aula"}). Las notas y participantes aparecen aquí automáticamente al enviar su examen.
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleSyncDigitalEvaluations}
                    disabled={isSyncingEvaluations}
                    className="text-xs text-teal-700 hover:text-teal-900 hover:bg-teal-100 font-bold h-7 px-2.5 shrink-0"
                  >
                    {isSyncingEvaluations ? "Sincronizando..." : "Sincronizar ahora"}
                  </Button>
                </div>
              )}

              {/* Real-time KPI Metric Pills */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-left">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Total Registrados
                  </span>
                  <p className="text-lg font-bold text-slate-900 mt-0.5">{participants.length}</p>
                </div>
                <div className="p-3 bg-emerald-50/70 rounded-xl border border-emerald-200 text-left">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">
                    {isParticipationOnly ? "Asistieron" : `Aprobados (≥${passingGrade})`}
                  </span>
                  <p className="text-lg font-bold text-emerald-800 mt-0.5">{aprobadosCount}</p>
                </div>
                {!isParticipationOnly && reprobadosCount > 0 ? (
                  <div className="p-3 bg-red-50/70 rounded-xl border border-red-200 text-left">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-red-700 block">
                      Reprobados (&lt;{passingGrade})
                    </span>
                    <p className="text-lg font-bold text-red-800 mt-0.5">{reprobadosCount}</p>
                  </div>
                ) : (
                  <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200 text-left">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 block">
                      Sin Nota Asignada
                    </span>
                    <p className="text-lg font-bold text-amber-800 mt-0.5">{sinNotaCount}</p>
                  </div>
                )}
                <div className="p-3 bg-sky-50/70 rounded-xl border border-sky-200 text-left">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-sky-700 block">
                    Cédulas Válidas
                  </span>
                  <p className="text-lg font-bold text-sky-800 mt-0.5">{validCedulasCount}</p>
                </div>
              </div>

              {/* Optional Pre/Post Toggle (hidden if course requires Teoría/Práctica) */}
              {!evaluacionTeoricaPractica && (
                <div className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200/90 rounded-xl">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isPrePostEnabled}
                      onChange={(e) => handleTogglePrePost(e.target.checked)}
                      disabled={isFinal}
                      className="w-4 h-4 text-sky-600 rounded border-slate-300 focus:ring-sky-500 disabled:opacity-50 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-slate-800">
                      Evaluación diagnóstica (Pre y Post)
                    </span>
                  </label>
                  <span className="text-[11px] text-slate-500 hidden sm:inline">
                    {isPrePostEnabled
                      ? "2 notas: Pre (diagnóstico) y Post (aprobatoria)"
                      : "1 nota final estándar"}
                  </span>
                </div>
              )}
            </div>

            {/* Clear All Confirmation Box */}
            {showClearConfirm && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 text-red-900 text-xs sm:text-sm animate-in fade-in duration-150">
                <AlertTriangle className="w-5 h-5 shrink-0 text-red-600 mt-0.5" />
                <div className="flex-1">
                  <p className="font-bold">¿Deseas vaciar la lista de participantes?</p>
                  <p className="text-red-700 text-xs mt-0.5">
                    Se borrarán todos los registros de la tabla actual. Esta acción no se puede deshacer.
                  </p>
                  <div className="flex gap-2 mt-3">
                    <Button
                      size="sm"
                      onClick={handleClearAll}
                      className="bg-red-600 hover:bg-red-700 text-white font-bold text-xs"
                    >
                      Sí, vaciar lista
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setShowClearConfirm(false)}
                      className="text-xs"
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Participant Cards / Rows */}
            <div className="space-y-3" id="tour-participant-list">
              {participants.map((p, index) => {
                const isApproved = checkIsParticipantApproved(p);

                return (
                  <div
                    key={index}
                    className="p-3.5 sm:p-4 bg-slate-50/80 rounded-xl border border-slate-200/80 hover:border-sky-300 hover:bg-white transition-all space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-bold bg-white text-slate-700 border border-slate-200 shadow-2xs">
                        #{index + 1}
                      </span>

                      {/* Status / score pills based on evaluation mode */}
                      {effectiveEvaluationMode === "teoria_practica" && p.score_promedio !== "" && p.score_promedio != null ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                            Promedio: {p.score_promedio}
                          </span>
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${isApproved
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : "bg-red-50 text-red-800 border-red-200"
                            }`}
                          >
                            {isApproved
                              ? "Aprobado (Certificado + Carnet)"
                              : `Reprobado / Asistencia (<${passingGrade})`}
                          </span>
                        </div>
                      ) : effectiveEvaluationMode === "pre_post" && p.score_post !== "" && p.score_post != null ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {p.score_promedio !== "" && p.score_promedio != null && (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200">
                              Prom. Aprendizaje: {p.score_promedio}
                            </span>
                          )}
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${isApproved
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : "bg-red-50 text-red-800 border-red-200"
                            }`}
                          >
                            {isApproved
                              ? `Aprobado (Post: ${p.score_post}/20)`
                              : `Reprobado (Post: ${p.score_post}/20 - Mín. ${passingGrade})`}
                          </span>
                        </div>
                      ) : effectiveEvaluationMode === "standard" && p.score !== "" && p.score != null ? (
                        <span
                          className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${isApproved
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-red-50 text-red-800 border-red-200"
                          }`}
                        >
                          {isParticipationOnly
                            ? `Nota: ${p.score}/20 (Participación)`
                            : isApproved
                              ? `Aprobado (${p.score}/20)`
                              : `Reprobado (${p.score}/20 - Mín. ${passingGrade})`}
                        </span>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                      {/* 1. Nationality & Cedula input with SENIAT magnifier lookup */}
                      <div className={`${effectiveEvaluationMode === "standard" ? "sm:col-span-5 lg:col-span-4" : "sm:col-span-4 lg:col-span-3"} space-y-1`}>
                        <label className="text-[10px] font-bold uppercase text-slate-400">
                          Cédula de Identidad
                        </label>
                        <div className="flex items-center gap-1.5">
                          <select
                            value={p.nationality || "venezolano"}
                            onChange={(e) => updateParticipant(index, "nationality", e.target.value)}
                            disabled={isFinal}
                            className="w-16 h-10 px-2 border border-slate-200 rounded-lg bg-white text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:bg-slate-50 disabled:text-slate-600 shrink-0"
                          >
                            <option value="venezolano">V-</option>
                            <option value="extranjero">E-</option>
                          </select>
                          <Input
                            value={p.cedula}
                            onChange={(e) => updateParticipant(index, "cedula", e.target.value)}
                            placeholder="12345678"
                            disabled={isFinal}
                            className="bg-white border-slate-200 font-mono text-sm flex-1 disabled:bg-slate-50 disabled:text-slate-700"
                          />
                          <div className="relative shrink-0">
                            <button
                              type="button"
                              onClick={() => setActiveVerificationIndex(index)}
                              disabled={activeVerificationIndex !== null || isFinal || !p.cedula}
                              className="h-10 w-10 flex items-center justify-center rounded-lg text-sky-700 hover:bg-sky-100 transition-colors border border-sky-200 bg-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                              title="Verificar cédula con SENIAT"
                            >
                              <Search className="w-4 h-4" />
                            </button>
                            {activeVerificationIndex === index && (
                              <SeniatVerificationPopover
                                participant={
                                  {
                                    name: p.nombre_apellido,
                                    idNumber: p.cedula,
                                    nationality: p.nationality,
                                  } as ExtractedParticipant
                                }
                                onVerify={(result) => handleVerificationComplete(index, result)}
                                onClose={() => setActiveVerificationIndex(null)}
                                useFixedPosition
                              />
                            )}
                          </div>
                        </div>
                      </div>

                      {/* 2. Name input & SENIAT verification status */}
                      <div className={`${effectiveEvaluationMode === "standard" ? "sm:col-span-7 lg:col-span-5" : "sm:col-span-8 lg:col-span-4"} space-y-1`}>
                        <label className="text-[10px] font-bold uppercase text-slate-400">
                          Nombre y Apellido
                        </label>
                        <Input
                          value={p.nombre_apellido}
                          onChange={(e) => updateParticipant(index, "nombre_apellido", e.target.value)}
                          placeholder="Ej: Carlos Eduardo Pérez"
                          disabled={isFinal}
                          className="bg-white border-slate-200 text-sm font-medium disabled:bg-slate-50 disabled:text-slate-700"
                        />
                        {/* SENIAT verification status */}
                        {p.seniatVerification && (
                          <div className="mt-1">
                            {p.seniatVerification.status === "verified" ? (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!isFinal && p.seniatVerification?.seniatName) {
                                    updateParticipant(index, "nombre_apellido", toTitleCase(p.seniatVerification.seniatName));
                                  }
                                }}
                                disabled={isFinal}
                                title="Clic para aplicar este nombre al campo"
                                className="inline-flex items-center text-[10px] font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100/90 px-2 py-0.5 rounded-md border border-emerald-200 transition-colors cursor-pointer group text-left max-w-full"
                              >
                                <CheckCircle2 className="h-3 w-3 mr-1 text-emerald-600 shrink-0" />
                                <span className="truncate max-w-[200px] sm:max-w-[240px]" title={p.seniatVerification.seniatName}>
                                  {p.seniatVerification.seniatName}
                                </span>
                                <span className="ml-1 text-[9px] text-emerald-600 font-bold opacity-75 group-hover:opacity-100 hidden sm:inline">
                                  • Clic para aplicar
                                </span>
                              </button>
                            ) : (
                              <span className="inline-flex items-center text-[10px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                                <AlertCircle className="h-3 w-3 mr-1" /> No verificado
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 3. Evaluation Mode Score Inputs */}
                      {effectiveEvaluationMode === "teoria_practica" ? (
                        <>
                          <div className="sm:col-span-5 lg:col-span-2 space-y-1">
                            <label className="text-[10px] font-bold uppercase text-slate-400">
                              Teoría (0-20)
                            </label>
                            <Input
                              type="number"
                              min="0"
                              max="20"
                              step="0.5"
                              value={p.score_teorica ?? ""}
                              onChange={(e) => updateParticipant(index, "score_teorica", e.target.value)}
                              placeholder="0-20"
                              disabled={isFinal}
                              className="bg-white text-center font-bold text-sm disabled:bg-slate-50 disabled:text-slate-800"
                            />
                          </div>

                          <div className="sm:col-span-5 lg:col-span-2 space-y-1">
                            <label className="text-[10px] font-bold uppercase text-slate-400">
                              Práctica (0-20)
                            </label>
                            <Input
                              type="number"
                              min="0"
                              max="20"
                              step="0.5"
                              value={p.score_practica ?? ""}
                              onChange={(e) => updateParticipant(index, "score_practica", e.target.value)}
                              placeholder="0-20"
                              disabled={isFinal}
                              className="bg-white text-center font-bold text-sm disabled:bg-slate-50 disabled:text-slate-800"
                            />
                          </div>
                        </>
                      ) : effectiveEvaluationMode === "pre_post" ? (
                        <>
                          <div className="sm:col-span-5 lg:col-span-2 space-y-1">
                            <label className="text-[10px] font-bold uppercase text-slate-400">
                              Pre-Eval (0-20)
                            </label>
                            <Input
                              type="number"
                              min="0"
                              max="20"
                              step="0.5"
                              value={p.score_pre ?? ""}
                              onChange={(e) => updateParticipant(index, "score_pre", e.target.value)}
                              placeholder="0-20"
                              disabled={isFinal}
                              className="bg-white text-center font-bold text-sm disabled:bg-slate-50 disabled:text-slate-800"
                            />
                          </div>

                          <div className="sm:col-span-5 lg:col-span-2 space-y-1">
                            <label className="text-[10px] font-bold uppercase text-slate-400">
                              Post-Eval (0-20)
                            </label>
                            <Input
                              type="number"
                              min="0"
                              max="20"
                              step="0.5"
                              value={p.score_post ?? ""}
                              onChange={(e) => updateParticipant(index, "score_post", e.target.value)}
                              placeholder="0-20"
                              disabled={isFinal}
                              className={`bg-white text-center font-bold text-sm disabled:bg-slate-50 disabled:text-slate-800 ${isApproved ? "text-emerald-700 border-emerald-300" : ""}`}
                            />
                          </div>
                        </>
                      ) : (
                        <div className="sm:col-span-10 lg:col-span-2 space-y-1">
                          <label className="text-[10px] font-bold uppercase text-slate-400">
                            Nota (0-20){!isParticipationOnly ? ` • Mín ${passingGrade}` : ""}
                          </label>
                          <Input
                            type="number"
                            min="0"
                            max="20"
                            step="0.5"
                            value={p.score}
                            onChange={(e) => updateParticipant(index, "score", e.target.value)}
                            placeholder="0-20"
                            disabled={isFinal}
                            className={`bg-white text-center font-bold text-sm disabled:bg-slate-50 disabled:text-slate-800 ${isApproved ? "text-emerald-700 border-emerald-300" : ""}`}
                          />
                        </div>
                      )}

                      {/* 4. Delete Action */}
                      <div className="sm:col-span-2 lg:col-span-1 flex items-center justify-end sm:pt-6 pt-1">
                        {!isFinal && (
                          <button
                            type="button"
                            onClick={() => removeParticipant(index)}
                            disabled={participants.length === 1}
                            className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            title="Eliminar fila"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom Actions and Navigation */}
            <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {!isFinal && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={addParticipant}
                      className="h-10 text-sky-700 bg-sky-50 border-sky-200 hover:bg-sky-100 font-bold cursor-pointer"
                    >
                      <Plus className="w-4 h-4 mr-1.5" />
                      <span>Agregar Otro Participante</span>
                    </Button>
                    {participants.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setShowClearConfirm(true)}
                        className="text-xs text-red-600 hover:text-red-800 font-medium px-2 py-1 cursor-pointer"
                      >
                        Limpiar Todo
                      </button>
                    )}
                  </>
                )}
              </div>

              <Button
                type="button"
                onClick={() => goToStep("evidencias")}
                className="w-full sm:w-auto h-11 px-6 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-xs cursor-pointer"
              >
                <span>Continuar a Fotos y Evidencias</span>
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP: FOTOS Y EVIDENCIAS */}
        {activeStep === "evidencias" && (
          <div className="p-4 sm:p-6 space-y-6">
            <div className="pb-4 border-b border-slate-100 space-y-1">
              <div className="flex items-center gap-2">
                <span className="flex items-center justify-center w-6 h-6 rounded-full bg-sky-600 text-white text-xs font-bold">
                  4
                </span>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Registro Fotográfico
                </h2>
                <span className="text-[10px] font-bold uppercase text-red-600 bg-red-50 px-2 py-0.5 rounded border border-red-100">
                  Requerido
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600">
                Adjunta fotos de la actividad como soporte de ejecución.
              </p>
            </div>

            {/* Session Indicator & Selector */}
            {renderSessionHeader("las fotos y evidencias")}

            <div className="grid grid-cols-1 gap-6" id="tour-evidencias-section">
              <AttachmentUploadSection
                osiId={osiId}
                facilitadorId={facilitadorId}
                category="material_fotografico"
                nroSesion={selectedSession}
                sessionDate={sessionsInfo?.find((s) => s.nro_sesion === selectedSession)?.fecha}
                title="Registro Fotográfico de la Actividad"
                description="Fotos de la sesión, facilitador y participantes"
                badge={photoCount > 0 ? `${photoCount} Cargada(s)` : undefined}
                badgeColor="green"
                accept="image/*"
                imageOnly
                onAttachmentCountChange={refreshAttachmentCounts}
                disabled={false}
                isFinal={isFinal}
              />
            </div>

            {/* Bottom step navigation callout */}
            <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-500">
                {photoCount > 0 ? (
                  <span className="text-emerald-700 font-semibold inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> {photoCount} foto(s) registrada(s).
                  </span>
                ) : (
                  <span className="text-amber-700 font-medium inline-flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                    Debes adjuntar al menos una foto de la actividad para continuar.
                  </span>
                )}
              </div>

              <Button
                type="button"
                onClick={() => goToStep("envio")}
                disabled={photoCount === 0}
                className={`w-full sm:w-auto h-11 px-6 font-bold text-xs sm:text-sm rounded-xl shadow-xs transition-all ${photoCount > 0
                  ? "bg-sky-600 hover:bg-sky-700 text-white cursor-pointer"
                  : "bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed"
                  }`}
              >
                <span>Revisión y Envío Final</span>
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP: RESUMEN, DECLARACION Y ENVIO FINAL */}
        {activeStep === "envio" && (
          <div className="p-4 sm:p-6 space-y-6">
            <div className="pb-4 border-b border-slate-100 space-y-1">
              <div className="flex items-center gap-2">
                <span className="flex items-center justify-center w-6 h-6 rounded-full bg-sky-600 text-white text-xs font-bold">
                  5
                </span>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Resumen Ejecutivo y Declaración de Envío
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-slate-600">
                Revisa los datos consolidados antes de enviar la información al departamento de Capacitación.
              </p>
            </div>

            {/* Executive Summary Card */}
            <div id="tour-summary-card" className="p-5 rounded-2xl bg-gradient-to-br from-slate-50 via-white to-sky-50/30 border border-slate-200 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200/70">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Servicio a Finalizar
                  </span>
                  <h3 className="text-base font-bold text-slate-900">{String(osi?.nombre_empresa || "Empresa")}</h3>
                  <p className="text-xs text-slate-600">{String(osi?.servicio || "Curso de Capacitación")}</p>
                </div>
                <div className="text-right">
                  <span className="text-xs font-bold uppercase px-2.5 py-1 rounded-md bg-sky-100 text-sky-800 border border-sky-200">
                    OSI #{String(osi?.nro_osi || "")}
                  </span>
                </div>
              </div>

              {/* Stats Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-left">
                <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Participantes</span>
                  <p className="text-lg font-bold text-slate-900 mt-0.5">
                    {validParticipants.length}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      ({aprobadosCount} apr.)
                    </span>
                  </p>
                </div>

                <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Lista de Asistencia</span>
                  <p className="text-sm font-bold mt-0.5 flex items-center gap-1.5">
                    {attendanceCount > 0 ? (
                      <span className="text-emerald-700 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" /> {attendanceCount} archivo(s)
                      </span>
                    ) : (
                      <span className="text-amber-700 inline-flex items-center gap-1">
                        <AlertTriangle className="w-4 h-4 text-amber-600" /> Sin lista
                      </span>
                    )}
                  </p>
                </div>

                <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Hoja Calificación (Opcional)</span>
                  <p className="text-sm font-bold mt-0.5 flex items-center gap-1.5">
                    {gradeSheetCount > 0 ? (
                      <span className="text-emerald-700 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" /> {gradeSheetCount} archivo(s)
                      </span>
                    ) : (
                      <span className="text-slate-500 font-medium inline-flex items-center gap-1">
                        Sin adjunto
                      </span>
                    )}
                  </p>
                </div>

                <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Fotos y Soporte</span>
                  <p className="text-sm font-bold text-slate-800 mt-0.5 flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-slate-500" />
                    {photoCount} fotos
                  </p>
                </div>

                <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Soportes de Servicio</span>
                  <p className="text-sm font-bold mt-0.5 flex items-center gap-1.5">
                    {hasCompletedAttendance && hasCompletedPhotos && hasCompletedParticipants ? (
                      <span className="text-emerald-700 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Completos
                      </span>
                    ) : (
                      <span className="text-amber-700 inline-flex items-center gap-1">
                        <AlertTriangle className="w-4 h-4 text-amber-600" /> Incompletos
                      </span>
                    )}
                  </p>
                </div>
              </div>
            </div>

            {/* Multi-Session Soportes Breakdown */}
            {sessionCount > 1 && (
              <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-sky-600" />
                    <h4 className="text-sm font-bold text-slate-900">
                      Estado de Soportes — Sesión {selectedSession}
                    </h4>
                  </div>
                  <span className="text-[11px] text-slate-500 font-medium">
                    Verifica que la sesión tenga sus recaudos cargados
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {selectableSessionsList.map((n) => {
                    const sesDate = sessionsInfo?.find((s) => s.nro_sesion === n)?.fecha;
                    const stats = getSessionStats(n);
                    const isAssigned = assignedSessions.includes(n) || assignedSession === n;

                    return (
                      <div
                        key={n}
                        className={`p-3.5 rounded-xl border transition-all ${
                          stats.asist > 0 && stats.fotos > 0
                            ? "bg-emerald-50/40 border-emerald-200"
                            : "bg-slate-50/70 border-slate-200"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 mb-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-extrabold px-2 py-0.5 rounded-md bg-sky-600 text-white shadow-2xs">
                              Sesión {n}
                            </span>
                            {sesDate && (
                              <span className="text-[11px] font-semibold text-slate-600">
                                📅 {formatSessionDate(sesDate)}
                              </span>
                            )}
                          </div>
                          {isAssigned && (
                            <span className="text-[10px] font-bold text-sky-700 bg-sky-100 px-1.5 py-0.5 rounded">
                              Asignado a ti
                            </span>
                          )}
                        </div>

                        <div className="space-y-1.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Asistencia:</span>
                            {stats.asist > 0 ? (
                              <span className="text-emerald-700 font-bold inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> {stats.asist} doc(s)
                              </span>
                            ) : (
                              <span className="text-amber-700 font-semibold inline-flex items-center gap-1">
                                <AlertCircle className="w-3.5 h-3.5 text-amber-500" /> Pendiente
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Calificación (Opcional):</span>
                            {stats.calif > 0 ? (
                              <span className="text-emerald-700 font-bold inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> {stats.calif} doc(s)
                              </span>
                            ) : (
                              <span className="text-slate-400 font-medium inline-flex items-center gap-1">
                                Opcional
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Fotos:</span>
                            {stats.fotos > 0 ? (
                              <span className="text-emerald-700 font-bold inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> {stats.fotos} foto(s)
                              </span>
                            ) : (
                              <span className="text-amber-700 font-semibold inline-flex items-center gap-1">
                                <AlertCircle className="w-3.5 h-3.5 text-amber-500" /> Pendiente
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Disclaimer / Responsibility Card */}
            <div
              ref={disclaimerRef}
              id="tour-disclaimer"
              className={`rounded-2xl border-2 transition-all p-5 ${hasAcknowledged
                ? "border-emerald-300 bg-emerald-50/50"
                : "border-amber-200 bg-amber-50/40"
                }`}
            >
              <div className="flex items-start gap-3.5">
                <div
                  className={`shrink-0 w-10 h-10 rounded-xl flex items-center justify-center border ${hasAcknowledged
                    ? "bg-emerald-100 text-emerald-700 border-emerald-200"
                    : "bg-amber-100 text-amber-700 border-amber-200"
                    }`}
                >
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-bold text-slate-900">
                      Declaración de Responsabilidad y Veracidad
                    </h4>
                    <ClipboardCheck className="w-4 h-4 text-slate-400" />
                  </div>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {DISCLAIMER_TEXT}
                  </p>
                  <label
                    className={`flex items-center gap-3 pt-2 group ${hasValidParticipants && !isFinal ? "cursor-pointer" : "cursor-not-allowed opacity-75"
                      }`}
                  >
                    <input
                      type="checkbox"
                      checked={hasAcknowledged}
                      disabled={!hasValidParticipants || isFinal}
                      onChange={(e) => {
                        setHasAcknowledged(e.target.checked);
                        setError(null);
                      }}
                      className="w-5 h-5 rounded border-2 border-slate-300 text-sky-600 focus:ring-2 focus:ring-sky-500 cursor-pointer shrink-0 transition-colors disabled:cursor-not-allowed"
                    />
                    <span
                      className={`text-xs sm:text-sm font-bold select-none ${hasAcknowledged ? "text-emerald-800" : "text-slate-700"
                        }`}
                    >
                      He revisado exhaustivamente y acepto la declaración de responsabilidad
                    </span>
                  </label>
                </div>
              </div>
            </div>

            {/* ISO 14001 Banner */}
            <ISOComplianceBanner />



            {/* Pending Sessions Warning Card */}
            {!isCurrentSessionAttachmentsComplete && (sessionCount > 1 || selectableSessionsList.length > 1) && (
              <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 text-amber-950 space-y-2">
                <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-amber-900">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>Soportes pendientes en la Sesión {selectedSession}</span>
                </div>
                <p className="text-xs text-amber-800 leading-relaxed">
                  Para finalizar y remitir la <strong>Sesión {selectedSession}</strong> debes cargar sus soportes obligatorios (asistencia y fotos). Mientras tanto, puedes resguardar tu avance utilizando <strong>&quot;Guardar borrador&quot;</strong>.
                </p>
                <div className="pt-1 flex flex-wrap gap-2 text-xs">
                  {(() => {
                    const stats = currentSessionStats;
                    const missing: string[] = [];
                    if (stats.asist === 0) missing.push("Asistencia");
                    if (stats.fotos === 0) missing.push("Fotos");
                    return (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-semibold text-amber-900">
                        ⚠️ <strong>Sesión {selectedSession}:</strong> Falta {missing.join(", ")}
                      </span>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* Session Ready Info Card */}
            {isCurrentSessionAttachmentsComplete && (sessionCount > 1 || selectableSessionsList.length > 1) && !isFinal && (
              <div className="p-4 rounded-2xl bg-sky-50/80 border border-sky-200 text-sky-950 space-y-2">
                <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-sky-900">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-sky-600" />
                  <span>Soportes completos para la Sesión {selectedSession}</span>
                </div>
                <p className="text-xs text-sky-800 leading-relaxed">
                  Al pulsar <strong>&quot;Finalizar Sesión {selectedSession}&quot;</strong>, esta sesión se marcará como concluida y aparecerá en tu pestaña de <strong>&quot;Finalizados&quot;</strong>.
                </p>
              </div>
            )}

            {/* Submission Actions */}
            <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                {!hasCurrentSessionAttendance ? (
                  <p className="text-xs text-amber-600 font-medium">
                    ⚠️ Falta cargar la lista de asistencia física{sessionCount > 1 ? ` de la Sesión ${selectedSession}` : ""}.
                  </p>
                ) : !hasCompletedParticipants ? (
                  <p className="text-xs text-amber-600 font-medium">
                    ⚠️ Debes registrar al menos 1 participante con su nota respectiva{sessionCount > 1 ? ` para la Sesión ${selectedSession}` : ""}.
                  </p>
                ) : !hasCurrentSessionPhotos ? (
                  <p className="text-xs text-amber-600 font-medium">
                    ⚠️ Falta cargar fotos de la actividad{sessionCount > 1 ? ` de la Sesión ${selectedSession}` : ""}.
                  </p>
                ) : !hasAcknowledged ? (
                  <p className="text-xs text-amber-600 font-medium">
                    ⚠️ Marca la casilla de declaración para habilitar el envío final.
                  </p>
                ) : (
                  <p className="text-xs text-emerald-700 font-medium flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Todo listo para enviar {sessionCount > 1 ? `la Sesión ${selectedSession}` : "el servicio"} a Capacitación.
                  </p>
                )}
              </div>

              <div className="flex items-center gap-3" id="tour-submission-actions">
                {isFinal ? (
                  <Button
                    disabled
                    className="h-12 px-6 font-bold rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-800 cursor-not-allowed shadow-2xs"
                  >
                    <CheckCheck className="w-4 h-4 mr-2 text-emerald-600" />
                    <span>{sessionCount > 1 ? `Sesión ${selectedSession} Finalizada` : "Servicio Finalizado y Enviado"}</span>
                  </Button>
                ) : (
                  <>
                    <Button
                      id="tour-draft-button"
                      variant="outline"
                      onClick={() => handleSave("draft")}
                      disabled={saving}
                      className="h-12 px-5 text-slate-700 font-bold cursor-pointer"
                    >
                      {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
                      <span>Guardar borrador</span>
                    </Button>

                    {process.env.NODE_ENV === "development" && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleDevComplete}
                        disabled={saving || devCompleting}
                        className="h-12 px-4 font-bold cursor-pointer text-purple-700 bg-purple-50 hover:bg-purple-100 border-purple-300"
                        title="Marcar sesión como completada inmediatamente (solo en entorno de desarrollo)"
                      >
                        {devCompleting ? (
                          <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                        ) : (
                          <Zap className="w-4 h-4 mr-1.5 text-purple-600" />
                        )}
                        <span>{devCompleting ? "Completando..." : "Completar (Dev)"}</span>
                      </Button>
                    )}

                    <Button
                      id="tour-submit-button"
                      onClick={() => handleSave("final")}
                      disabled={saving || !canFinalize}
                      className={`h-12 px-6 font-bold rounded-xl shadow-xs transition-all cursor-pointer ${canFinalize
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20"
                        : "bg-slate-200 text-slate-400 cursor-not-allowed border border-slate-200"
                        }`}
                    >
                      {saving ? (
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      ) : (
                        <CheckCheck className="w-4 h-4 mr-2" />
                      )}
                      <span>{sessionCount > 1 ? `Finalizar Sesión ${selectedSession}` : "Finalizar y Enviar a Capacitación"}</span>
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ─── 3. PERSISTENT WIZARD BOTTOM BAR (MOBILE & DESKTOP) ─── */}
      <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/90 px-4 py-3 shadow-lg">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          {/* Step Back Button */}
          <Button
            type="button"
            variant="ghost"
            onClick={() => prevStep && goToStep(prevStep)}
            disabled={!prevStep}
            className="h-11 px-3 sm:px-4 text-slate-600 hover:text-slate-900 font-bold text-xs sm:text-sm disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 mr-1 sm:mr-2" />
            <span className="hidden sm:inline">Paso Anterior</span>
            <span className="sm:hidden">Atrás</span>
          </Button>

          {/* Center Info / Offline / Save Status */}
          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium truncate">
            {isOffline ? (
              <span className="text-amber-700 font-bold inline-flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> Modo Offline
              </span>
            ) : pendingSync ? (
              <span className="text-sky-700 font-bold inline-flex items-center gap-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Sincronizando...
              </span>
            ) : (
              <span className="hidden md:inline text-slate-400">
                Paso {currentStepIndex + 1} de {steps.length}: <strong className="text-slate-700">{steps[currentStepIndex]?.title}</strong>
              </span>
            )}
          </div>

          {/* Right Actions: Draft Save & Next Step (hidden on final envio step where main card actions are visible) */}
          {nextStep ? (
            <div className="flex items-center gap-2">
              {!isFinal && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleSave("draft")}
                  disabled={saving}
                  className="h-11 px-3 sm:px-4 text-slate-700 border-slate-300 font-bold text-xs sm:text-sm cursor-pointer shadow-2xs"
                >
                  {saving ? <Loader2 className="w-4 h-4 sm:mr-1.5 animate-spin" /> : <Save className="w-4 h-4 sm:mr-1.5" />}
                  <span className="hidden sm:inline">Guardar</span>
                </Button>
              )}

              <Button
                type="button"
                onClick={() => goToStep(nextStep)}
                className="h-11 px-4 sm:px-6 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-xs cursor-pointer"
              >
                <span>Siguiente</span>
                <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            </div>
          ) : (
            <div className="w-16 sm:w-28" />
          )}
        </div>
      </div>

      {/* OCR Scanner Modal */}
      <ParticipantScannerModal
        isOpen={isScannerOpen}
        onClose={() => {
          setIsScannerOpen(false);
          setUploadStatus(null);
        }}
        onAddParticipants={handleAddScannedParticipants}
        preselectedFile={selectedPortalFile}
        mode="portal"
      />
    </div>
  );
};
