"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CertificateManagement } from "@/types";
import { generateSingleCarnetAction } from "@/app/actions/carnets";
import { Loader2, X, CreditCard, AlertCircle } from "lucide-react";
import { toTitleCase } from "@/utils/string-utils";

interface GenerateCarnetModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
  certificate?: CertificateManagement | null;
}

export function GenerateCarnetModal({
  isOpen,
  onClose,
  onSuccess,
  certificate,
}: GenerateCarnetModalProps) {
  const [fechaVencimiento, setFechaVencimiento] = useState("");
  const [carnetTitle, setCarnetTitle] = useState("");
  const [carnetSubtitle, setCarnetSubtitle] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const course = certificate?.catalogo_servicios;
  const courseName = course
    ? Array.isArray(course)
      ? course[0]?.nombre
      : course.nombre
    : "";

  useEffect(() => {
    if (isOpen && certificate) {
      const existingExpiry = certificate.fecha_vencimiento
        ? String(certificate.fecha_vencimiento).slice(0, 10)
        : "";
      setFechaVencimiento(existingExpiry);
      setCarnetTitle(courseName || "");
      setCarnetSubtitle("");
      setError(null);
      setSubmitting(false);
    }
  }, [isOpen, certificate?.id, certificate?.fecha_vencimiento, courseName]);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fechaVencimiento.trim()) {
      setError("Debe indicar la fecha de vencimiento del carnet.");
      return;
    }

    try {
      setSubmitting(true);
      setError(null);
      const res = await generateSingleCarnetAction(
        certificate.id,
        fechaVencimiento,
        carnetTitle,
        carnetSubtitle,
      );
      if (res.success) {
        onSuccess(res.message);
        onClose();
      } else {
        setError(res.message);
      }
    } catch (err) {
      console.error("Error generating single carnet:", err);
      setError("Ocurrió un error inesperado al generar el carnet.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-xl shadow-xl border border-gray-200 w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 bg-purple-50/60">
          <div className="flex items-center gap-2.5">
            <div className="bg-purple-100 p-2 rounded-lg">
              <CreditCard className="h-4 w-4 text-purple-700" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900">
                Generar Carnet Individual
              </h3>
              <p className="text-xs text-gray-500">
                Emite un carnet PVC para este participante
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="text-gray-400 hover:text-gray-600 p-1 rounded-md"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="bg-gray-50 rounded-lg p-3 border border-gray-200 space-y-1 text-xs">
            <div className="font-semibold text-gray-900">
              {participantName ? toTitleCase(participantName) : "Participante"}
            </div>
            <div className="text-gray-600 flex flex-wrap gap-x-3 gap-y-0.5">
              {participantCedula && <span>C.I.: {participantCedula}</span>}
              {certificate.nro_osi != null && <span>OSI: {certificate.nro_osi}</span>}
              <span>Nota: {certificate.calificacion}</span>
            </div>
            {courseName && (
              <div className="text-gray-500 truncate">{courseName}</div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="single-carnet-expiry" className="text-xs font-semibold text-gray-700">
              Fecha de Vencimiento <span className="text-red-500">*</span>
            </Label>
            <Input
              id="single-carnet-expiry"
              type="date"
              value={fechaVencimiento}
              onChange={(e) => setFechaVencimiento(e.target.value)}
              required
              disabled={submitting}
              className="h-9 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="single-carnet-title" className="text-xs font-semibold text-gray-700">
              Título en Carnet <span className="text-gray-400 font-normal">(opcional)</span>
            </Label>
            <Input
              id="single-carnet-title"
              type="text"
              value={carnetTitle}
              onChange={(e) => setCarnetTitle(e.target.value)}
              placeholder={courseName || "Ej: TRABAJO EN ALTURAS"}
              disabled={submitting}
              className="h-9 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="single-carnet-subtitle" className="text-xs font-semibold text-gray-700">
              Subtítulo en Carnet <span className="text-gray-400 font-normal">(opcional)</span>
            </Label>
            <Input
              id="single-carnet-subtitle"
              type="text"
              value={carnetSubtitle}
              onChange={(e) => setCarnetSubtitle(e.target.value)}
              placeholder="Ej: 40 HORAS"
              disabled={submitting}
              className="h-9 text-sm"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={submitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting || !fechaVencimiento}
              className="bg-purple-600 hover:bg-purple-700 text-white"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  Generando...
                </>
              ) : (
                <>
                  <CreditCard className="h-3.5 w-3.5 mr-1.5" />
                  Generar Carnet
                </>
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
