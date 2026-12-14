"use client";

import { useState, useEffect } from "react";
import { CertificateManagement } from "@/types";
import { deleteSingleCarnetAction } from "@/app/actions/carnets";
import { Button } from "@/components/ui/button";
import { toTitleCase } from "@/utils/string-utils";
import { Loader2, Trash2, X, AlertTriangle } from "lucide-react";

interface DeleteCarnetModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
  certificate: CertificateManagement | null;
}

export function DeleteCarnetModal({
  isOpen,
  onClose,
  onSuccess,
  certificate,
}: DeleteCarnetModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setSubmitting(false);
    }
  }, [isOpen, certificate?.id]);

  if (!isOpen || !certificate) return null;

  const participant = certificate.participantes_certificados;
  const participantName = participant
    ? Array.isArray(participant)
      ? participant[0]?.nombre
      : participant.nombre
    : null;
  const participantCedula = participant
    ? Array.isArray(participant)
      ? participant[0]?.cedula
      : participant.cedula
    : null;

  const course = certificate.catalogo_servicios;
  const courseName = course
    ? Array.isArray(course)
      ? course[0]?.nombre
      : course.nombre
    : "Curso";

  const handleConfirm = async () => {
    try {
      setSubmitting(true);
      setError(null);
      const res = await deleteSingleCarnetAction(certificate.id);
      if (!res.success) {
        setError(res.message);
        return;
      }
      onSuccess(res.message);
      onClose();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Error inesperado al eliminar el carnet.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-red-100">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-red-50/40">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-red-100 text-red-700">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900 leading-tight">
                Eliminar Carnet PVC
              </h2>
              <span className="text-[10px] font-bold uppercase tracking-wider text-red-700 bg-red-100 px-1.5 py-0.5 rounded">
                Solo TED
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <p>
              Se eliminará permanentemente <strong>solo el carnet PVC</strong>{" "}
              (dejará de mostrarse en portales, verificación QR y métricas).{" "}
              <strong>El certificado permanecerá activo e intacto.</strong>
            </p>
          </div>

          <div className="bg-gray-50 rounded-xl p-3.5 border border-gray-200 space-y-1.5 text-xs">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block">
                Participante
              </span>
              <p className="font-bold text-gray-900">
                {participantName ? toTitleCase(participantName) : `Certificado #${certificate.id}`}
                {participantCedula ? ` (${participantCedula})` : ""}
              </p>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block">
                Curso
              </span>
              <p className="text-gray-700 font-medium">{courseName}</p>
            </div>
            {certificate.nro_osi && (
              <p className="text-gray-500">OSI: {certificate.nro_osi}</p>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {error}
            </div>
          )}

          <div className="flex gap-3 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={submitting}
              className="flex-1 h-10 rounded-xl font-semibold border-gray-300"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleConfirm}
              disabled={submitting}
              className="flex-1 h-10 rounded-xl font-bold bg-red-600 hover:bg-red-700 text-white"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                  Eliminando...
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4 mr-1.5" />
                  Eliminar Carnet
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
