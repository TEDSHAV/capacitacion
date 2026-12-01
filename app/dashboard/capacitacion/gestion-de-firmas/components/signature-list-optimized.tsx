"use client";

import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Trash2, Edit, Check, X, Star, Power, Search, Users, ShieldCheck, ChevronLeft, ChevronRight } from "lucide-react";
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

const CARDS_PER_PAGE = 9;
const MISSING_PER_PAGE = 15;

function PaginationBar({
  total,
  page,
  perPage,
  onPageChange,
}: {
  total: number;
  page: number;
  perPage: number;
  onPageChange: (p: number) => void;
}) {
  const totalPages = Math.ceil(total / perPage);
  if (totalPages <= 1) return null;

  const start = (page - 1) * perPage + 1;
  const end = Math.min(page * perPage, total);

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-4 pt-3 border-t border-gray-100 text-xs text-gray-600">
      <span>
        Mostrando <strong>{start}</strong>–<strong>{end}</strong> de{" "}
        <strong>{total}</strong>
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page === 1}
          className="h-7 px-2 inline-flex items-center gap-1 rounded border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Anterior
        </button>
        <span className="px-2.5 font-medium text-gray-700">
          Página {page} de {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className="h-7 px-2 inline-flex items-center gap-1 rounded border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Siguiente
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export const SignatureListOptimized = ({
  signatures,
  facilitadores,
  onSignatureDeleted,
  refreshKey,
}: SignatureListProps) => {
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<"facilitadores" | "staff">("facilitadores");
  const [searchQuery, setSearchQuery] = useState("");
  const [isComboOpen, setIsComboOpen] = useState(false);
  const [facPage, setFacPage] = useState(1);
  const [missingPage, setMissingPage] = useState(1);
  const [shaActivePage, setShaActivePage] = useState(1);
  const [shaInactivePage, setShaInactivePage] = useState(1);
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

  const normalizeText = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();

  const normalizedQuery = normalizeText(searchQuery);

  const filteredFacilitadoresWithSignatures = useMemo(() => {
    if (!normalizedQuery) return facilitadoresWithSignatures;
    return facilitadoresWithSignatures.filter((item: any) =>
      normalizeText(item.nombre_apellido || "").includes(normalizedQuery),
    );
  }, [facilitadoresWithSignatures, normalizedQuery]);

  const filteredFacilitatorsWithoutSignatures = useMemo(() => {
    if (!normalizedQuery) return facilitatorsWithoutSignatures;
    return facilitatorsWithoutSignatures.filter((f: any) =>
      normalizeText(f.nombre_apellido || "").includes(normalizedQuery),
    );
  }, [facilitatorsWithoutSignatures, normalizedQuery]);

  const filteredActiveSHASignatures = useMemo(() => {
    if (!normalizedQuery) return activeSHASignatures;
    return activeSHASignatures.filter((s: Signature) =>
      normalizeText(s.nombre || "").includes(normalizedQuery),
    );
  }, [activeSHASignatures, normalizedQuery]);

  const filteredInactiveSHASignatures = useMemo(() => {
    if (!normalizedQuery) return inactiveSHASignatures;
    return inactiveSHASignatures.filter((s: Signature) =>
      normalizeText(s.nombre || "").includes(normalizedQuery),
    );
  }, [inactiveSHASignatures, normalizedQuery]);

  useEffect(() => {
    setFacPage(1);
    setMissingPage(1);
    setShaActivePage(1);
    setShaInactivePage(1);
  }, [activeTab, searchQuery]);

  // Unique names for combobox dropdown in the active tab
  const comboNameOptions = useMemo(() => {
    const names =
      activeTab === "facilitadores"
        ? [
            ...facilitadoresWithSignatures.map((i: any) =>
              toTitleCase(i.nombre_apellido || ""),
            ),
            ...facilitatorsWithoutSignatures.map((f: any) =>
              toTitleCase(f.nombre_apellido || ""),
            ),
          ]
        : [
            ...activeSHASignatures.map((s) => s.nombre),
            ...inactiveSHASignatures.map((s) => s.nombre),
          ];
    const unique = Array.from(new Set(names.filter(Boolean))).sort((a, b) =>
      a.localeCompare(b),
    );
    if (!normalizedQuery) return unique;
    return unique.filter((n) => normalizeText(n).includes(normalizedQuery));
  }, [
    activeTab,
    facilitadoresWithSignatures,
    facilitatorsWithoutSignatures,
    activeSHASignatures,
    inactiveSHASignatures,
    normalizedQuery,
  ]);

  const pagedFacilitadoresWithSignatures = filteredFacilitadoresWithSignatures.slice(
    (facPage - 1) * CARDS_PER_PAGE,
    facPage * CARDS_PER_PAGE,
  );
  const pagedFacilitatorsWithoutSignatures =
    filteredFacilitatorsWithoutSignatures.slice(
      (missingPage - 1) * MISSING_PER_PAGE,
      missingPage * MISSING_PER_PAGE,
    );
  const pagedActiveSHASignatures = filteredActiveSHASignatures.slice(
    (shaActivePage - 1) * CARDS_PER_PAGE,
    shaActivePage * CARDS_PER_PAGE,
  );
  const pagedInactiveSHASignatures = filteredInactiveSHASignatures.slice(
    (shaInactivePage - 1) * CARDS_PER_PAGE,
    shaInactivePage * CARDS_PER_PAGE,
  );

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
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <h2 className="text-lg font-semibold text-gray-900">
          Firmas Registradas
        </h2>

        {/* Name Search Combobox */}
        <div className="relative w-full md:w-72">
          <div className="relative">
            <Search className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setIsComboOpen(true);
              }}
              onFocus={() => setIsComboOpen(true)}
              onBlur={() => setTimeout(() => setIsComboOpen(false), 150)}
              placeholder={
                activeTab === "facilitadores"
                  ? "Buscar facilitador por nombre..."
                  : "Buscar personal SHA por nombre..."
              }
              className="w-full h-9 pl-9 pr-8 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setIsComboOpen(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                title="Limpiar búsqueda"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {isComboOpen && comboNameOptions.length > 0 && (
            <div className="absolute z-20 mt-1 w-full max-h-56 overflow-y-auto bg-white border border-gray-200 rounded-md shadow-lg py-1">
              {comboNameOptions.map((name) => (
                <button
                  key={name}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSearchQuery(name);
                    setIsComboOpen(false);
                  }}
                  className="w-full text-left px-3 py-1.5 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-700 truncate"
                >
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Tabs: Facilitadores vs Personal SHA */}
      <div className="flex items-center gap-2 border-b border-gray-200 mb-6">
        <button
          type="button"
          onClick={() => {
            setActiveTab("facilitadores");
            setSearchQuery("");
          }}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px ${
            activeTab === "facilitadores"
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
          }`}
        >
          <Users className="h-4 w-4" />
          <span>Facilitadores</span>
          <span
            className={`px-2 py-0.5 text-xs rounded-full ${
              activeTab === "facilitadores"
                ? "bg-blue-100 text-blue-700"
                : "bg-gray-100 text-gray-600"
            }`}
          >
            {facilitadoresWithSignatures.length + facilitatorsWithoutSignatures.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("staff");
            setSearchQuery("");
          }}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px ${
            activeTab === "staff"
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          <span>Personal SHA (Representante)</span>
          <span
            className={`px-2 py-0.5 text-xs rounded-full ${
              activeTab === "staff"
                ? "bg-blue-100 text-blue-700"
                : "bg-gray-100 text-gray-600"
            }`}
          >
            {activeSHASignatures.length + inactiveSHASignatures.length}
          </span>
        </button>
      </div>

      {/* TAB 1: Facilitators */}
      {activeTab === "facilitadores" && (
        <>
          {filteredFacilitadoresWithSignatures.length > 0 && (
            <div className="mb-8">
              <h3 className="text-md font-medium text-gray-900 mb-4">
                Firmas de Facilitadores
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {pagedFacilitadoresWithSignatures.map((item: any) => (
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
          <PaginationBar
            total={filteredFacilitadoresWithSignatures.length}
            page={facPage}
            perPage={CARDS_PER_PAGE}
            onPageChange={setFacPage}
          />
        </div>
      )}

          {filteredFacilitatorsWithoutSignatures.length > 0 && (
            <div className="mb-8">
              <h3 className="text-md font-medium text-gray-900 mb-4">
                Facilitadores sin Firma
              </h3>
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {pagedFacilitatorsWithoutSignatures.map((facilitador: any) => (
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
                <PaginationBar
                  total={filteredFacilitatorsWithoutSignatures.length}
                  page={missingPage}
                  perPage={MISSING_PER_PAGE}
                  onPageChange={setMissingPage}
                />
              </div>
            </div>
          )}

          {filteredFacilitadoresWithSignatures.length === 0 &&
            filteredFacilitatorsWithoutSignatures.length === 0 && (
              <p className="text-sm text-gray-500 text-center py-8">
                No se encontraron facilitadores con ese nombre.
              </p>
            )}
        </>
      )}

      {/* TAB 2: Staff / Representante SHA */}
      {activeTab === "staff" && (
        <>
          {filteredActiveSHASignatures.length > 0 && (
            <div className="mb-8">
              <h3 className="text-md font-medium text-gray-900 mb-4">
                {signatureTypeLabels["representante_sha"]} - Activos
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {pagedActiveSHASignatures.map((signature: Signature) => (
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
          <PaginationBar
            total={filteredActiveSHASignatures.length}
            page={shaActivePage}
            perPage={CARDS_PER_PAGE}
            onPageChange={setShaActivePage}
          />
        </div>
      )}

          {filteredInactiveSHASignatures.length > 0 && (
            <div className="mb-8">
              <h3 className="text-md font-medium text-gray-900 mb-4">
                {signatureTypeLabels["representante_sha"]} - Inactivos
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {pagedInactiveSHASignatures.map((signature: Signature) => (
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
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      onClick={() =>
                        handleActivate(
                          signature.id.toString(),
                          signature.nombre,
                        )
                      }
                      className="h-8 px-2.5 inline-flex items-center justify-center gap-1.5 bg-green-600 text-white text-xs font-medium rounded-md hover:bg-green-700 transition-colors"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Activar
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
            ))}
          </div>
          <PaginationBar
            total={filteredInactiveSHASignatures.length}
            page={shaInactivePage}
            perPage={CARDS_PER_PAGE}
            onPageChange={setShaInactivePage}
          />
        </div>
      )}

          {filteredActiveSHASignatures.length === 0 &&
            filteredInactiveSHASignatures.length === 0 && (
              <p className="text-sm text-gray-500 text-center py-8">
                No se encontró personal SHA con ese nombre.
              </p>
            )}
        </>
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
