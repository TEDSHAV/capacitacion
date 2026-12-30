"use client";

import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import {
  getOrphanCertificateBatches,
  getLegacyCertificatesWithOsi,
  setOrphanBatchVisibility,
  getSedesForEmpresa,
  assignSedeToOrphanBatch,
  getCatalogoCoursesForOrphanBatch,
  assignCourseToOrphanBatch,
} from "@/app/actions/cliente-portal";
import type {
  OrphanBatchSummary,
  LegacyCertificatesOverview,
  EmpresaSedeOption,
  CatalogoCourseOption,
} from "@/types";
import {
  Loader2,
  Eye,
  EyeOff,
  RefreshCw,
  FileStack,
  AlertCircle,
  Search,
  MapPin,
  ChevronDown,
  BookOpen,
  Archive,
  CheckCircle2,
  IdCard,
} from "lucide-react";

type OrphanFilterMode = "all" | "legacy" | "no_course" | "no_sede";
type ActiveTab = "orphans" | "legacy_linked";

interface DropdownPosition {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

function computeDropdownPosition(
  anchor: HTMLElement,
  width: number,
  preferredMaxHeight = 320,
): DropdownPosition {
  const rect = anchor.getBoundingClientRect();
  const gap = 6;
  const padding = 12;
  const spaceBelow = window.innerHeight - rect.bottom - gap - padding;
  const spaceAbove = rect.top - gap - padding;

  const clampedWidth = Math.min(width, window.innerWidth - padding * 2);
  const left = Math.max(
    padding,
    Math.min(rect.left, window.innerWidth - clampedWidth - padding),
  );

  // Flip upward only when below is tight and above has more space
  if (spaceBelow < 220 && spaceAbove > spaceBelow) {
    return {
      bottom: window.innerHeight - rect.top + gap,
      left,
      width: clampedWidth,
      maxHeight: Math.max(160, Math.min(preferredMaxHeight, spaceAbove)),
    };
  }

  return {
    top: rect.bottom + gap,
    left,
    width: clampedWidth,
    maxHeight: Math.max(160, Math.min(preferredMaxHeight, spaceBelow)),
  };
}

export function OrphanBatchesClient() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("orphans");
  const [batches, setBatches] = useState<OrphanBatchSummary[]>([]);
  const [legacyOverview, setLegacyOverview] =
    useState<LegacyCertificatesOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [linkedSearchQuery, setLinkedSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<OrphanFilterMode>("all");

  // Per-row sede dropdown state: which nro_osi is currently open
  const [openSedeNro, setOpenSedeNro] = useState<number | null>(null);
  // Sedes fetched for the company of the currently-open row
  const [sedesForRow, setSedesForRow] = useState<EmpresaSedeOption[]>([]);
  const [sedesLoading, setSedesLoading] = useState(false);
  // Which nro_osi is currently saving a sede change
  const [savingSedeNro, setSavingSedeNro] = useState<number | null>(null);

  // Per-row course dropdown state
  const [openCourseNro, setOpenCourseNro] = useState<number | null>(null);
  const [allCourses, setAllCourses] = useState<CatalogoCourseOption[] | null>(null);
  const [coursesLoading, setCoursesLoading] = useState(false);
  const [courseSearch, setCourseSearch] = useState("");
  const [savingCourseNro, setSavingCourseNro] = useState<number | null>(null);

  // Viewport-anchored fixed position for the active dropdown (avoids overflow clipping & nested scroll lag)
  const [dropdownPos, setDropdownPos] = useState<DropdownPosition | null>(null);
  const activeDropdownRef = useRef<HTMLDivElement | null>(null);

  // Close floating dropdown on resize or external scroll so it never detaches from its anchor
  useEffect(() => {
    if (openSedeNro === null && openCourseNro === null) return;

    const closeAll = () => {
      setOpenSedeNro(null);
      setSedesForRow([]);
      setOpenCourseNro(null);
      setCourseSearch("");
      setDropdownPos(null);
    };

    const handleScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (activeDropdownRef.current && target && activeDropdownRef.current.contains(target)) {
        return; // Allow smooth scrolling inside the dropdown list itself
      }
      closeAll();
    };

    window.addEventListener("resize", closeAll);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("resize", closeAll);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [openSedeNro, openCourseNro]);

  const fetchBatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [orphanResult, legacyResult] = await Promise.all([
        getOrphanCertificateBatches(),
        getLegacyCertificatesWithOsi(),
      ]);

      const errors: string[] = [];
      if (orphanResult.error) {
        errors.push(orphanResult.error);
      } else {
        setBatches(orphanResult.data || []);
      }

      if (legacyResult.error) {
        errors.push(legacyResult.error);
      } else if (legacyResult.data) {
        setLegacyOverview(legacyResult.data);
      }

      if (errors.length > 0) {
        setError(errors.join(" · "));
      }
    } catch (err) {
      setError("Error al cargar los lotes y certificados antiguos");
      console.error(err);
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, []);

