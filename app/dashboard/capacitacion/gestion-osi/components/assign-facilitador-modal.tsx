"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { WysiwygEditor } from "@/components/ui/WysiwygEditor";
import { htmlToPlainText, isHtmlContent, plainTextToHtml } from "@/lib/email/html-utils";
import {
  Loader2,
  UserPlus,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Layers,
  Mail,
  Send,
  Settings,
  Info,
  Paperclip,
  X,
  Copy,
  Check,
  MessageCircle,
  Laptop,
  Building2,
  Eye,
  EyeOff,
} from "lucide-react";
import {
  getAssignmentByOSI,
  getActiveFacilitatorsForDropdown,
  assignOSIToFacilitador,
  unassignOSIToFacilitador,
  getOsiSessionInfo,
  type OsiSessionDetail,
} from "@/app/actions/osi-facilitador-assignments";

import { getOSIEmailContext, getOsiClientContact } from "@/app/actions/osi-email-context";
import {
  getEmailTemplates,
  getDefaultEmailTemplate,
} from "@/app/actions/email-templates";
import {
  sendAssignmentEmail,
  sendClientConfirmationEmail,
  isEmailServerConfigured,
} from "@/app/actions/email-send";
import { getEmailLogsForOSI } from "@/app/actions/email-log";
import { uploadFileDirectToB2 } from "@/lib/email/b2-direct-upload";
import { toTitleCase } from "@/utils/string-utils";
import { getExecutionDatePassedReason } from "@/lib/osi-utils";
import { renderTemplateBoth, emailContextToMap } from "@/lib/email/template-render";
import type {
  UploadedAttachment,
  EmailContext,
  EmailLogEntry,
  EmailTemplateListItem,
  EmailTemplate,
} from "@/types/email";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface UploadingFileItem {
  id: string;
  name: string;
  size: number;
  percent: number;
  status: "uploading" | "error";
  error?: string;
  controller: AbortController;
}

interface AssignFacilitadorModalProps {
  osiId: number;
  osiNumber: string;
  osiCompany: string;
  /** Number of sessions for this OSI (used for per-session assignment). If <=1, hides the session selector. */
  sessionCount?: number;
  onClose: () => void;
  onSuccess?: () => void;
}

interface AssignmentRow {
  id: number;
  facilitador_id?: number;
  nro_sesion: number | null;
  assigned_by?: string | null;
  assigned_by_name?: string | null;
  created_at?: string | null;
  facilitadores?: {
    id?: number;
    nombre_apellido?: string;
    cedula?: string;
    email?: string;
  } | null;
}

