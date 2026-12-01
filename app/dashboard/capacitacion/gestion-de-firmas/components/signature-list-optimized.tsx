"use client";

import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Trash2, Edit, Check, X, Star, Power } from "lucide-react";
import { toTitleCase } from "@/utils/string-utils";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { Signature, Facilitador } from "@/types";
import { getFacilitatorsAction } from "@/app/actions/facilitators-crud";

interface SignatureListProps {
  signatures: Signature[];
  facilitadores: Facilitador[];
  onSignatureDeleted: () => void;
  refreshKey: number;
}

export const SignatureListOptimized = ({
  signatures,
  facilitadores,
  onSignatureDeleted,
  refreshKey,
}: SignatureListProps) => {
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [loading, setLoading] = useState(false);
  const [facilitadoresState, setFacilitadoresState] = useState<Facilitador[]>(
    facilitadores || [],
  );

  // Load facilitadores if not provided
  useEffect(() => {
    if (!facilitadores || facilitadores.length === 0) {
      const loadFacilitadores = async () => {
        try {
          const result = await getFacilitatorsAction();
          if (result.data) {
            setFacilitadoresState(result.data);
          }
        } catch (error) {
          console.error("Error loading facilitadores:", error);
        }
      };
      loadFacilitadores();
    }
  }, [facilitadores]);

  // Update facilitadores when prop changes
  useEffect(() => {
    if (facilitadores && facilitadores.length > 0) {
      setFacilitadoresState(facilitadores);
    }
  }, [facilitadores]);

  // Memoized computations to avoid re-renders
  const signatureData = useMemo(() => {
    if (!signatures || !facilitadoresState) {
      return {
        facilitadoresWithSignatures: [],
        activeSHASignatures: [],
        inactiveSHASignatures: [],
        facilitadoresWithoutSignatures: [],
      };
    }

    // Get facilitators that already have signatures
    const facilitadoresWithSigs = signatures
      .filter((sig) => sig.tipo === "facilitador")
      .map((sig) => {
        const facilitador = facilitadoresState.find(
          (f) => f.firma_id === sig.id,
        );
        return facilitador ? { ...facilitador, signature: sig } : null;
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    // Get facilitators without signatures
    const facilitadoresWithoutSigs = facilitadoresState.filter(
      (f) => !f.firma_id,
    );

    // Get other signature types (representante_sha) - show all regardless of active status
    const otherSigs = signatures.filter((sig) => sig.tipo !== "facilitador");

    // Separate active and inactive SHA signatures
    const activeSigs = otherSigs.filter((sig) => sig.is_active);
    const inactiveSigs = otherSigs.filter((sig) => !sig.is_active);

    return {
      facilitadoresWithSignatures: facilitadoresWithSigs,
      activeSHASignatures: activeSigs,
      inactiveSHASignatures: inactiveSigs,
      facilitadoresWithoutSignatures: facilitadoresWithoutSigs,
    };
  }, [signatures, facilitadoresState]);

  const facilitadoresWithSignatures = signatureData.facilitadoresWithSignatures;
  const activeSHASignatures = signatureData.activeSHASignatures;
  const inactiveSHASignatures = signatureData.inactiveSHASignatures;
  const facilitatorsWithoutSignatures =
    signatureData.facilitadoresWithoutSignatures || [];

  const handleDelete = (id: string) => {
    confirm({
      title: "Eliminar Firma",
      message:
        "¿Estás seguro de que quieres eliminar esta firma? Esta acción es permanente y la firma no podrá verse en certificados nuevos ni existentes.",
      confirmLabel: "Eliminar",
      variant: "danger",
      onConfirm: async () => {
        try {
          setLoading(true);
          const response = await fetch(`/api/signatures/${id}`, {
            method: "DELETE",
          });
          if (!response.ok) throw new Error("Error al eliminar la firma");
          onSignatureDeleted();
        } catch (error) {
          console.error("Delete error:", error);
          alert("Error al eliminar la firma. Por favor intenta de nuevo.");
        } finally {
          setLoading(false);
        }
      },
    });
  };

  const handleSetRepresentanteSha = (id: string, signatureName: string) => {
    confirm({
      title: "Establecer Representante SHA Principal",
      message: `¿Establecer la firma de "${signatureName}" como Representante SHA principal para Capacitación? (Las demás firmas seguirán activas para otros módulos.)`,
      confirmLabel: "Establecer",
      variant: "warning",
      onConfirm: async () => {
        try {
          const response = await fetch(`/api/signatures/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ setRepresentanteSha: true }),
          });
          if (!response.ok) throw new Error("Error al establecer representante SHA");
          onSignatureDeleted();
        } catch (error) {
          console.error("Set representante SHA error:", error);
        }
      },
    });
  };

  const handleActivate = (id: string, signatureName: string) => {
    confirm({
      title: "Activar Firma",
      message: `¿Estás seguro de que quieres activar la firma de "${signatureName}"?`,
      confirmLabel: "Activar",
      variant: "warning",
      onConfirm: async () => {
        try {
          const response = await fetch(`/api/signatures/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ activate: true }),
          });
          if (!response.ok) throw new Error("Error al activar la firma");
          onSignatureDeleted();
        } catch (error) {
          console.error("Activate error:", error);
        }
      },
    });
  };

  const handleDeactivate = (id: string, signatureName: string) => {
    confirm({
      title: "Desactivar Firma",
      message: `¿Estás seguro de que quieres desactivar la firma de "${signatureName}"?`,
      confirmLabel: "Desactivar",
      variant: "warning",
      onConfirm: async () => {
        try {
          const response = await fetch(`/api/signatures/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ activate: false }),
          });
          if (!response.ok) throw new Error("Error al desactivar la firma");
          onSignatureDeleted();
        } catch (error) {
          console.error("Deactivate error:", error);
        }
      },
    });
  };

  const signatureTypeLabels: Record<string, string> = {
    facilitador: "Facilitador",
    representante_sha: "Representante SHA",
  };

  if (loading) {
    return (
      <div className="bg-white border border-gray-200 rounded-lg p-6">
        <div className="flex justify-center items-center h-32">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border border-gray-200 rounded-lg p-6">
      <h2 className="text-lg font-semibold text-gray-900 mb-6">
        Firmas Registradas
      </h2>

      {/* Facilitators with signatures */}
      {facilitadoresWithSignatures.length > 0 && (
        <div className="mb-8">
          <h3 className="text-md font-medium text-gray-900 mb-4">
            Firmas de Facilitadores
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {facilitadoresWithSignatures.map((item: any) => (
              <div
                key={item.signature.id}
                className="border border-gray-200 rounded-lg p-4 hover:shadow-md transition-shadow"
              >
                <div className="aspect-w-4 aspect-h-3 mb-3">
                  {item.signature.imagen_base64 ? (
                    <img
                      src={`data:image/png;base64,${item.signature.imagen_base64}`}
                      alt={`Firma de ${item.nombre_apellido}`}
                      className="w-full h-32 object-contain border border-gray-200 rounded bg-white"
                    />
                  ) : item.signature.url_imagen ? (
                    <img
                      src={item.signature.url_imagen}
                      alt={`Firma de ${item.nombre_apellido}`}
                      className="w-full h-32 object-contain border border-gray-200 rounded bg-white"
                    />
                  ) : (
                    <div className="w-full h-32 flex items-center justify-center border border-gray-200 rounded bg-gray-100 text-gray-400 text-sm">
                      Sin imagen
                    </div>
                  )}
                </div>
                <div className="space-y-2">
                  <p className="font-medium text-gray-900">
                    {toTitleCase(item.nombre_apellido)}
                  </p>
                  <p className="text-sm text-gray-500">
                    {item.email || "Sin email"}
                  </p>
                  <p className="text-sm text-gray-500">
                    {new Date(item.signature.fecha_creacion).toLocaleDateString(
                      "es-ES",
                    )}
                  </p>
                  <button
                    onClick={() => handleDelete(item.signature.id.toString())}
                    disabled={loading}
                    className="w-full px-3 py-1 bg-red-600 text-white text-sm rounded hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {loading ? "Eliminando..." : "Eliminar"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active SHA Signatures */}
      {activeSHASignatures.length > 0 && (
        <div className="mb-8">
          <h3 className="text-md font-medium text-gray-900 mb-4">
            {signatureTypeLabels["representante_sha"]} - Activos
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {activeSHASignatures.map((signature: Signature) => (
              <div
                key={signature.id}
                className="border border-green-200 rounded-lg p-4 hover:shadow-md transition-shadow bg-green-50"
              >
                <div className="aspect-w-4 aspect-h-3 mb-3">
                  {signature.imagen_base64 ? (
                    <img
                      src={`data:image/png;base64,${signature.imagen_base64}`}
                      alt={`Firma de ${signature.nombre}`}
                      className="w-full h-32 object-contain border border-gray-200 rounded bg-white"
                    />
                  ) : signature.url_imagen ? (
                    <img
                      src={signature.url_imagen}
                      alt={`Firma de ${signature.nombre}`}
                      className="w-full h-32 object-contain border border-gray-200 rounded bg-white"
                    />
                  ) : (
                    <div className="w-full h-32 flex items-center justify-center border border-gray-200 rounded bg-gray-100 text-gray-400 text-sm">
                      Sin imagen
                    </div>
                  )}
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium text-gray-900">
                      {signature.nombre}
                    </p>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {signature.es_representante_sha && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-800 border border-blue-200">
                          Principal SHA
                        </span>
                      )}
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">
                        Activo
                      </span>
                    </div>
                  </div>
                  <p className="text-sm text-gray-500">
                    {new Date(signature.fecha_creacion).toLocaleDateString(
                      "es-ES",
                    )}
                  </p>
                  <div className="space-y-2 pt-1">
                    {!signature.es_representante_sha && (
                      <button
                        onClick={() =>
                          handleSetRepresentanteSha(
                            signature.id.toString(),
                            signature.nombre,
                          )
                        }
                        disabled={loading}
                        className="w-full h-8 px-3 inline-flex items-center justify-center gap-1.5 bg-blue-600 text-white text-xs font-medium rounded-md shadow-xs hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Usar esta firma como Representante SHA en Capacitación sin desactivar las demás"
                      >
                        <Star className="h-3.5 w-3.5" />
                        Establecer como Principal
                      </button>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() =>
                          handleDeactivate(
                            signature.id.toString(),
                            signature.nombre,
                          )
                        }
                        disabled={loading}
                        className="h-8 px-2.5 inline-flex items-center justify-center gap-1.5 bg-white border border-amber-300 text-amber-700 text-xs font-medium rounded-md hover:bg-amber-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Power className="h-3.5 w-3.5" />
                        Desactivar
                      </button>
                      <button
                        onClick={() => handleDelete(signature.id.toString())}
                        disabled={loading}
                        className="h-8 px-2.5 inline-flex items-center justify-center gap-1.5 bg-white border border-red-200 text-red-600 text-xs font-medium rounded-md hover:bg-red-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {loading ? "Eliminando..." : "Eliminar"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Inactive SHA Signatures */}
      {inactiveSHASignatures.length > 0 && (
        <div className="mb-8">
          <h3 className="text-md font-medium text-gray-900 mb-4">
            {signatureTypeLabels["representante_sha"]} - Inactivos
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {inactiveSHASignatures.map((signature: Signature) => (
              <div
                key={signature.id}
                className="border border-gray-200 rounded-lg p-4 hover:shadow-md transition-shadow bg-gray-50"
              >
                <div className="aspect-w-4 aspect-h-3 mb-3">
                  {signature.imagen_base64 ? (
                    <img
                      src={`data:image/png;base64,${signature.imagen_base64}`}
                      alt={`Firma de ${signature.nombre}`}
                      className="w-full h-32 object-contain border border-gray-200 rounded bg-white opacity-75"
                    />
                  ) : signature.url_imagen ? (
                    <img
                      src={signature.url_imagen}
                      alt={`Firma de ${signature.nombre}`}
                      className="w-full h-32 object-contain border border-gray-200 rounded bg-white opacity-75"
                    />
                  ) : (
                    <div className="w-full h-32 flex items-center justify-center border border-gray-200 rounded bg-gray-100 text-gray-400 text-sm opacity-75">
                      Sin imagen
                    </div>
                  )}
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-medium text-gray-700">
                      {signature.nombre}
                    </p>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-800">
                      Inactivo
                    </span>
                  </div>
                  <p className="text-sm text-gray-500">
                    {new Date(signature.fecha_creacion).toLocaleDateString(
                      "es-ES",
                    )}
                  </p>
                  <div className="flex space-x-2">
                    <button
                      onClick={() =>
                        handleActivate(
                          signature.id.toString(),
                          signature.nombre,
                        )
                      }
                      className="flex-1 px-3 py-1 bg-green-600 text-white text-sm rounded hover:bg-green-700 transition-colors"
                    >
                      Activar
                    </button>
                    <button
                      onClick={() => handleDelete(signature.id.toString())}
                      disabled={loading}
                      className="flex-1 px-3 py-1 bg-red-600 text-white text-sm rounded hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {loading ? "Eliminando..." : "Eliminar"}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Facilitators without signatures */}
      {facilitatorsWithoutSignatures.length > 0 && (
        <div className="mb-8">
          <h3 className="text-md font-medium text-gray-900 mb-4">
            Facilitadores sin Firma
          </h3>
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {facilitatorsWithoutSignatures.map((facilitador: any) => (
                <div
                  key={facilitador.id}
                  className="flex items-center space-x-3 p-2 bg-white rounded border border-amber-100"
                >
                  <div className="w-2 h-2 rounded-full bg-amber-400"></div>
                  <span className="text-sm text-gray-700">
                    {toTitleCase(facilitador.nombre_apellido || "")}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-xs text-amber-700 mt-3">
              Estos facilitadores aún no tienen firma registrada.
            </p>
          </div>
        </div>
      )}

      {confirmDialog}

      {/* Empty state */}
      {signatures.length === 0 && facilitadores.length === 0 && (
        <div className="text-center py-12">
          <svg
            className="mx-auto h-12 w-12 text-gray-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
            />
          </svg>
          <p className="mt-2 text-gray-500">No hay firmas registradas</p>
          {facilitadores.length === 0 && (
            <p className="text-sm text-gray-400 mt-1">
              Primero registra algunos facilitadores para poder agregar sus
              firmas.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