  // Auto-load both orphan batches and OSI-linked legacy certificates on mount
  useEffect(() => {
    void fetchBatches();
  }, [fetchBatches]);

  const handleToggle = useCallback(
    async (nroOsi: number, currentVisible: boolean) => {
      setTogglingId(nroOsi);
      try {
        const result = await setOrphanBatchVisibility(nroOsi, currentVisible);
        if (result.success) {
          setBatches((prev) =>
            prev.map((b) =>
              b.nro_osi === nroOsi ? { ...b, visible: !currentVisible } : b,
            ),
          );
        } else {
          setError(result.error || "Error al actualizar la visibilidad");
        }
      } catch (err) {
        setError("Error inesperado");
        console.error(err);
      } finally {
        setTogglingId(null);
      }
    },
    [],
  );

  const handleOpenSedeDropdown = useCallback(
    async (batch: OrphanBatchSummary, anchor: HTMLElement) => {
      // Toggle: if already open for this row, close it.
      if (openSedeNro === batch.nro_osi) {
        setOpenSedeNro(null);
        setSedesForRow([]);
        setDropdownPos(null);
        return;
      }
      setOpenCourseNro(null);
      setCourseSearch("");
      setOpenSedeNro(batch.nro_osi);
      setSedesForRow([]);
      setDropdownPos(computeDropdownPosition(anchor, 240, 320));
      if (!batch.id_empresa) {
        return; // No company → no sedes to fetch
      }
      setSedesLoading(true);
      try {
        const result = await getSedesForEmpresa(batch.id_empresa);
        if (result.error) {
          setError(result.error);
        } else {
          setSedesForRow(result.data || []);
        }
      } catch (err) {
        setError("Error al cargar las sedes");
        console.error(err);
      } finally {
        setSedesLoading(false);
      }
    },
    [openSedeNro],
  );

  const handleAssignSede = useCallback(
    async (nroOsi: number, sedeId: number | null) => {
      setSavingSedeNro(nroOsi);
      setOpenSedeNro(null);
      setDropdownPos(null);
      try {
        const result = await assignSedeToOrphanBatch(nroOsi, sedeId);
        if (result.success) {
          // Update local state: find the sede name from the fetched list.
          const sedeName =
            sedeId === null
              ? null
              : sedesForRow.find((s) => s.id === sedeId)?.nombre_sede ?? null;
          setBatches((prev) =>
            prev.map((b) =>
              b.nro_osi === nroOsi
                ? {
                    ...b,
                    current_sede_id: sedeId,
                    current_sede_name: sedeName,
                  }
                : b,
            ),
          );
        } else {
          setError(result.error || "Error al asignar la sede");
        }
      } catch (err) {
        setError("Error inesperado");
        console.error(err);
      } finally {
        setSavingSedeNro(null);
      }
    },
    [sedesForRow],
  );

  const handleOpenCourseDropdown = useCallback(
    async (batch: OrphanBatchSummary, anchor: HTMLElement) => {
      if (openCourseNro === batch.nro_osi) {
        setOpenCourseNro(null);
        setCourseSearch("");
        setDropdownPos(null);
        return;
      }
      setOpenSedeNro(null);
      setSedesForRow([]);
      setOpenCourseNro(batch.nro_osi);
      setCourseSearch("");
      setDropdownPos(computeDropdownPosition(anchor, 300, 320));
      if (allCourses === null) {
        setCoursesLoading(true);
        try {
          const result = await getCatalogoCoursesForOrphanBatch();
          if (result.error) {
            setError(result.error);
          } else {
            setAllCourses(result.data || []);
          }
        } catch (err) {
          setError("Error al cargar el catálogo de cursos");
          console.error(err);
        } finally {
          setCoursesLoading(false);
        }
      }
    },
    [openCourseNro, allCourses],
  );