export default function AssignFacilitadorModal({
  osiId,
  osiNumber,
  osiCompany,
  sessionCount = 1,
  onClose,
  onSuccess,
}: AssignFacilitadorModalProps) {
  const [loading, setLoading] = useState(true);
  const [currentAssignments, setCurrentAssignments] = useState<AssignmentRow[]>([]);
  const [facilitators, setFacilitators] = useState<Array<{ id: number; nombre_apellido: string; cedula?: string; email?: string; telefono?: string }>>([]);
  const [selectedFacilitadorId, setSelectedFacilitadorId] = useState<string>("");
  const [selectedSession, setSelectedSession] = useState<string>("all");
  const [assigning, setAssigning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Email state
  const [templates, setTemplates] = useState<EmailTemplateListItem[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [emailContext, setEmailContext] = useState<EmailContext | null>(null);
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [emailTo, setEmailTo] = useState("");
  const [emailConfigured, setEmailConfigured] = useState(true);
  const [sending, setSending] = useState(false);
  const [emailResult, setEmailResult] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState<UploadingFileItem[]>([]);
  const isUploading = uploadingFiles.some((u) => u.status === "uploading");
  const [linkExpiryDays, setLinkExpiryDays] = useState<string>("0");
  const [emailLogs, setEmailLogs] = useState<EmailLogEntry[]>([]);
  const [copied, setCopied] = useState(false);

  // Client confirmation email state
  const [clientContactName, setClientContactName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [notifyClient, setNotifyClient] = useState(true);
  const [clientTemplate, setClientTemplate] = useState<EmailTemplate | null>(null);
  const [showClientPreview, setShowClientPreview] = useState(false);

  const handleCopyBody = async () => {
    if (!emailBody) return;
    try {
      await navigator.clipboard.writeText(htmlToPlainText(emailBody));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Error al copiar texto:", err);
    }
  };

  const handleOpenWhatsApp = (mode: "web" | "app" = "web") => {
    if (!emailBody) return;
    const activeFacId =
      selectedFacilitadorId ||
      (currentAssignments.length > 0
        ? currentAssignments[0].facilitador_id?.toString()
        : "");
    const fac = facilitators.find((f) => f.id.toString() === activeFacId);
    const rawPhone =
      emailContext?.facilitador_telefono ||
      fac?.telefono ||
      (currentAssignments[0]?.facilitadores as any)?.telefono ||
      "";
    const cleaned = rawPhone.replace(/\D/g, "");
    let phoneParam = "";
    if (cleaned) {
      if (cleaned.startsWith("580")) {
        phoneParam = "58" + cleaned.slice(3);
      } else if (cleaned.startsWith("58")) {
        phoneParam = cleaned;
      } else if (cleaned.startsWith("0")) {
        phoneParam = "58" + cleaned.slice(1);
      } else if (cleaned.length === 10) {
        phoneParam = "58" + cleaned;
      } else {
        phoneParam = cleaned;
      }
    }

    const plainBody = htmlToPlainText(emailBody);
    navigator.clipboard.writeText(plainBody).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);

    if (mode === "app") {
      const appUrl = phoneParam
        ? `whatsapp://send?phone=${phoneParam}&text=${encodeURIComponent(plainBody)}`
        : `whatsapp://send?text=${encodeURIComponent(plainBody)}`;
      const a = document.createElement("a");
      a.href = appUrl;
      a.target = "_top";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    // Direct WhatsApp Web URL (bypasses wa.me intermediary landing page)
    const webUrl = phoneParam
      ? `https://web.whatsapp.com/send?phone=${phoneParam}&text=${encodeURIComponent(plainBody)}`
      : `https://web.whatsapp.com/send?text=${encodeURIComponent(plainBody)}`;

    // Use named target "whatsapp_web" without noopener so the browser can reuse
    // and focus the existing WhatsApp Web tab rather than creating multiple conflicting tabs.
    const win = window.open(webUrl, "whatsapp_web");
    if (win) {
      win.focus();
    }
  };

  // Real session count fetched from v_osi_formato_completo on open. The list
  // view only has sesiones_ejecucion (0/null for not-yet-executed OSIs), so the
  // prop is used only as the initial/fallback value to avoid flicker.
  const [realSessionCount, setRealSessionCount] = useState<number>(sessionCount);
  const [sessionDetails, setSessionDetails] = useState<OsiSessionDetail[]>([]);
  const [sessionCountLoaded, setSessionCountLoaded] = useState(false);

  // Use the fetched real count once loaded; fall back to the prop until then.
  const effectiveSessionCount = sessionCountLoaded ? realSessionCount : sessionCount;
  const hasMultipleSessions = effectiveSessionCount > 1;

  // Track whether the user has manually edited the email fields (so we don't
  // overwrite their edits when the facilitador/template changes).
  const [userEditedSubject, setUserEditedSubject] = useState(false);
  const [userEditedBody, setUserEditedBody] = useState(false);
  const [userEditedTo, setUserEditedTo] = useState(false);

  function formatRelativeTime(iso: string): string {
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "hace un momento";
    if (mins < 60) return `hace ${mins} min`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `hace ${hours}h`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `hace ${days}d`;
    return new Date(iso).toLocaleDateString("es-VE");
  }

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        assignRes,
        facilitatorsData,
        templatesData,
        configured,
        sessionInfo,
        logs,
        contactRes,
        clientTplRes,
      ] = await Promise.all([
        getAssignmentByOSI(osiId),
        getActiveFacilitatorsForDropdown(),
        getEmailTemplates(),
        isEmailServerConfigured(),
        getOsiSessionInfo(osiId),
        getEmailLogsForOSI(osiId),
        getOsiClientContact(osiId),
        getDefaultEmailTemplate("confirmacion_facilitador_cliente"),
      ]);

      if (assignRes.error) {
        setError(assignRes.error);
      } else {
        const data = assignRes.data as AssignmentRow | AssignmentRow[] | null;
        setCurrentAssignments(
          Array.isArray(data) ? data : data ? [data] : [],
        );
      }
      setFacilitators(facilitatorsData || []);
      const facTemplates = (templatesData || []).filter(
        (t) => !t.event_type || t.event_type === "asignacion_facilitador",
      );
      setTemplates(facTemplates);
      setEmailConfigured(configured);
      setRealSessionCount(sessionInfo.totalCount);
      setSessionDetails(sessionInfo.sessions);
      setSessionCountLoaded(true);
      setEmailLogs(logs || []);

      if (contactRes?.data) {
        setClientContactName(contactRes.data.personaContacto || "");
        setClientEmail(contactRes.data.contactoEmail || "");
        setNotifyClient(Boolean(contactRes.data.contactoEmail?.trim()));
      }
      if (clientTplRes?.data) {
        setClientTemplate(clientTplRes.data);
      }


      // Pick the default template automatically.
      if (facTemplates.length > 0) {
        const def = facTemplates.find((t) => t.is_default) || facTemplates[0];
        setSelectedTemplateId(def.id.toString());
        // Load the default template's subject/body once.
        const defaultTpl = await getDefaultEmailTemplate("asignacion_facilitador");
        if (defaultTpl.data) {
          setTemplateCache((prev) => ({
            ...prev,
            [def.id]: {
              subject: defaultTpl.data!.subject,
              body: defaultTpl.data!.body,
            },
          }));
          setEmailSubject(defaultTpl.data.subject);
          setEmailBody(defaultTpl.data.body);
          setUserEditedSubject(false);
          setUserEditedBody(false);
        }
      }
    } catch {
      setError("Error al cargar datos");
    } finally {
      setLoading(false);
    }
  };

  // Close on ESC key
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [onClose]);

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [osiId]);

  // When the facilitador changes, fetch the email context + auto-fill "Para".
  useEffect(() => {
    if (!selectedFacilitadorId) {
      setEmailContext(null);
      if (!userEditedTo) setEmailTo("");
      return;
    }
    const facId = parseInt(selectedFacilitadorId);
    const fac = facilitators.find((f) => f.id === facId);
    if (fac && !userEditedTo) {
      setEmailTo(fac.email || "");
    }

    const nroSesion = selectedSession === "all" ? null : parseInt(selectedSession);
    let cancelled = false;
    getOSIEmailContext(osiId, facId, nroSesion)
      .then((res) => {
        if (cancelled) return;
        if (res.error) {
          console.error("[assign-modal] email context error:", res.error);
          return;
        }
        if (res.data) {
          setEmailContext(res.data);
          if (!userEditedTo) setEmailTo(res.data.facilitador_email || fac?.email || "");
        }
      })
      .catch((err) => console.error("[assign-modal] email context fetch failed:", err));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFacilitadorId, selectedSession]);

  // Re-render the email subject/body from the template when context or template
  // changes — but only if the user hasn't manually edited those fields.
  // (Handled by the templateCache + emailContext effects below.)

  // Keep a cache of raw template subject/body keyed by template id so switching
  // templates re-renders without an extra fetch.
  const [templateCache, setTemplateCache] = useState<Record<number, { subject: string; body: string }>>({});

  // When the selected template changes, load its raw subject/body (if not cached)
  // and re-render the email fields (unless the user edited them).
  useEffect(() => {
    if (!selectedTemplateId) return;
    const tplId = parseInt(selectedTemplateId);
    const cached = templateCache[tplId];
    if (cached) {
      reRenderFromTemplate(cached.subject, cached.body, true);
      return;
    }
    // Fetch full template once.
    import("@/app/actions/email-templates")
      .then((mod) => mod.getEmailTemplate(tplId))
      .then((res) => {
        if (res.data) {
          setTemplateCache((prev) => ({
            ...prev,
            [tplId]: { subject: res.data!.subject, body: res.data!.body },
          }));
          reRenderFromTemplate(res.data.subject, res.data.body, true);
        }
      })
      .catch((err) => console.error("[assign-modal] template fetch failed:", err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTemplateId]);

  function reRenderFromTemplate(rawSubject: string, rawBody: string, force = false) {
    if (!emailContext) return;
    const ctxMap = emailContextToMap(emailContext);
    const rendered = renderTemplateBoth(rawSubject, rawBody, ctxMap);
    const hasUnrendered = (s: string) => /\{\{\s*[a-zA-Z_][a-zA-Z0-9_]*\s*\}\}/.test(s);
    if (force || !userEditedSubject || hasUnrendered(emailSubject)) {
      setEmailSubject(rendered.subject);
    }
    if (force || !userEditedBody || hasUnrendered(emailBody)) {
      setEmailBody(rendered.body);
    }
  }

  // Re-render whenever emailContext, selectedTemplateId, or templateCache changes
  // (e.g. after facilitador switch or async template fetch).
  useEffect(() => {
    if (!emailContext || !selectedTemplateId) return;
    const tplId = parseInt(selectedTemplateId);
    const cached = templateCache[tplId];
    if (cached) reRenderFromTemplate(cached.subject, cached.body);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailContext, selectedTemplateId, templateCache]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const fileList = Array.from(files);
    e.target.value = "";

    const newUploadItems: UploadingFileItem[] = fileList.map((file) => ({
      id: `${file.name}-${Date.now()}-${Math.random()}`,
      name: file.name,
      size: file.size,
      percent: 0,
      status: "uploading",
      controller: new AbortController(),
    }));

    setUploadingFiles((prev) => [...prev, ...newUploadItems]);

    // Upload files directly to B2 in parallel
    await Promise.all(
      fileList.map(async (file, index) => {
        const item = newUploadItems[index];
        try {
          const uploaded = await uploadFileDirectToB2(
            file,
            (progress) => {
              setUploadingFiles((prev) =>
                prev.map((u) =>
                  u.id === item.id ? { ...u, percent: progress.percent } : u,
                ),
              );
            },
            item.controller.signal,
          );

          // Success: add to attachments and remove from upload queue
          setAttachments((prev) => [...prev, uploaded]);
          setUploadingFiles((prev) => prev.filter((u) => u.id !== item.id));
        } catch (err: unknown) {
          const errorMsg =
            err instanceof Error ? err.message : "Error al subir";
          setUploadingFiles((prev) =>
            prev.map((u) =>
              u.id === item.id
                ? { ...u, status: "error", error: errorMsg }
                : u,
            ),
          );
        }
      }),
    );
  };

  const cancelUpload = (id: string) => {
    setUploadingFiles((prev) => {
      const item = prev.find((u) => u.id === id);
      if (item && item.status === "uploading") {
        item.controller.abort();
      }
      return prev.filter((u) => u.id !== id);
    });
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  // Total attachment size (informational only — B2 has no practical limit).
  const totalAttachmentBytes = attachments.reduce((sum, a) => sum + a.size, 0);
  const totalAttachmentMB = totalAttachmentBytes / (1024 * 1024);

  const handleAssign = async (sendEmail: boolean) => {
    if (!selectedFacilitadorId) {
      setError("Seleccione un facilitador");
      return;
    }
    setAssigning(true);
    setError(null);
    setSuccess(null);
    setEmailResult(null);

    const nroSesion = selectedSession === "all" ? null : parseInt(selectedSession);
    let result;
    try {
      result = await assignOSIToFacilitador(
        osiId,
        parseInt(selectedFacilitadorId),
        "direct",
        nroSesion,
      );
    } catch (err) {
      setError(
        `Error al asignar el facilitador: ${err instanceof Error ? err.message : "error desconocido"}. Si adjuntó archivos pesados, intente con menos o más pequeños.`,
      );
      setAssigning(false);
      return;
    }

    if (result.error) {
      setError(`Error al asignar: ${result.error}`);
      setAssigning(false);
      return;
    }

    const assignmentId = result.data?.id ?? null;
    let assignMsg = "Facilitador asignado exitosamente";

    // Send emails if requested.
    if (sendEmail) {
      const shouldSendFac = Boolean(emailTo.trim());
      const shouldSendClient = Boolean(notifyClient && clientEmail.trim());
      const facIdNum = parseInt(selectedFacilitadorId);

      if (!shouldSendFac && !shouldSendClient) {
        setEmailResult("No se envió ningún correo: faltan destinatarios.");
        setSuccess(assignMsg + " (sin correo: falta email)");
      } else {
        setSending(true);
        const resultParts: string[] = [];
        try {
          const [facRes, clientRes] = await Promise.all([
            shouldSendFac
              ? sendAssignmentEmail({
                  osiId,
                  facilitadorId: facIdNum,
                  assignmentId,
                  to: emailTo,
                  subject: emailSubject,
                  body: emailBody,
                  templateId: selectedTemplateId ? parseInt(selectedTemplateId) : null,
                  attachments: attachments.length > 0 ? attachments : undefined,
                  linkExpiryDays: parseInt(linkExpiryDays),
                })
              : Promise.resolve(null),
            shouldSendClient
              ? sendClientConfirmationEmail({
                  osiId,
                  facilitadorId: facIdNum,
                  clientEmail: clientEmail.trim(),
                  assignmentId,
                  templateId: clientTemplate && clientTemplate.id > 0 ? clientTemplate.id : null,
                  nroSesion,
                })
              : Promise.resolve(null),
          ]);

          if (facRes) {
            if (facRes.status === "sent") {
              resultParts.push("Correo al facilitador enviado exitosamente");
              assignMsg += " y correo enviado";
            } else if (facRes.status === "not_configured") {
              resultParts.push("Servidor de correo no configurado — correo al facilitador omitido");
              assignMsg += " (correo omitido: no configurado)";
            } else {
              resultParts.push(`Error en correo al facilitador: ${facRes.error || "error desconocido"}`);
              assignMsg += " (correo falló)";
            }
          } else if (!emailTo.trim()) {
            resultParts.push("Facilitador sin email registrado");
          }

          if (clientRes) {
            if (clientRes.status === "sent") {
              resultParts.push("Confirmación al cliente enviada exitosamente");
            } else if (clientRes.status === "not_configured") {
              resultParts.push("Confirmación al cliente omitida (SMTP no configurado)");
            } else {
              resultParts.push(`Error en confirmación al cliente: ${clientRes.error || "error desconocido"}`);
            }
          }

          setEmailResult(resultParts.join(" · "));
        } catch (err) {
          setEmailResult(
            `Error al enviar correo: ${err instanceof Error ? err.message : "error desconocido"}. La asignación se completó correctamente.`,
          );
          assignMsg += " (correo falló)";
        } finally {
          setSending(false);
        }
      }
    }

    setSuccess(assignMsg);
    setSelectedFacilitadorId("");
    setUserEditedSubject(false);
    setUserEditedBody(false);
    setUserEditedTo(false);
    setAttachments([]);
    await loadData();
    onSuccess?.();
    setTimeout(() => {
      setSuccess(null);
      setEmailResult(null);
    }, 5000);
    setAssigning(false);
  };

  const handleUnassign = async (assignmentId: number) => {
    if (!confirm("¿Está seguro de desasignar el facilitador de esta OSI?")) return;

    const result = await unassignOSIToFacilitador(assignmentId);
    if (result.error) {
      setError(result.error);
    } else {
      await loadData();
      onSuccess?.();
    }
  };

  function formatSessionDate(dateStr: string | null | undefined): string {
    if (!dateStr) return "Fecha por confirmar";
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

  const sessionLabel = (nroSesion: number | null) => {
    if (nroSesion === null) return "Todas las sesiones";
    const detail = sessionDetails.find((s) => s.nro_sesion === nroSesion);
    const dateTxt = detail?.fecha ? formatSessionDate(detail.fecha) : "Fecha por confirmar";
    const prefix = detail?.is_rescheduled ? "Reagendada: " : "";
    return `Sesión ${nroSesion} (${prefix}${dateTxt})`;
  };


  const canSendEmail = useMemo(
    () =>
      Boolean(
        selectedFacilitadorId &&
          ((emailTo.trim() && emailSubject.trim() && emailBody.trim()) ||
            (notifyClient && clientEmail.trim())),
      ),
    [selectedFacilitadorId, emailTo, emailSubject, emailBody, notifyClient, clientEmail],
  );

  const clientPreview = useMemo(() => {
    if (!showClientPreview || !clientTemplate) return null;
    if (!emailContext) {
      return {
        subject: clientTemplate.subject,
        body: clientTemplate.body,
      };
    }
    return renderTemplateBoth(
      clientTemplate.subject,
      clientTemplate.body,
      emailContextToMap(emailContext),
    );
  }, [showClientPreview, clientTemplate, emailContext]);

  const selectedFacIdNum = selectedFacilitadorId ? parseInt(selectedFacilitadorId) : null;
  const isGlobalOther = Boolean(
    selectedFacIdNum &&
    currentAssignments.some((a) => a.nro_sesion === null && a.facilitador_id !== selectedFacIdNum)
  );
  const isAllColliding = Boolean(
    selectedSession === "all" &&
    selectedFacIdNum &&
    currentAssignments.some((a) => a.facilitador_id !== selectedFacIdNum)
  );
  const isSlotTaken = Boolean(
    selectedSession !== "all" &&
    selectedFacIdNum &&
    currentAssignments.some(
      (a) =>
        a.facilitador_id !== selectedFacIdNum &&
        (a.nro_sesion === parseInt(selectedSession) || a.nro_sesion === null)
    )
  );
  const executionDatePassedReason = useMemo(() => {
    if (!sessionCountLoaded) return null;
    const nro = selectedSession === "all" ? null : parseInt(selectedSession);
    return getExecutionDatePassedReason(sessionDetails, nro);
  }, [sessionCountLoaded, sessionDetails, selectedSession]);

  const isAssignmentBlocked = Boolean(
    isGlobalOther || isAllColliding || isSlotTaken || executionDatePassedReason,
  );

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] animate-in fade-in duration-200 p-4">
      <div className="bg-white rounded-lg max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-xl">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white border-b border-gray-200 px-6 py-4 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-teal-600 text-white flex items-center justify-center shadow-sm">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-gray-900">
                Asignar Facilitador
              </h3>
              <p className="text-sm text-gray-500 mt-0.5">
                {osiNumber} — {osiCompany}
              </p>
            </div>
          </div>
          <Button variant="ghost" onClick={onClose}>
            ✕
          </Button>
        </div>

        {loading ? (
          <div className="flex flex-col items-center py-16">
            <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
            <p className="text-sm text-gray-500 mt-2">Cargando...</p>
          </div>
        ) : (
          <div className="px-6 py-5 space-y-5">
            {/* Current Assignments */}
            <div>
              <h4 className="text-sm font-semibold text-gray-700 mb-3">
                Facilitador(es) Actual(es)
              </h4>
              {currentAssignments.length > 0 ? (
                <div className="space-y-2">
                  {currentAssignments.map((a) => {
                    const log = emailLogs.find(
                      (l) => l.facilitador_id === a.facilitador_id || l.assignment_id === a.id,
                    );
                    return (
                    <div
                      key={a.id}
                      className="flex items-center justify-between p-3 bg-gray-50 rounded-md border border-gray-200"
                    >
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-gray-900">
                          {a.facilitadores?.nombre_apellido ? toTitleCase(a.facilitadores.nombre_apellido) : ""}
                        </span>
                        <span className="text-xs text-gray-500">
                          Cédula: {a.facilitadores?.cedula || "N/A"}
                        </span>
                        <span className="text-xs text-gray-500 flex items-center gap-1">
                          <Layers className="w-3 h-3" />
                          {sessionLabel(a.nro_sesion)}
                        </span>
                        {(a.assigned_by_name || a.created_at) && (
                          <span
                            className="text-[11px] text-gray-400 mt-0.5"
                            title={
                              a.created_at
                                ? new Date(a.created_at).toLocaleString("es-VE")
                                : undefined
                            }
                          >
                            {a.assigned_by_name
                              ? `Asignado por ${toTitleCase(a.assigned_by_name)}`
                              : "Asignado"}
                            {a.created_at ? ` · ${formatRelativeTime(a.created_at)}` : ""}
                          </span>
                        )}
                        {log && (
                          <span
                            className={`text-xs flex items-center gap-1 mt-1 ${
                              log.status === "sent"
                                ? "text-green-600"
                                : log.status === "failed"
                                  ? "text-red-500"
                                  : "text-gray-400"
                            }`}
                            title={new Date(log.sent_at).toLocaleString("es-VE")}
                          >
                            {log.status === "sent" ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : log.status === "failed" ? (
                              <AlertCircle className="w-3 h-3" />
                            ) : (
                              <Mail className="w-3 h-3" />
                            )}
                            {log.status === "sent"
                              ? `Correo enviado ${formatRelativeTime(log.sent_at)}`
                              : log.status === "failed"
                                ? `Correo falló ${formatRelativeTime(log.sent_at)}`
                                : `Correo no configurado ${formatRelativeTime(log.sent_at)}`}
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => handleUnassign(a.id)}
                        className="text-red-500 hover:text-red-700 p-1.5 rounded-md hover:bg-red-50 transition-colors"
                        title="Desasignar facilitador"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-gray-400 italic py-3">
                  No hay facilitador asignado a esta OSI
                </p>
              )}
            </div>

            {/* Assign New Facilitador */}
            <div className="border-t border-gray-200 pt-4">
              <h4 className="text-sm font-semibold text-gray-700 mb-3">
                Asignar Nuevo Facilitador
              </h4>

              {/* Informative alert if all sessions are globally assigned to someone else */}
              {(() => {
                const globalAssignment = currentAssignments.find((a) => a.nro_sesion === null);
                if (globalAssignment) {
                  return (
                    <div className="mb-3 p-2.5 bg-amber-50 border border-amber-200 rounded-md flex items-start gap-2 text-amber-800 text-xs">
                      <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
                      <span>
                        <strong>Todas las sesiones están asignadas</strong> a{" "}
                        {toTitleCase(globalAssignment.facilitadores?.nombre_apellido || "otro facilitador")}.
                        Para asignar a otro facilitador o dividir por sesiones individuales, primero desasigne la asignación actual en la lista superior.
                      </span>
                    </div>
                  );
                }
                return null;
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select
                  value={selectedFacilitadorId}
                  onValueChange={setSelectedFacilitadorId}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Seleccionar facilitador..." />
                  </SelectTrigger>
                  <SelectContent>
                    {facilitators.map((f) => (
                      <SelectItem key={f.id} value={f.id.toString()}>
                        {toTitleCase(f.nombre_apellido)}
                        {f.cedula ? ` — ${f.cedula}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {hasMultipleSessions && (
                  <Select value={selectedSession} onValueChange={setSelectedSession}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Seleccionar sesión..." />
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const selFacId = selectedFacilitadorId ? parseInt(selectedFacilitadorId) : null;
                        const otherAssignments = currentAssignments.filter((a) => a.facilitador_id !== selFacId);
                        const hasOthers = otherAssignments.length > 0;

                        return (
                          <>
                            <SelectItem
                              value="all"
                              disabled={hasOthers}
                            >
                              {hasOthers
                                ? "Todas las sesiones (Bloqueado: existen sesiones asignadas)"
                                : "Todas las sesiones"}
                            </SelectItem>
                            {Array.from({ length: effectiveSessionCount }, (_, i) => i + 1).map((n) => {
                              const detail = sessionDetails.find((s) => s.nro_sesion === n);
                              const dateTxt = detail?.fecha ? formatSessionDate(detail.fecha) : "Fecha por confirmar";
                              const dateDisplay = detail?.is_rescheduled ? `Reagendada: ${dateTxt}` : dateTxt;

                              const takenByOther = otherAssignments.find(
                                (a) => a.nro_sesion === n || a.nro_sesion === null,
                              );
                              const assignedToSelf = currentAssignments.find(
                                (a) => a.facilitador_id === selFacId && a.nro_sesion === n,
                              );

                              let statusTxt = "Disponible";
                              let isDisabled = false;

                              if (takenByOther) {
                                isDisabled = true;
                                statusTxt = `Asignada a ${toTitleCase(takenByOther.facilitadores?.nombre_apellido || "otro")}`;
                              } else if (assignedToSelf) {
                                statusTxt = "Ya asignada a este facilitador";
                              }

                              const label = `Sesión ${n} (${dateDisplay}) — ${statusTxt}`;

                              return (
                                <SelectItem key={n} value={n.toString()} disabled={isDisabled}>
                                  {label}
                                </SelectItem>
                              );
                            })}
                          </>
                        );
                      })()}
                    </SelectContent>
                  </Select>
                )}
              </div>

              {/* Conflict banner if current selection cannot be assigned */}
              {(() => {
                const selFacId = selectedFacilitadorId ? parseInt(selectedFacilitadorId) : null;
                if (!selFacId) return null;

                const globalOther = currentAssignments.find(
                  (a) => a.nro_sesion === null && a.facilitador_id !== selFacId,
                );
                if (globalOther) {
                  return (
                    <div className="mt-2.5 p-2 bg-red-50 border border-red-200 rounded text-red-700 text-xs flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        No puede asignar a este facilitador porque{" "}
                        <strong>{toTitleCase(globalOther.facilitadores?.nombre_apellido || "otro facilitador")}</strong>{" "}
                        tiene asignadas todas las sesiones de esta OSI.
                      </span>
                    </div>
                  );
                }

                if (selectedSession === "all") {
                  const otherAssignments = currentAssignments.filter((a) => a.facilitador_id !== selFacId);
                  if (otherAssignments.length > 0) {
                    return (
                      <div className="mt-2.5 p-2 bg-red-50 border border-red-200 rounded text-red-700 text-xs flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          No puede asignar &quot;Todas las sesiones&quot; mientras otros facilitadores tengan sesiones asignadas.
                          Seleccione una sesión individual disponible o desasigne las sesiones previas.
                        </span>
                      </div>
                    );
                  }
                } else {
                  const sessionNum = parseInt(selectedSession);
                  const takenByOther = currentAssignments.find(
                    (a) => a.nro_sesion === sessionNum && a.facilitador_id !== selFacId,
                  );
                  if (takenByOther) {
                    return (
                      <div className="mt-2.5 p-2 bg-red-50 border border-red-200 rounded text-red-700 text-xs flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          La Sesión {sessionNum} ya está asignada a{" "}
                          <strong>{toTitleCase(takenByOther.facilitadores?.nombre_apellido || "otro facilitador")}</strong>.
                        </span>
                      </div>
                    );
                  }
                }
                return null;
              })()}
            </div>

            {/* Email Preview / Editor */}
            <div className="border-t border-gray-200 pt-4">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                  <Mail className="w-4 h-4 text-teal-600" />
                  Correo de Asignación
                </h4>
                <Link
                  href="/dashboard/capacitacion/plantillas-email"
                  target="_blank"
                  className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 hover:underline"
                >
                  <Settings className="w-3 h-3" />
                  Gestionar plantillas
                </Link>
              </div>

              {!emailConfigured && (
                <div className="mb-3 p-2.5 bg-amber-50 border border-amber-200 rounded-md flex items-start gap-2 text-amber-800 text-xs">
                  <Info className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>
                    Servidor de correo (MXroute) no configurado. La asignación
                    funcionará, pero el envío se omitirá hasta configurar las
                    credenciales SMTP.
                  </span>
                </div>
              )}

              {/* Template selector */}
              {templates.length > 0 && (
                <div className="mb-3">
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Plantilla
                  </label>
                  <Select
                    value={selectedTemplateId}
                    onValueChange={(v: string) => {
                      setSelectedTemplateId(v);
                      setUserEditedSubject(false);
                      setUserEditedBody(false);
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Seleccionar plantilla..." />
                    </SelectTrigger>
                    <SelectContent>
                      {templates.map((t) => (
                        <SelectItem key={t.id} value={t.id.toString()}>
                          {t.name}
                          {t.is_default ? " (default)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Email fields */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Para
                  </label>
                  <input
                    type="email"
                    value={emailTo}
                    onChange={(e) => {
                      setEmailTo(e.target.value);
                      setUserEditedTo(true);
                    }}
                    placeholder="email del facilitador"
                    className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Asunto
                  </label>
                  <input
                    type="text"
                    value={emailSubject}
                    onChange={(e) => {
                      setEmailSubject(e.target.value);
                      setUserEditedSubject(true);
                    }}
                    className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-gray-600">
                      Cuerpo
                    </label>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleCopyBody}
                        disabled={!emailBody.trim()}
                        className="h-7 px-2.5 text-xs text-gray-700 hover:text-gray-900 border-gray-300 hover:bg-gray-100 flex items-center gap-1"
                        title="Copiar texto de la plantilla al portapapeles"
                      >
                        {copied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-green-600" />
                            <span className="text-green-600 font-medium">¡Copiado!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-gray-500" />
                            <span>Copiar texto</span>
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenWhatsApp("web")}
                        disabled={!emailBody.trim()}
                        className="h-7 px-2.5 text-xs text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100 hover:border-emerald-300 flex items-center gap-1"
                        title="Abrir en WhatsApp Web (reutiliza la pestaña existente)"
                      >
                        <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                        <span>WhatsApp Web</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenWhatsApp("app")}
                        disabled={!emailBody.trim()}
                        className="h-7 px-2.5 text-xs text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100 hover:border-emerald-300 flex items-center gap-1"
                        title="Abrir en la app de escritorio de WhatsApp (Windows). Requiere tener instalada la app de WhatsApp para Windows."
                      >
                        <Laptop className="w-3.5 h-3.5 text-emerald-600" />
                        <span>App Escritorio</span>
                      </Button>
                    </div>
                  </div>
                  <WysiwygEditor
                    html={emailBody}
                    onChange={(html) => {
                      setEmailBody(html);
                      setUserEditedBody(true);
                    }}
                    minHeight="260px"
                  />
                </div>

                {/* Attachments */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Adjuntos
                  </label>
                  <div className="flex items-center gap-2">
                    <label
                      className={`inline-flex items-center gap-1.5 px-3 py-2 border rounded-md text-xs transition-colors ${
                        isUploading
                          ? "border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed"
                          : "border-gray-300 text-gray-700 hover:bg-gray-50 hover:border-gray-400 cursor-pointer"
                      }`}
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                      {isUploading ? "Subiendo..." : "Adjuntar archivos"}
                      <input
                        type="file"
                        multiple
                        onChange={handleFileSelect}
                        disabled={isUploading}
                        className="hidden"
                      />
                    </label>
                    {attachments.length > 0 && (
                      <span className="text-xs text-gray-500">
                        {attachments.length} archivo{attachments.length === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>

                  {/* Active uploads with progress bars */}
                  {uploadingFiles.length > 0 && (
                    <div className="mt-2 space-y-2">
                      {uploadingFiles.map((item) => (
                        <div
                          key={item.id}
                          className="p-2.5 bg-blue-50/60 rounded-md border border-blue-200 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />
                              <span className="text-gray-800 font-medium truncate">
                                {item.name}
                              </span>
                              <span className="text-gray-500 shrink-0">
                                {formatFileSize(item.size)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {item.status === "uploading" ? (
                                <span className="text-blue-700 font-semibold">
                                  {item.percent}%
                                </span>
                              ) : (
                                <span className="text-red-600 font-medium">
                                  {item.error || "Error"}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => cancelUpload(item.id)}
                                className="text-gray-400 hover:text-red-500 p-0.5 rounded transition-colors"
                                title="Cancelar subida"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          {item.status === "uploading" && (
                            <div className="w-full bg-blue-100 rounded-full h-1.5 overflow-hidden">
                              <div
                                className="bg-blue-600 h-1.5 rounded-full transition-all duration-150 ease-out"
                                style={{ width: `${item.percent}%` }}
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Completed attachments list */}
                  {attachments.length > 0 && (
                    <div className="mt-2 space-y-1">
                      {attachments.map((a, i) => (
                        <div
                          key={`${a.name}-${i}`}
                          className="flex items-center justify-between p-2 bg-gray-50 rounded-md border border-gray-200 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Paperclip className="w-3 h-3 text-gray-400 shrink-0" />
                            <span className="text-gray-700 truncate">{a.name}</span>
                            <span className="text-gray-400 shrink-0">{formatFileSize(a.size)}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeAttachment(i)}
                            className="text-gray-400 hover:text-red-500 p-1 rounded transition-colors shrink-0"
                            title="Quitar adjunto"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                      <div
                        className="text-xs mt-1 flex items-center gap-1 text-gray-500"
                      >
                        <Paperclip className="w-3 h-3" />
                        Total: {totalAttachmentMB.toFixed(1)} MB
                        {totalAttachmentMB >= 10 &&
                          " — se enviará como enlace de descarga"}
                      </div>
                      {totalAttachmentMB >= 10 && (
                        <div className="mt-2 flex items-center gap-2">
                          <label className="text-xs text-gray-600">
                            Enlaces válidos por:
                          </label>
                          <Select
                            value={linkExpiryDays}
                            onValueChange={setLinkExpiryDays}
                          >
                            <SelectTrigger className="h-8 w-32 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="0">Sin vencimiento</SelectItem>
                              <SelectItem value="1">1 día</SelectItem>
                              <SelectItem value="3">3 días</SelectItem>
                              <SelectItem value="7">7 días</SelectItem>
                              <SelectItem value="14">14 días</SelectItem>
                              <SelectItem value="30">30 días</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {!selectedFacilitadorId && (
                <p className="text-xs text-gray-400 italic mt-2">
                  Seleccione un facilitador para poblar el correo con los datos de la OSI.
                </p>
              )}

              {/* Client Confirmation (No-Reply) */}
              <div className="mt-4 p-3 rounded-lg border border-blue-100 bg-blue-50/50 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-gray-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyClient}
                      onChange={(e) => setNotifyClient(e.target.checked)}
                      className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                    />
                    <Building2 className="w-3.5 h-3.5 text-blue-600" />
                    <span>Enviar confirmación al cliente (no-reply)</span>
                    {clientContactName && (
                      <span className="text-gray-500 font-normal">
                        — {clientContactName}
                      </span>
                    )}
                  </label>
                  {clientTemplate && (
                    <button
                      type="button"
                      onClick={() => setShowClientPreview((p) => !p)}
                      className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800"
                    >
                      {showClientPreview ? (
                        <>
                          <EyeOff className="w-3 h-3" />
                          Ocultar vista previa
                        </>
                      ) : (
                        <>
                          <Eye className="w-3 h-3" />
                          Vista previa
                        </>
                      )}
                    </button>
                  )}
                </div>

                {notifyClient && (
                  <div className="space-y-1.5">
                    <input
                      type="email"
                      value={clientEmail}
                      onChange={(e) => setClientEmail(e.target.value)}
                      placeholder="Correo de la persona de contacto del cliente (dejar vacío para omitir)"
                      className="flex w-full rounded-md border border-gray-200 bg-white px-3 py-1.5 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-teal-500"
                    />
                    <p className="text-[11px] text-gray-500 flex items-center gap-1">
                      <Paperclip className="w-3 h-3 text-gray-400 shrink-0" />
                      Se adjuntará automáticamente la Ficha Técnica del facilitador en PDF.
                    </p>
                  </div>
                )}

                {showClientPreview && clientPreview && (
                  <div className="mt-2 p-2.5 bg-white border border-blue-100 rounded-md text-xs space-y-1.5">
                    <div className="font-medium text-gray-700">
                      <span className="text-gray-400">Asunto: </span>
                      {clientPreview.subject}
                    </div>
                    <div
                      className="prose prose-sm max-w-none text-gray-600 text-[11px] leading-relaxed max-h-48 overflow-y-auto border-t border-gray-100 pt-1.5 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-2 [&_th]:py-1 [&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1"
                      dangerouslySetInnerHTML={{
                        __html: isHtmlContent(clientPreview.body)
                          ? clientPreview.body
                          : plainTextToHtml(clientPreview.body),
                      }}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Execution date passed notice */}
            {executionDatePassedReason && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-red-700 text-sm">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{executionDatePassedReason}</span>
              </div>
            )}

            {/* Error / Success / Email result */}
            {error && (
              <div className="p-3 bg-red-50 border border-red-100 rounded-md flex items-start gap-2 text-red-700 text-sm">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {success && (
              <div className="p-3 bg-green-50 border border-green-100 rounded-md flex items-start gap-2 text-green-700 text-sm">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{success}</span>
              </div>
            )}
            {emailResult && (
              <div
                className={`p-3 border rounded-md flex items-start gap-2 text-sm ${
                  emailResult.includes("enviado exitosamente")
                    ? "bg-green-50 border-green-100 text-green-700"
                    : "bg-amber-50 border-amber-100 text-amber-700"
                }`}
              >
                <Mail className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{emailResult}</span>
              </div>
            )}

            {/* Action buttons */}
            <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-gray-200">
              <Button
                onClick={() => handleAssign(true)}
                disabled={!selectedFacilitadorId || isAssignmentBlocked || assigning || sending || isUploading || !canSendEmail}
                className="flex-1 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {assigning || sending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    {sending ? "Enviando..." : "Asignando..."}
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4 mr-2" />
                    Asignar y Enviar
                  </>
                )}
              </Button>
              <Button
                onClick={() => handleAssign(false)}
                disabled={!selectedFacilitadorId || isAssignmentBlocked || assigning || isUploading}
                variant="outline"
                className="flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {assigning ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Asignando...
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4 mr-2" />
                    Asignar sin enviar
                  </>
                )}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