  const handleAssignCourse = useCallback(
    async (nroOsi: number, courseId: number | null) => {
      setSavingCourseNro(nroOsi);
      setOpenCourseNro(null);
      setCourseSearch("");
      setDropdownPos(null);
      try {
        const result = await assignCourseToOrphanBatch(nroOsi, courseId);
        if (result.success) {
          const courseName =
            courseId === null
              ? null
              : allCourses?.find((c) => c.id === courseId)?.nombre ?? null;
          setBatches((prev) =>
            prev.map((b) =>
              b.nro_osi === nroOsi
                ? {
                    ...b,
                    current_course_id: courseId,
                    course_name: courseName ?? b.course_name,
                  }
                : b,
            ),
          );
        } else {
          setError(result.error || "Error al asignar el curso");
        }
      } catch (err) {
        setError("Error inesperado");
        console.error(err);
      } finally {
        setSavingCourseNro(null);
      }
    },
    [allCourses],
  );

  const filteredCourseOptions = useMemo(() => {
    if (!allCourses) return [];
    const q = courseSearch.trim().toLowerCase();
    if (!q) return allCourses;
    return allCourses.filter((c) => c.nombre.toLowerCase().includes(q));
  }, [allCourses, courseSearch]);

  const formatDate = (dateString: string) => {
    if (!dateString) return "N/A";
    const date = dateString.includes("T")
      ? new Date(dateString)
      : new Date(dateString + "T12:00:00");
    return date.toLocaleDateString("es-ES");
  };

  const counts = useMemo(() => {
    let totalCerts = 0;
    let legacy = 0;
    let legacyCerts = 0;
    let noCourse = 0;
    let noSede = 0;
    for (const b of batches) {
      totalCerts += b.participant_count;
      if (b.is_legacy) {
        legacy++;
        legacyCerts += b.participant_count;
      }
      if (b.current_course_id === null) noCourse++;
      if (b.current_sede_id === null && b.empresa_has_sedes !== false) noSede++;
    }
    return {
      total: batches.length,
      totalCerts,
      legacy,
      legacyCerts,
      noCourse,
      noSede,
    };
  }, [batches]);

  // Filter batches by mode + search query
  const filteredBatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return batches.filter((b) => {
      if (filterMode === "legacy" && !b.is_legacy) return false;
      if (filterMode === "no_course" && b.current_course_id !== null) return false;
      if (
        filterMode === "no_sede" &&
        (b.current_sede_id !== null || b.empresa_has_sedes === false)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        b.company_name.toLowerCase().includes(q) ||
        b.course_name.toLowerCase().includes(q) ||
        String(b.nro_osi).includes(q)
      );
    });
  }, [batches, filterMode, searchQuery]);

  const filteredCertCount = useMemo(
    () => filteredBatches.reduce((sum, b) => sum + b.participant_count, 0),
    [filteredBatches],
  );

  const filteredLinkedBatches = useMemo(() => {
    const list = legacyOverview?.linkedBatches || [];
    const q = linkedSearchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (b) =>
        b.company_name.toLowerCase().includes(q) ||
        b.course_name.toLowerCase().includes(q) ||
        (b.current_sede_name || "").toLowerCase().includes(q) ||
        String(b.nro_osi).includes(q),
    );
  }, [legacyOverview, linkedSearchQuery]);

  const filteredLinkedCertCount = useMemo(
    () => filteredLinkedBatches.reduce((sum, b) => sum + b.participant_count, 0),
    [filteredLinkedBatches],
  );

  const filteredLinkedCarnetCount = useMemo(
    () => filteredLinkedBatches.reduce((sum, b) => sum + b.carnet_count, 0),
    [filteredLinkedBatches],
  );

  const totalAllLegacyCerts =
    legacyOverview?.totalAllLegacyCerts ?? counts.legacyCerts;
  const totalAllLegacyCarnets = legacyOverview?.totalAllLegacyCarnets ?? 0;
  const linkedBatchesCount = legacyOverview?.linkedBatches.length ?? 0;
  const linkedCertsCount = legacyOverview?.linkedCertsCount ?? 0;
  const linkedCarnetsCount = legacyOverview?.linkedCarnetsCount ?? 0;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2 text-gray-900">
            <FileStack className="w-6 h-6 text-amber-600" />
            Lotes sin OSI y Certificados Antiguos
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Control administrativo de visibilidad para lotes sin OSI en PRISMA y seguimiento total de certificados antiguos (con y sin OSI).
          </p>
        </div>
        <button
          onClick={fetchBatches}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          Actualizar
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <p>{error}</p>
        </div>
      )}

      {loading && !loaded && (
        <div className="flex flex-col items-center justify-center py-16 text-gray-500 gap-3 rounded-lg border border-gray-200 bg-white">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
          <p className="text-sm font-medium">
            Cargando lotes sin OSI y certificados antiguos...
          </p>
        </div>
      )}

      {loaded && (
        <>
          {/* Grand-total summary cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-lg border border-indigo-300 bg-gradient-to-br from-indigo-50 to-white px-4 py-3">
              <p className="text-xs font-semibold text-indigo-800 uppercase tracking-wider flex items-center gap-1.5">
                <Archive className="w-3.5 h-3.5" />
                Total Certificados Antiguos
              </p>
              <p className="mt-1 text-2xl font-bold text-indigo-950">
                {totalAllLegacyCerts.toLocaleString("es-VE")}
              </p>
              <p className="text-xs text-indigo-700/90 mt-0.5">
                {(counts.legacy + linkedBatchesCount).toLocaleString("es-VE")} lote(s) ·{" "}
                {totalAllLegacyCarnets.toLocaleString("es-VE")} carnets
              </p>
            </div>

            <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 px-4 py-3">
              <p className="text-xs font-medium text-indigo-700 uppercase tracking-wider flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5" />
                Antiguos sin OSI
              </p>
              <p className="mt-1 text-2xl font-bold text-indigo-900">
                {counts.legacyCerts.toLocaleString("es-VE")}
              </p>
              <p className="text-xs text-indigo-700/80 mt-0.5">
                en {counts.legacy.toLocaleString("es-VE")} lote(s)
                {legacyOverview
                  ? ` · ${legacyOverview.orphanCarnetsCount.toLocaleString("es-VE")} carnets`
                  : ""}
              </p>
            </div>

            <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 px-4 py-3">
              <p className="text-xs font-medium text-emerald-800 uppercase tracking-wider flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Antiguos con OSI en PRISMA
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-950">
                {linkedCertsCount.toLocaleString("es-VE")}
              </p>
              <p className="text-xs text-emerald-800/80 mt-0.5">
                en {linkedBatchesCount.toLocaleString("es-VE")} lote(s) ·{" "}
                {linkedCarnetsCount.toLocaleString("es-VE")} carnets
              </p>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white px-4 py-3">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">
                Lotes sin OSI (todos)
              </p>
              <p className="mt-1 text-2xl font-bold text-gray-900">
                {counts.total.toLocaleString("es-VE")}
              </p>
              <p className="text-xs text-gray-500 mt-0.5">
                {counts.noCourse.toLocaleString("es-VE")} sin curso ·{" "}
                {counts.noSede.toLocaleString("es-VE")} sin sede
              </p>
            </div>
          </div>

          {/* Tabs */}
          <div className="border-b border-gray-200">
            <nav className="-mb-px flex flex-wrap gap-4" aria-label="Tabs">
              <button
                type="button"
                onClick={() => setActiveTab("orphans")}
                className={`inline-flex items-center gap-2 border-b-2 px-1 py-3 text-sm font-medium transition-colors ${
                  activeTab === "orphans"
                    ? "border-indigo-600 text-indigo-700"
                    : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700"
                }`}
              >
                <FileStack className="w-4 h-4" />
                <span>Sin OSI en PRISMA</span>
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-700">
                  {counts.total} lotes
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("legacy_linked")}
                className={`inline-flex items-center gap-2 border-b-2 px-1 py-3 text-sm font-medium transition-colors ${
                  activeTab === "legacy_linked"
                    ? "border-emerald-600 text-emerald-700"
                    : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700"
                }`}
              >
                <Archive className="w-4 h-4" />
                <span>Antiguos con OSI en PRISMA</span>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                  {linkedBatchesCount} lotes · {linkedCertsCount.toLocaleString("es-VE")} cert.
                </span>
              </button>
            </nav>
          </div>
        </>
      )}

      {loaded && activeTab === "orphans" && batches.length === 0 && !error && (
        <div className="text-center py-12 text-gray-500">
          <FileStack className="w-12 h-12 mx-auto mb-3 text-gray-300" />
          <p>No hay lotes sin OSI. Todos los certificados tienen un OSI válido.</p>
        </div>
      )}

      {loaded && activeTab === "orphans" && batches.length > 0 && (
        <>
          {/* Search bar & filter pills */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por empresa, curso o nro OSI..."
                className="w-full pl-9 pr-4 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterMode("all")}
                className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                  filterMode === "all"
                    ? "bg-gray-900 text-white border-gray-900"
                    : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                }`}
              >
                Todos ({counts.total})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("legacy")}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                  filterMode === "legacy"
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100"
                }`}
              >
                <Archive className="w-3 h-3" />
                Antiguos ({counts.legacy} lotes · {counts.legacyCerts.toLocaleString("es-VE")} cert.)
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("no_course")}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                  filterMode === "no_course"
                    ? "bg-amber-600 text-white border-amber-600"
                    : "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
                }`}
              >
                <BookOpen className="w-3 h-3" />
                Sin curso ({counts.noCourse})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("no_sede")}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                  filterMode === "no_sede"
                    ? "bg-amber-600 text-white border-amber-600"
                    : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                }`}
              >
                <MapPin className="w-3 h-3" />
                Sin sede ({counts.noSede})
              </button>
            </div>

            <span className="text-sm text-gray-500 ml-auto">
              Mostrando {filteredBatches.length} de {batches.length} lote(s) ·{" "}
              {filteredCertCount.toLocaleString("es-VE")} cert.
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    OSI #
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Curso
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Empresa
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Sede
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Participantes
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Fecha Emisión
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Estado
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Acción
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {filteredBatches.map((batch) => (
                  <tr key={batch.nro_osi} className="hover:bg-gray-50 align-top">
                    <td className="px-4 py-3 text-sm font-medium text-gray-900">
                      <div className="flex flex-col items-start gap-1">
                        <span>{batch.nro_osi}</span>
                        {batch.is_legacy && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-indigo-100 text-indigo-700">
                            <Archive className="w-2.5 h-2.5" />
                            Antiguo
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700">
                      <div className="flex flex-col items-start gap-1">
                        <span className="font-medium text-gray-800">{batch.course_name}</span>
                        {batch.current_course_id === null && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800">
                            Sin vincular al catálogo
                          </span>
                        )}
                        <div className="mt-0.5">
                          <button
                            type="button"
                            onClick={(e) => handleOpenCourseDropdown(batch, e.currentTarget)}
                            disabled={savingCourseNro === batch.nro_osi}
                            className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50 hover:text-gray-800 disabled:opacity-40 transition-colors"
                            title="Vincular o cambiar curso del catálogo"
                          >
                            {savingCourseNro === batch.nro_osi ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                            {batch.current_course_id === null ? "Vincular curso" : "Cambiar curso"}
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700">
                      {batch.company_name}
                    </td>
                    <td className="px-4 py-3 text-sm">
                      {/* Current sede badge */}
                      {batch.current_sede_name ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-green-100 text-green-700">
                          <MapPin className="w-3 h-3" />
                          {batch.current_sede_name}
                        </span>
                      ) : batch.empresa_has_sedes === false ? (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-gray-100 text-gray-500"
                          title="Esta empresa no tiene sedes registradas"
                        >
                          No aplica
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-amber-100 text-amber-700">
                          <MapPin className="w-3 h-3" />
                          Sin sede
                        </span>
                      )}
                      {/* Sede selector dropdown — only when company has sedes or one is already assigned */}
                      {(batch.empresa_has_sedes !== false || batch.current_sede_id !== null) && (
                      <div className="mt-1.5">
                        <button
                          type="button"
                          onClick={(e) => handleOpenSedeDropdown(batch, e.currentTarget)}
                          disabled={savingSedeNro === batch.nro_osi || !batch.id_empresa}
                          className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50 hover:text-gray-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                          title={batch.id_empresa ? "Cambiar sede" : "Sin empresa asociada"}
                        >
                          {savingSedeNro === batch.nro_osi ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                          Cambiar
                        </button>
                      </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700">
                      {batch.participant_count}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700">
                      {formatDate(batch.fecha_emision)}
                    </td>
                    <td className="px-4 py-3">
                      {batch.visible ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-green-100 text-green-700">
                          <Eye className="w-3 h-3" />
                          Visible
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-amber-100 text-amber-700">
                          <EyeOff className="w-3 h-3" />
                          Oculto
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => handleToggle(batch.nro_osi, batch.visible)}
                        disabled={togglingId === batch.nro_osi}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                          batch.visible
                            ? "border-red-200 text-red-700 hover:bg-red-50"
                            : "border-green-200 text-green-700 hover:bg-green-50"
                        }`}
                        title={batch.visible ? "Ocultar para cliente" : "Mostrar para cliente"}
                      >
                        {togglingId === batch.nro_osi ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : batch.visible ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            Ocultar
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            Mostrar
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {filteredBatches.length === 0 && (searchQuery || filterMode !== "all") && (
            <div className="text-center py-8 text-gray-500 text-sm">
              No se encontraron lotes con los filtros actuales.
            </div>
          )}
        </>
      )}

      {loaded && activeTab === "legacy_linked" && (
        <div className="space-y-4">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-4 py-3 text-xs text-emerald-900 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 flex-shrink-0" />
            <p>
              Estos certificados antiguos (del sistema anterior) sí tienen un número de OSI registrado en PRISMA. Se muestran aquí como vista de seguimiento para llevar el control total de certificados y carnets antiguos.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={linkedSearchQuery}
                onChange={(e) => setLinkedSearchQuery(e.target.value)}
                placeholder="Buscar por empresa, curso, sede o nro OSI..."
                className="w-full pl-9 pr-4 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
              />
            </div>

            <span className="text-sm text-gray-500 ml-auto">
              Mostrando {filteredLinkedBatches.length} de {linkedBatchesCount} lote(s) ·{" "}
              {filteredLinkedCertCount.toLocaleString("es-VE")} cert. ·{" "}
              {filteredLinkedCarnetCount.toLocaleString("es-VE")} carnets
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    OSI #
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Curso
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Empresa
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Sede
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Certificados
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Carnets
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Fecha Emisión
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {filteredLinkedBatches.map((batch) => (
                  <tr key={batch.nro_osi} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-sm font-medium text-gray-900">
                      <div className="flex items-center gap-2">
                        <span>{batch.nro_osi}</span>
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-emerald-100 text-emerald-800">
                          En PRISMA
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-800 font-medium">
                      {batch.course_name}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700">
                      {batch.company_name}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600">
                      {batch.current_sede_name || (
                        <span className="text-gray-400">Sin sede</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-900 font-semibold text-right">
                      {batch.participant_count}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700 text-right">
                      <span className="inline-flex items-center gap-1 justify-end">
                        <IdCard className="w-3.5 h-3.5 text-gray-400" />
                        {batch.carnet_count}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700">
                      {formatDate(batch.fecha_emision)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {filteredLinkedBatches.length === 0 && (
            <div className="text-center py-8 text-gray-500 text-sm">
              {linkedSearchQuery
                ? "No se encontraron lotes de certificados antiguos con esa búsqueda."
                : "No hay certificados antiguos asociados a OSIs en PRISMA."}
            </div>
          )}
        </div>
      )}

      {/* Click-away overlay to close open dropdowns */}
      {(openSedeNro !== null || openCourseNro !== null) && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => {
            setOpenSedeNro(null);
            setSedesForRow([]);
            setOpenCourseNro(null);
            setCourseSearch("");
            setDropdownPos(null);
          }}
        />
      )}

      {/* Viewport-anchored Sede dropdown (outside table overflow container) */}
      {openSedeNro !== null && dropdownPos && (() => {
        const activeBatch = batches.find((b) => b.nro_osi === openSedeNro);
        if (!activeBatch) return null;
        return (
          <div
            ref={activeDropdownRef}
            style={{
              top: dropdownPos.top,
              bottom: dropdownPos.bottom,
              left: dropdownPos.left,
              width: dropdownPos.width,
              maxHeight: dropdownPos.maxHeight,
            }}
            className="fixed z-50 bg-white border border-gray-200 rounded-lg shadow-xl overflow-y-auto overscroll-contain py-1"
          >
            {sedesLoading ? (
              <div className="px-3 py-2.5 text-xs text-gray-500 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Cargando sedes...
              </div>
            ) : sedesForRow.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-gray-500">
                No hay sedes activas para esta empresa
              </div>
            ) : (
              <>
                {activeBatch.current_sede_id !== null && (
                  <button
                    type="button"
                    onClick={() => handleAssignSede(activeBatch.nro_osi, null)}
                    className="block w-full text-left px-3 py-2 text-xs text-red-600 bg-white hover:bg-red-50 border-b border-gray-100"
                  >
                    Quitar sede
                  </button>
                )}
                {sedesForRow.map((sede) => (
                  <button
                    key={sede.id}
                    type="button"
                    onClick={() => handleAssignSede(activeBatch.nro_osi, sede.id)}
                    className={`block w-full text-left px-3 py-2 text-xs hover:bg-gray-50 transition-colors ${
                      sede.id === activeBatch.current_sede_id
                        ? "font-semibold text-green-700 bg-green-50"
                        : "text-gray-700 bg-white"
                    }`}
                  >
                    {sede.nombre_sede}
                    {sede.id === activeBatch.current_sede_id && " ✓"}
                  </button>
                ))}
              </>
            )}
          </div>
        );
      })()}

      {/* Viewport-anchored Course dropdown (outside table overflow container) */}
      {openCourseNro !== null && dropdownPos && (() => {
        const activeBatch = batches.find((b) => b.nro_osi === openCourseNro);
        if (!activeBatch) return null;
        return (
          <div
            ref={activeDropdownRef}
            style={{
              top: dropdownPos.top,
              bottom: dropdownPos.bottom,
              left: dropdownPos.left,
              width: dropdownPos.width,
            }}
            className="fixed z-50 bg-white border border-gray-200 rounded-lg shadow-xl overflow-hidden flex flex-col"
          >
            <div className="p-2 border-b border-gray-100 bg-white">
              <input
                type="text"
                value={courseSearch}
                onChange={(e) => setCourseSearch(e.target.value)}
                placeholder="Buscar curso..."
                autoFocus
                className="w-full px-2.5 py-1.5 text-xs border border-gray-200 rounded focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
            <div
              style={{ maxHeight: Math.max(120, dropdownPos.maxHeight - 48) }}
              className="overflow-y-auto overscroll-contain py-1"
            >
              {coursesLoading ? (
                <div className="px-3 py-2.5 text-xs text-gray-500 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Cargando cursos...
                </div>
              ) : (
                <>
                  {activeBatch.current_course_id !== null && (
                    <button
                      type="button"
                      onClick={() => handleAssignCourse(activeBatch.nro_osi, null)}
                      className="block w-full text-left px-3 py-2 text-xs text-red-600 bg-white hover:bg-red-50 border-b border-gray-100"
                    >
                      Desvincular curso
                    </button>
                  )}
                  {filteredCourseOptions.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-gray-500">
                      Sin coincidencias
                    </div>
                  ) : (
                    filteredCourseOptions.map((course) => (
                      <button
                        key={course.id}
                        type="button"
                        onClick={() => handleAssignCourse(activeBatch.nro_osi, course.id)}
                        className={`block w-full text-left px-3 py-2 text-xs hover:bg-gray-50 transition-colors ${
                          course.id === activeBatch.current_course_id
                            ? "font-semibold text-green-700 bg-green-50"
                            : "text-gray-700 bg-white"
                        }`}
                      >
                        {course.nombre}
                        {course.id === activeBatch.current_course_id && " ✓"}
                      </button>
                    ))
                  )}
                </>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
