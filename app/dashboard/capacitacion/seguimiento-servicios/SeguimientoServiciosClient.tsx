"use client";

import { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import {
  Search,
  Loader2,
  Briefcase,
  ChevronDown,
  ChevronRight,
  Calendar,
  Building2,
  Layers,
  Filter,
  X,
  User,
  Clock,
  CalendarClock,
  AlertCircle,
  FileText,
  MessageSquare,
  MapPin,
  Landmark,
  CheckCircle2,
  Paperclip,
  Award,
  XCircle,
  Pencil,
} from "lucide-react";
import type { OSIManagement, OSISesion, OSIFilters, OSIStatus } from "@/types";
import { cachePortalData } from "@/lib/offline/portal-data-cache";
import {
  getAllProcesoStepsBatch,
  toggleUnifiedStep,
  ensureAllProcesoStepsExist,
  getSeguimientoPageData,
  toggleAttachmentReceived,
  unmarkEnProcesoStep,
  markEnProcesoStep,
  updateExecutionDateStep,
  restoreRescheduledToActivos,
  setMaterialEnvioStep,
  type ProcesoStepRecord,
} from "@/app/actions/capacitacion-proceso-steps";
import { ALL_STEPS, PLANIFICACION_STEPS, EJECUCION_STEPS } from "@/lib/proceso-steps";
import { isShaLocation } from "@/lib/constants/salones";
import ProcesoStepsTimeline from "../components/proceso-steps-timeline";
import OSIPagination from "../gestion-osi/components/osi-pagination";
import ListaAsistenciaPreview from "./components/lista-asistencia-preview";
import FacilitadorUploadsAuditModal from "./components/FacilitadorUploadsAuditModal";
import EjecucionOsiModal from "./components/EjecucionOsiModal";
import MaterialEnvioModal from "./components/MaterialEnvioModal";
import { OsiPreviewModal } from "@/components/osi/OsiPreviewModal";
import OsiCommentsSheet from "@/components/osi/OsiCommentsSheet";
import { formatDateOnly } from "@/lib/format-date";
import { OsiAuditModal } from "../auditoria-soportes/components/OsiAuditModal";

interface FilterOptions {
  companies: { id_empresa: number; nombre_empresa: string }[];
  ejecutivos: string[];
  statuses: OSIStatus[];
}

interface SeguimientoServiciosClientProps {
  initialOsis: OSIManagement[];
  initialTotalCount: number;
  initialStepsByOsi?: Record<string, Record<string, Record<string, ProcesoStepRecord>>>;
  initialSessionsByOsi?: Record<string, OSISesion[]>;
  initialRescheduledOsiIds?: number[];
  initialNoEjecutadasOsiIds?: number[];
  filterOptions?: FilterOptions;
  statuses?: OSIStatus[];
}

// --- Module-level cache (survives client-side navigation) ---
type CacheKey = string;
interface CacheEntry {
  osis: OSIManagement[];
  totalCount: number;
  stepsPlain: Record<string, Record<string, Record<string, ProcesoStepRecord>>>;
  sessionsPlain: Record<string, OSISesion[]>;
  timestamp: number;
}
const moduleCache = new Map<CacheKey, CacheEntry>();
const MAX_CACHE = 25;
const STALE_TIME_MS = 30_000; // 30 seconds freshness window

export function clearSeguimientoCache(): void {
  moduleCache.clear();
}

function cacheKey(
  filters: OSIFilters,
  searchQuery: string,
  page: number,
  itemsPerPage: number,
  filterMode: string,
  rescheduledCount: number,
  noEjecutadasCount: number = 0,
  stepFilter: string = "",
): CacheKey {
  return JSON.stringify({
    filters,
    searchQuery: searchQuery.trim(),
    page,
    itemsPerPage,
    filterMode,
    rescheduledCount,
    noEjecutadasCount,
    stepFilter: stepFilter.trim(),
  });
}

function plainToStepsMap(
  plain?: Record<string, Record<string, Record<string, ProcesoStepRecord>>>,
): Map<number, Map<number, Record<string, ProcesoStepRecord>>> {
  const map = new Map<number, Map<number, Record<string, ProcesoStepRecord>>>();
  if (!plain) return map;
  for (const [osiIdStr, sessionObj] of Object.entries(plain)) {
    const osiId = Number(osiIdStr);
    const sessionMap = new Map<number, Record<string, ProcesoStepRecord>>();
    for (const [nroSesionStr, steps] of Object.entries(sessionObj)) {
      sessionMap.set(Number(nroSesionStr), steps);
    }
    map.set(osiId, sessionMap);
  }
  return map;
}

function plainToSessionsMap(
  plain?: Record<string, OSISesion[]>,
): Map<number, OSISesion[]> {
  const map = new Map<number, OSISesion[]>();
  if (!plain) return map;
  for (const [osiIdStr, sessions] of Object.entries(plain)) {
    map.set(Number(osiIdStr), sessions);
  }
  return map;
}

function getNextSessionDate(sessions: OSISesion[]): string | null {
  if (!sessions.length) return null;
  const now = new Date();
  const upcoming = sessions
    .filter((s) => s.fecha)
    .sort((a, b) => new Date(a.fecha!).getTime() - new Date(b.fecha!).getTime());
  const next = upcoming.find((s) => new Date(s.fecha!).getTime() >= now.getTime());
  return (next || upcoming[upcoming.length - 1])?.fecha ?? null;
}

export default function SeguimientoServiciosClient({
  initialOsis,
  initialTotalCount,
  initialStepsByOsi,
  initialSessionsByOsi,
  initialRescheduledOsiIds = [],
  initialNoEjecutadasOsiIds = [],
  filterOptions,
  statuses = [],
}: SeguimientoServiciosClientProps) {
  const [filterMode, setFilterMode] = useState<"todos" | "activos" | "reagendados" | "no_ejecutados">("todos");
  const [rescheduledOsiIds, setRescheduledOsiIds] = useState<number[]>(initialRescheduledOsiIds);
  const [noEjecutadasOsiIds, setNoEjecutadasOsiIds] = useState<number[]>(initialNoEjecutadasOsiIds);
  const [executionModal, setExecutionModal] = useState<{
    osiId: number;
    nroOsi: string;
    nroSesion: number;
    empresa?: string;
    servicio?: string;
    direccion?: string;
    sede?: string;
    stepRecord?: ProcesoStepRecord | null;
  } | null>(null);

  const [materialEnvioModal, setMaterialEnvioModal] = useState<{
    osiId: number;
    nroOsi: string;
    nroSesion: number;
    empresa?: string;
    servicio?: string;
    stepRecord?: ProcesoStepRecord | null;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const fetchRequestIdRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const prefetchAbortRef = useRef<AbortController | null>(null);
  const [osis, setOsis] = useState<OSIManagement[]>(initialOsis);
  const [totalCount, setTotalCount] = useState(initialTotalCount);
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState<OSIFilters>({});
  const [stepFilter, setStepFilter] = useState<string>("");
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  // osiId → nroSesion → stepKey → record
  const [stepsByOsi, setStepsByOsi] = useState<
    Map<number, Map<number, Record<string, ProcesoStepRecord>>>
  >(() => plainToStepsMap(initialStepsByOsi));
  // osiId → sessions[]
  const [sessionsByOsi, setSessionsByOsi] = useState<Map<number, OSISesion[]>>(() =>
    plainToSessionsMap(initialSessionsByOsi),
  );
  const [expandedOsi, setExpandedOsi] = useState<number | null>(null);
  const [selectedSession, setSelectedSession] = useState<Map<number, number>>(new Map());
  const [seeding, setSeeding] = useState<number | null>(null);
  const [previewOsi, setPreviewOsi] = useState<{ osiId: number; nroOsi: string; nroSesion?: number; category?: string; title?: string; showReceivedToggle?: boolean } | null>(null);
  const [osiFormatoPreview, setOsiFormatoPreview] = useState<{ osiId: number; nroOsi: string } | null>(null);
  const [commentsOsi, setCommentsOsi] = useState<{ osiId: number; nroOsi: string; servicio?: string } | null>(null);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [auditWorkspaceOsiId, setAuditWorkspaceOsiId] = useState<number | null>(null);
  const isFirstRender = useRef(true);
  const hasInitialized = useRef(false);

  // Searchable Empresa combobox state
  const [localCompany, setLocalCompany] = useState(filters.companyName || "");
  const [companyDropdownOpen, setCompanyDropdownOpen] = useState(false);
  const [companySelectedIndex, setCompanySelectedIndex] = useState(0);
  const companyDropdownRef = useRef<HTMLDivElement>(null);

  // Cache of all fetched OSIs for instant client-side search
  const cachedOsisRef = useRef<OSIManagement[]>(initialOsis);

  // Manual or post-mutation refresh trigger
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // Seed moduleCache with initial SSR data if present
  if (initialOsis && initialOsis.length > 0) {
    const initialKey = cacheKey({}, "", 1, 10, "todos", initialRescheduledOsiIds?.length || 0, initialNoEjecutadasOsiIds?.length || 0, "");
    if (!moduleCache.has(initialKey)) {
      moduleCache.set(initialKey, {
        osis: initialOsis,
        totalCount: initialTotalCount ?? initialOsis.length,
        stepsPlain: initialStepsByOsi || {},
        sessionsPlain: initialSessionsByOsi || {},
        timestamp: Date.now(),
      });
    }
  }

  // --- Synchronous cache swap: runs before paint so cached pages appear instantly ---
  useLayoutEffect(() => {
    const key = cacheKey(filters, searchQuery, currentPage, itemsPerPage, filterMode, rescheduledOsiIds.length, noEjecutadasOsiIds.length, stepFilter);
    const cached = moduleCache.get(key);
    if (cached) {
      setOsis(cached.osis);
      setTotalCount(cached.totalCount);
      setStepsByOsi(plainToStepsMap(cached.stepsPlain));
      setSessionsByOsi(plainToSessionsMap(cached.sessionsPlain));
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, searchQuery, currentPage, itemsPerPage, filterMode, rescheduledOsiIds.length, noEjecutadasOsiIds.length, stepFilter, refreshTrigger]);

  // Cache initial RSC data for offline use
  useEffect(() => {
    if (!hasInitialized.current) {
      hasInitialized.current = true;
      cachePortalData("dash_seguimiento", "dash_seguimiento", {
        osis: initialOsis,
        totalCount: initialTotalCount,
        stepsByOsi: initialStepsByOsi,
        sessionsByOsi: initialSessionsByOsi,
        filterOptions,
        statuses,
      }).catch(() => {});
    }
  }, [initialOsis, initialTotalCount, initialStepsByOsi, initialSessionsByOsi, filterOptions, statuses]);

  // Debounce search input → searchQuery (sent to server)
  useEffect(() => {
    // Cancel any background prefetch as soon as user starts typing
    prefetchAbortRef.current?.abort();
    const t = setTimeout(() => {
      setSearchQuery(searchInput);
      setCurrentPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      setSearchQuery(searchInput);
      setCurrentPage(1);
    }
  };

  // Step filter is now handled server-side across the entire dataset, supporting true counts & pagination
  const filteredOsis = osis;

  // Derive unique course/servicio options from cached OSIs
  const courseOptions = useMemo(() => {
    const set = new Set<string>();
    for (const o of cachedOsisRef.current) {
      if (o.servicio) set.add(o.servicio);
    }
    return Array.from(set).sort();
  }, [osis]);

  // Filtered company suggestions for the searchable Empresa combobox (max 10)
  const filteredCompanies = useMemo(() => {
    const q = localCompany.toLowerCase().trim();
    const list = filterOptions?.companies ?? [];
    if (!q) return list.slice(0, 10);
    return list.filter((c) => c.nombre_empresa.toLowerCase().includes(q)).slice(0, 10);
  }, [filterOptions, localCompany]);

  // Sync local company input when the filter is cleared externally (e.g. "Limpiar")
  useEffect(() => {
    setLocalCompany(filters.companyName || "");
  }, [filters.companyName]);

  // Close company dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        companyDropdownRef.current &&
        !companyDropdownRef.current.contains(e.target as Node)
      ) {
        setCompanyDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleCompanySelect = useCallback((name: string) => {
    setLocalCompany(name);
    setCompanyDropdownOpen(false);
    setCompanySelectedIndex(0);
    setFilters((prev) => ({ ...prev, companyName: name || undefined }));
    setCurrentPage(1);
  }, []);

  const handleCompanyKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (filteredCompanies.length > 0) {
          setCompanyDropdownOpen(true);
          setCompanySelectedIndex((prev) => {
            const safePrev = Math.min(prev, filteredCompanies.length - 1);
            return safePrev < filteredCompanies.length - 1 ? safePrev + 1 : 0;
          });
        }
        break;
      case "ArrowUp":
        e.preventDefault();
        if (filteredCompanies.length > 0) {
          setCompanyDropdownOpen(true);
          setCompanySelectedIndex((prev) => {
            const safePrev = Math.min(prev, filteredCompanies.length - 1);
            return safePrev > 0 ? safePrev - 1 : filteredCompanies.length - 1;
          });
        }
        break;
      case "Enter":
        if (companyDropdownOpen && filteredCompanies[companySelectedIndex]) {
          e.preventDefault();
          handleCompanySelect(filteredCompanies[companySelectedIndex].nombre_empresa);
        }
        break;
      case "Escape":
        e.preventDefault();
        setCompanyDropdownOpen(false);
        setCompanySelectedIndex(0);
        break;
      case "Tab":
        setCompanyDropdownOpen(false);
        break;
    }
  };

  const handlePageChange = useCallback((page: number) => setCurrentPage(page), []);
  const handleItemsPerPageChange = useCallback((n: number) => {
    setItemsPerPage(n);
    setCurrentPage(1);
  }, []);

  const fetchOSIs = useCallback(async () => {
    // Abort any superseded filter request or background prefetch immediately
    fetchAbortRef.current?.abort();
    prefetchAbortRef.current?.abort();

    const key = cacheKey(filters, searchQuery, currentPage, itemsPerPage, filterMode, rescheduledOsiIds.length, noEjecutadasOsiIds.length, stepFilter);
    const cached = moduleCache.get(key);

    // If cache entry is fresh (< 30s) and this is not a forced refresh, reuse without network call
    const isFresh = cached && (Date.now() - cached.timestamp < STALE_TIME_MS);
    if (isFresh && refreshTrigger === 0) {
      setOsis(cached.osis);
      setTotalCount(cached.totalCount);
      setStepsByOsi(plainToStepsMap(cached.stepsPlain));
      setSessionsByOsi(plainToSessionsMap(cached.sessionsPlain));
      setLoading(false);
      setIsFetching(false);
      return;
    }

    const requestId = ++fetchRequestIdRef.current;
    const controller = new AbortController();
    fetchAbortRef.current = controller;

    if (!cached) {
      setIsFetching(true);
      if (osis.length === 0) {
        setLoading(true);
      }
    }

    try {
      const filterPayload: OSIFilters = {
        ...filters,
        search: searchQuery.trim() || undefined,
        stepKey: stepFilter.trim() || undefined,
      };

      if (filterMode === "reagendados") {
        filterPayload.includeOsiIds = rescheduledOsiIds;
      } else if (filterMode === "no_ejecutados") {
        filterPayload.includeOsiIds = noEjecutadasOsiIds;
      } else if (filterMode === "activos") {
        const excluded = Array.from(new Set([...rescheduledOsiIds, ...noEjecutadasOsiIds]));
        if (excluded.length > 0) {
          filterPayload.excludeOsiIds = excluded;
        }
      }

      // Fetch via API route (bypasses Next.js's sequential Server Action queue and supports AbortController)
      const res = await fetch("/api/capacitacion/seguimiento", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filters: filterPayload,
          page: currentPage,
          limit: itemsPerPage,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const pageData = (await res.json()) as Awaited<ReturnType<typeof getSeguimientoPageData>>;

      // Discard stale responses from superseded filter/search requests
      if (controller.signal.aborted || requestId !== fetchRequestIdRef.current) return;

      setOsis(pageData.osis);
      setTotalCount(pageData.totalCount);
      setStepsByOsi(plainToStepsMap(pageData.stepsPlain));
      setSessionsByOsi(plainToSessionsMap(pageData.sessionsPlain));

      // Accumulate fetched OSIs into cache (dedup by id_osi) for service dropdown
      const existingIds = new Set(cachedOsisRef.current.map((o) => o.id_osi));
      const newOnes = pageData.osis.filter((o) => !existingIds.has(o.id_osi));
      if (newOnes.length > 0) {
        cachedOsisRef.current = [...cachedOsisRef.current, ...newOnes];
      }

      // Store in moduleCache
      moduleCache.set(key, {
        osis: pageData.osis,
        totalCount: pageData.totalCount,
        stepsPlain: pageData.stepsPlain,
        sessionsPlain: pageData.sessionsPlain,
        timestamp: Date.now(),
      });
      if (moduleCache.size > MAX_CACHE) {
        const firstKey = moduleCache.keys().next().value;
        if (firstKey) moduleCache.delete(firstKey);
      }

      // Persist to Dexie for offline access
      cachePortalData("dash_seguimiento", "dash_seguimiento", {
        osis: pageData.osis,
        totalCount: pageData.totalCount,
        stepsByOsi: pageData.stepsPlain,
        sessionsByOsi: pageData.sessionsPlain,
        filterOptions,
        statuses,
      }).catch(() => {});
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      console.error("Error fetching OSIs for seguimiento:", err);
    } finally {
      if (requestId === fetchRequestIdRef.current) {
        setLoading(false);
        setIsFetching(false);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, searchQuery, currentPage, itemsPerPage, filterMode, rescheduledOsiIds, noEjecutadasOsiIds, stepFilter, refreshTrigger, filterOptions, statuses]);

  // Re-fetch when filters, search, page, or tab changes (skip first render — server already loaded)
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    fetchOSIs();
  }, [fetchOSIs]);

  // --- Prefetch next page in the background (only when idle & not typing/fetching) ---
  useEffect(() => {
    if (loading || isFetching || searchInput !== searchQuery) return;
    const totalPages = Math.ceil(totalCount / itemsPerPage);
    if (currentPage >= totalPages) return;
    const nextPage = currentPage + 1;
    const nextKey = cacheKey(filters, searchQuery, nextPage, itemsPerPage, filterMode, rescheduledOsiIds.length, noEjecutadasOsiIds.length, stepFilter);
    if (moduleCache.has(nextKey)) return;

    const controller = new AbortController();
    prefetchAbortRef.current = controller;

    const timer = setTimeout(async () => {
      if (controller.signal.aborted) return;
      try {
        const filterPayload: OSIFilters = {
          ...filters,
          search: searchQuery.trim() || undefined,
          stepKey: stepFilter.trim() || undefined,
        };
        if (filterMode === "reagendados") {
          filterPayload.includeOsiIds = rescheduledOsiIds;
        } else if (filterMode === "no_ejecutados") {
          filterPayload.includeOsiIds = noEjecutadasOsiIds;
        } else if (filterMode === "activos") {
          const excluded = Array.from(new Set([...rescheduledOsiIds, ...noEjecutadasOsiIds]));
          if (excluded.length > 0) {
            filterPayload.excludeOsiIds = excluded;
          }
        }

        const res = await fetch("/api/capacitacion/seguimiento", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filters: filterPayload,
            page: nextPage,
            limit: itemsPerPage,
          }),
          signal: controller.signal,
        });
        if (!res.ok || controller.signal.aborted) return;

        const pageData = (await res.json()) as Awaited<ReturnType<typeof getSeguimientoPageData>>;
        if (controller.signal.aborted) return;

        moduleCache.set(nextKey, {
          osis: pageData.osis,
          totalCount: pageData.totalCount,
          stepsPlain: pageData.stepsPlain,
          sessionsPlain: pageData.sessionsPlain,
          timestamp: Date.now(),
        });
        if (moduleCache.size > MAX_CACHE) {
          const firstKey = moduleCache.keys().next().value;
          if (firstKey) moduleCache.delete(firstKey);
        }
      } catch {
        // Silently ignore aborted or failed background prefetches
      }
    }, 1200);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [currentPage, totalCount, itemsPerPage, filters, searchQuery, searchInput, filterMode, rescheduledOsiIds.length, rescheduledOsiIds, noEjecutadasOsiIds, stepFilter, loading, isFetching]);

  const handleToggleStep = useCallback(
    async (
      osiId: number,
      nroSesion: number,
      stepKey: string,
      notes?: string,
      metadata?: Record<string, unknown>,
    ) => {
      const result = await toggleUnifiedStep(osiId, stepKey, nroSesion, notes, metadata);
      if (result.success) {
        setStepsByOsi((prev) => {
          const newMap = new Map(prev);
          const osiMap = newMap.get(osiId) || new Map();
          const sessionMap = osiMap.get(nroSesion) || {};
          const existing = sessionMap[stepKey];
          const updatedSessionMap: Record<string, ProcesoStepRecord> = {
            ...sessionMap,
            [stepKey]: {
              ...existing,
              osi_id: osiId,
              nro_sesion: nroSesion,
              phase: existing?.phase ?? "ejecucion",
              step_key: stepKey,
              id: existing?.id ?? 0,
              completed: result.completed!,
              completed_at: result.completed ? new Date().toISOString() : null,
              completed_by: existing?.completed_by ?? null,
              notes: result.completed ? (notes ?? existing?.notes ?? null) : null,
              step_metadata: result.completed
                ? (metadata
                    ? { ...((existing?.step_metadata as Record<string, unknown>) || {}), ...metadata }
                    : (notes?.trim() ? { guia: notes.trim() } : existing?.step_metadata ?? null))
                : null,
            },
          };

          // If marking this post-service step triggered guard clause to auto-complete en_proceso
          if (result.autoCompletedEnProceso) {
            const existingEnProceso = sessionMap["en_proceso"];
            updatedSessionMap["en_proceso"] = {
              ...existingEnProceso,
              osi_id: osiId,
              nro_sesion: nroSesion,
              phase: "ejecucion",
              step_key: "en_proceso",
              id: existingEnProceso?.id ?? 0,
              completed: true,
              completed_at: new Date().toISOString(),
              completed_by: existingEnProceso?.completed_by ?? null,
              notes: existingEnProceso?.notes ?? null,
              step_metadata: {
                ...((existingEnProceso?.step_metadata as Record<string, unknown>) || {}),
                auto_completed_by_guard: true,
                unmarked_by_user: false,
              },
            };
          }

          osiMap.set(nroSesion, updatedSessionMap);
          newMap.set(osiId, osiMap);
          return newMap;
        });

        // Update moduleCache for current key in place so returning to this page retains the toggle
        const currentKey = cacheKey(filters, searchQuery, currentPage, itemsPerPage, filterMode, rescheduledOsiIds.length, noEjecutadasOsiIds.length, stepFilter);
        const entry = moduleCache.get(currentKey);
        if (entry) {
          const osiKey = String(osiId);
          const sesKey = String(nroSesion);
          if (!entry.stepsPlain[osiKey]) entry.stepsPlain[osiKey] = {};
          if (!entry.stepsPlain[osiKey][sesKey]) entry.stepsPlain[osiKey][sesKey] = {};
          const existing = entry.stepsPlain[osiKey][sesKey][stepKey];
          entry.stepsPlain[osiKey][sesKey][stepKey] = {
            ...existing,
            osi_id: osiId,
            nro_sesion: nroSesion,
            phase: existing?.phase ?? "ejecucion",
            step_key: stepKey,
            id: existing?.id ?? 0,
            completed: result.completed!,
            completed_at: result.completed ? new Date().toISOString() : null,
            completed_by: existing?.completed_by ?? null,
            notes: result.completed ? (notes ?? existing?.notes ?? null) : null,
            step_metadata: result.completed
              ? (metadata
                  ? { ...((existing?.step_metadata as Record<string, unknown>) || {}), ...metadata }
                  : (notes?.trim() ? { guia: notes.trim() } : existing?.step_metadata ?? null))
              : null,
          };
          if (result.autoCompletedEnProceso) {
            const existingEnProceso = entry.stepsPlain[osiKey][sesKey]["en_proceso"];
            entry.stepsPlain[osiKey][sesKey]["en_proceso"] = {
              ...existingEnProceso,
              osi_id: osiId,
              nro_sesion: nroSesion,
              phase: "ejecucion",
              step_key: "en_proceso",
              id: existingEnProceso?.id ?? 0,
              completed: true,
              completed_at: new Date().toISOString(),
              completed_by: existingEnProceso?.completed_by ?? null,
              notes: existingEnProceso?.notes ?? null,
              step_metadata: {
                ...((existingEnProceso?.step_metadata as Record<string, unknown>) || {}),
                auto_completed_by_guard: true,
                unmarked_by_user: false,
              },
            };
          }
        }

        // If toggling lista_asistencia, also toggle the session's attachment_received flag
        if (stepKey === "lista_asistencia" && result.completed) {
          await toggleAttachmentReceived(osiId, nroSesion);
        }
      }
    },
    [filters, searchQuery, currentPage, itemsPerPage, filterMode, rescheduledOsiIds.length],
  );

  const handleOpenExecutionModal = useCallback(
    (osiId: number) => {
      const osi = osis.find((o) => o.id_osi === osiId);
      const currentSesion = selectedSession.get(osiId) ?? 1;
      const osiStepsMap = stepsByOsi.get(osiId);
      const sessionStepsMap = osiStepsMap?.get(currentSesion) || {};
      const stepRecord = sessionStepsMap["en_proceso"] || null;

      setExecutionModal({
        osiId,
        nroOsi: osi?.nro_osi || `OSI-${osiId}`,
        nroSesion: currentSesion,
        empresa: osi?.nombre_empresa || undefined,
        servicio: osi?.servicio || undefined,
        direccion: osi?.direccion_ejecucion || undefined,
        sede: osi?.sede || undefined,
        stepRecord,
      });
    },
    [osis, selectedSession, stepsByOsi],
  );

  const handleOpenMaterialEnvioModal = useCallback(
    (osiId: number) => {
      const osi = osis.find((o) => o.id_osi === osiId);
      const currentSesion = selectedSession.get(osiId) ?? 1;
      const osiStepsMap = stepsByOsi.get(osiId);
      const sessionStepsMap = osiStepsMap?.get(currentSesion) || {};
      const stepRecord = sessionStepsMap["material_enviado_facilitador"] || null;

      setMaterialEnvioModal({
        osiId,
        nroOsi: osi?.nro_osi || `OSI-${osiId}`,
        nroSesion: currentSesion,
        empresa: osi?.nombre_empresa || undefined,
        servicio: osi?.servicio || undefined,
        stepRecord,
      });
    },
    [osis, selectedSession, stepsByOsi],
  );

  const handleConfirmMaterialEnvio = useCallback(
    async (tipoEnvio: "digital" | "fisico", guia?: string | null) => {
      if (!materialEnvioModal) return;
      const { osiId, nroSesion } = materialEnvioModal;
      const res = await setMaterialEnvioStep({
        osiId,
        nroSesion,
        tipoEnvio,
        guia,
        unmark: false,
      });
      if (!res.success) {
        throw new Error(res.error || "Error al guardar el envío.");
      }

      setStepsByOsi((prev) => {
        const newMap = new Map(prev);
        const osiMap = newMap.get(osiId) || new Map();
        const sessionMap = osiMap.get(nroSesion) || {};
        const existing = sessionMap["material_enviado_facilitador"];
        const now = new Date().toISOString();
        const noteText = tipoEnvio === "digital" ? "Digital" : `Físico - Guía: ${guia}`;

        osiMap.set(nroSesion, {
          ...sessionMap,
          material_enviado_facilitador: {
            ...existing,
            osi_id: osiId,
            nro_sesion: nroSesion,
            phase: "planificacion",
            step_key: "material_enviado_facilitador",
            id: existing?.id ?? 0,
            completed: true,
            completed_at: now,
            notes: noteText,
            step_metadata: {
              ...((existing?.step_metadata as Record<string, unknown>) || {}),
              tipo_envio: tipoEnvio,
              guia: guia || null,
            },
          },
        });
        newMap.set(osiId, osiMap);
        return newMap;
      });

      moduleCache.clear();
    },
    [materialEnvioModal],
  );

  const handleUnmarkMaterialEnvio = useCallback(async () => {
    if (!materialEnvioModal) return;
    const { osiId, nroSesion } = materialEnvioModal;
    const res = await setMaterialEnvioStep({
      osiId,
      nroSesion,
      unmark: true,
    });
    if (!res.success) {
      throw new Error(res.error || "Error al desmarcar el paso.");
    }

    setStepsByOsi((prev) => {
      const newMap = new Map(prev);
      const osiMap = newMap.get(osiId) || new Map();
      const sessionMap = osiMap.get(nroSesion) || {};
      const existing = sessionMap["material_enviado_facilitador"];

      osiMap.set(nroSesion, {
        ...sessionMap,
        material_enviado_facilitador: {
          ...existing,
          completed: false,
          completed_at: null,
          notes: null,
          step_metadata: {},
        },
      });
      newMap.set(osiId, osiMap);
      return newMap;
    });

    moduleCache.clear();
  }, [materialEnvioModal]);

  const handleConfirmEjecutado = useCallback(
    async (executionDate?: string | null, salon?: string | null) => {
      if (!executionModal) return;
      const { osiId, nroSesion } = executionModal;

      const res = await markEnProcesoStep({
        osiId,
        nroSesion,
        executionDate: executionDate || null,
        salon: salon || null,
      });
      if (!res.success) {
        throw new Error(res.error || "Error al marcar como ejecutado.");
      }

      // Update local state for steps
      setStepsByOsi((prev) => {
        const newMap = new Map(prev);
        const osiMap = newMap.get(osiId) || new Map();
        const sessionMap = osiMap.get(nroSesion) || {};
        const existing = sessionMap["en_proceso"];
        const cleanDate = executionDate?.trim() || null;
        const now = new Date().toISOString();
        const completedAt = cleanDate ? `${cleanDate}T12:00:00.000Z` : now;

        osiMap.set(nroSesion, {
          ...sessionMap,
          en_proceso: {
            ...existing,
            osi_id: osiId,
            nro_sesion: nroSesion,
            phase: "ejecucion",
            step_key: "en_proceso",
            id: existing?.id ?? 0,
            completed: true,
            completed_at: completedAt,
            notes: cleanDate ? `Ejecutado: ${cleanDate}` : null,
            step_metadata: {
              ...((existing?.step_metadata as Record<string, unknown>) || {}),
              unmarked_by_user: false,
              is_rescheduled: false,
              unmark_reason: null,
              fecha_ejecutada: cleanDate,
              marked_at: now,
              salon: salon?.trim() || null,
            },
          },
        });
        newMap.set(osiId, osiMap);
        return newMap;
      });

      // Remove from rescheduled and no_ejecutadas lists if present
      setRescheduledOsiIds((prev) => prev.filter((id) => id !== osiId));
      setNoEjecutadasOsiIds((prev) => prev.filter((id) => id !== osiId));

      moduleCache.clear();
    },
    [executionModal],
  );

  const handleUpdateExecutionDate = useCallback(
    async (osiId: number, nroSesion: number, newDate: string) => {
      const res = await updateExecutionDateStep({
        osiId,
        nroSesion,
        executionDate: newDate,
      });
      if (!res.success) {
        throw new Error(res.error || "Error al actualizar la fecha de ejecución");
      }

      setStepsByOsi((prev) => {
        const newMap = new Map(prev);
        const osiMap = newMap.get(osiId) || new Map();
        const sessionMap = osiMap.get(nroSesion) || {};
        const existing = sessionMap["en_proceso"];
        const cleanDate = newDate.trim();
        const completedAt = `${cleanDate}T12:00:00.000Z`;

        osiMap.set(nroSesion, {
          ...sessionMap,
          en_proceso: {
            ...existing,
            osi_id: osiId,
            nro_sesion: nroSesion,
            phase: "ejecucion",
            step_key: "en_proceso",
            id: existing?.id ?? 0,
            completed: true,
            completed_at: completedAt,
            notes: `Ejecutado: ${cleanDate}`,
            step_metadata: {
              ...((existing?.step_metadata as Record<string, unknown>) || {}),
              unmarked_by_user: false,
              is_rescheduled: false,
              unmark_reason: null,
              fecha_ejecutada: cleanDate,
              marked_at: new Date().toISOString(),
            },
          },
        });
        newMap.set(osiId, osiMap);
        return newMap;
      });

      moduleCache.clear();
    },
    [],
  );

  const handleConfirmReagendar = useCallback(
    async (reason: string, newDate?: string | null) => {
      if (!executionModal) return;
      const { osiId, nroSesion } = executionModal;
      const cleanNewDate = newDate?.trim() || null;

      const res = await unmarkEnProcesoStep({
        osiId,
        nroSesion,
        reason,
        isRescheduled: true,
        newDate: cleanNewDate,
      });
      if (!res.success) {
        throw new Error(res.error || "Error al re-agendar el servicio.");
      }

      // Update local state for steps
      setStepsByOsi((prev) => {
        const newMap = new Map(prev);
        const osiMap = newMap.get(osiId) || new Map();
        const sessionMap = osiMap.get(nroSesion) || {};
        const existing = sessionMap["en_proceso"];
        osiMap.set(nroSesion, {
          ...sessionMap,
          en_proceso: {
            ...existing,
            osi_id: osiId,
            nro_sesion: nroSesion,
            phase: "ejecucion",
            step_key: "en_proceso",
            id: existing?.id ?? 0,
            completed: false,
            completed_at: null,
            notes: reason,
            step_metadata: {
              ...((existing?.step_metadata as Record<string, unknown>) || {}),
              unmark_reason: reason,
              is_rescheduled: true,
              new_date: cleanNewDate,
              date_confirmed: !!cleanNewDate,
              unmarked_by_user: true,
              unmarked_at: new Date().toISOString(),
            },
          },
        });
        newMap.set(osiId, osiMap);
        return newMap;
      });

      setRescheduledOsiIds((prev) => (prev.includes(osiId) ? prev : [...prev, osiId]));
      setNoEjecutadasOsiIds((prev) => prev.filter((id) => id !== osiId));
      if (filterMode === "activos") {
        setOsis((prev) => prev.filter((o) => o.id_osi !== osiId));
        setTotalCount((prev) => Math.max(0, prev - 1));
      }

      // Clear cache so both tabs and active counts will re-fetch accurate server data
      moduleCache.clear();
    },
    [executionModal, filterMode],
  );

  const handleConfirmNoEjecutado = useCallback(
    async (reason: string) => {
      if (!executionModal) return;
      const { osiId, nroSesion } = executionModal;

      const res = await unmarkEnProcesoStep({
        osiId,
        nroSesion,
        reason,
        isRescheduled: false,
        newDate: null,
      });
      if (!res.success) {
        throw new Error(res.error || "Error al registrar como no ejecutado.");
      }

      // Update local state for steps
      setStepsByOsi((prev) => {
        const newMap = new Map(prev);
        const osiMap = newMap.get(osiId) || new Map();
        const sessionMap = osiMap.get(nroSesion) || {};
        const existing = sessionMap["en_proceso"];
        osiMap.set(nroSesion, {
          ...sessionMap,
          en_proceso: {
            ...existing,
            osi_id: osiId,
            nro_sesion: nroSesion,
            phase: "ejecucion",
            step_key: "en_proceso",
            id: existing?.id ?? 0,
            completed: false,
            completed_at: null,
            notes: reason,
            step_metadata: {
              ...((existing?.step_metadata as Record<string, unknown>) || {}),
              unmark_reason: reason,
              is_rescheduled: false,
              new_date: null,
              date_confirmed: false,
              unmarked_by_user: true,
              unmarked_at: new Date().toISOString(),
            },
          },
        });
        newMap.set(osiId, osiMap);
        return newMap;
      });

      setNoEjecutadasOsiIds((prev) => (prev.includes(osiId) ? prev : [...prev, osiId]));
      setRescheduledOsiIds((prev) => prev.filter((id) => id !== osiId));
      if (filterMode === "activos") {
        setOsis((prev) => prev.filter((o) => o.id_osi !== osiId));
        setTotalCount((prev) => Math.max(0, prev - 1));
      }

      moduleCache.clear();
    },
    [executionModal, filterMode],
  );

  const handleRestoreToActivos = useCallback(
    async (osiId: number, nroSesion: number) => {
      const res = await restoreRescheduledToActivos(osiId, nroSesion);
      if (!res.success) {
        alert(res.error || "Error al restaurar a activos.");
        return;
      }

      setStepsByOsi((prev) => {
        const newMap = new Map(prev);
        const osiMap = newMap.get(osiId) || new Map();
        const sessionMap = osiMap.get(nroSesion) || {};
        const existing = sessionMap["en_proceso"];
        const existingMeta = (existing?.step_metadata as Record<string, unknown>) || {};
        osiMap.set(nroSesion, {
          ...sessionMap,
          en_proceso: {
            ...existing,
            completed: false,
            completed_at: null,
            notes: null,
            step_metadata: {
              ...existingMeta,
              is_rescheduled: false,
              unmarked_by_user: false,
            },
          },
        });
        newMap.set(osiId, osiMap);

        // Check if all sessions for this OSI are no longer rescheduled or no ejecutadas
        let hasAnyRescheduled = false;
        let hasAnyNoEjecutado = false;
        for (const sMap of osiMap.values()) {
          const rec = sMap["en_proceso"];
          const m = rec?.step_metadata as Record<string, unknown> | undefined;
          if (m?.is_rescheduled === true && !rec?.completed) {
            hasAnyRescheduled = true;
          }
          if (m?.unmarked_by_user === true && !m?.is_rescheduled && !rec?.completed) {
            hasAnyNoEjecutado = true;
          }
        }
        if (!hasAnyRescheduled) {
          setRescheduledOsiIds((rPrev) => rPrev.filter((id) => id !== osiId));
          if (filterMode === "reagendados") {
            setOsis((oPrev) => oPrev.filter((o) => o.id_osi !== osiId));
            setTotalCount((tPrev) => Math.max(0, tPrev - 1));
          }
        }
        if (!hasAnyNoEjecutado) {
          setNoEjecutadasOsiIds((rPrev) => rPrev.filter((id) => id !== osiId));
          if (filterMode === "no_ejecutados") {
            setOsis((oPrev) => oPrev.filter((o) => o.id_osi !== osiId));
            setTotalCount((tPrev) => Math.max(0, tPrev - 1));
          }
        }

        return newMap;
      });

      // Clear cache so both tabs reflect the restoration immediately
      moduleCache.clear();
    },
    [filterMode],
  );

  const handleRestoreFromModal = useCallback(async () => {
    if (!executionModal) return;
    const { osiId, nroSesion } = executionModal;
    await handleRestoreToActivos(osiId, nroSesion);
    setExecutionModal(null);
  }, [executionModal, handleRestoreToActivos]);

  const handleBulkToggle = useCallback(
    async (osiId: number, nroSesion: number, stepKeys: string[]) => {
      for (const key of stepKeys) {
        await handleToggleStep(osiId, nroSesion, key);
      }
    },
    [handleToggleStep],
  );

  const handleExpand = useCallback(
    async (osiId: number) => {
      if (expandedOsi === osiId) {
        setExpandedOsi(null);
        return;
      }
      setExpandedOsi(osiId);

      const sessions = sessionsByOsi.get(osiId) || [];
      const nroSesion = selectedSession.get(osiId) ?? sessions[0]?.nro_sesion ?? 1;

      // Seed steps for the selected session if not present
      const osiMap = stepsByOsi.get(osiId);
      const sessionMap = osiMap?.get(nroSesion);
      if (!sessionMap || Object.keys(sessionMap).length === 0) {
        setSeeding(osiId);
        await ensureAllProcesoStepsExist(osiId, nroSesion);
        const freshMap = await getAllProcesoStepsBatch([osiId]);
        setStepsByOsi((prev) => {
          const newMap = new Map(prev);
          const fresh = freshMap.get(osiId);
          if (fresh) newMap.set(osiId, fresh);
          return newMap;
        });
        setSeeding(null);
      }
    },
    [expandedOsi, sessionsByOsi, selectedSession, stepsByOsi],
  );

  const handleSessionSelect = useCallback(
    async (osiId: number, nroSesion: number) => {
      setSelectedSession((prev) => {
        const newMap = new Map(prev);
        newMap.set(osiId, nroSesion);
        return newMap;
      });

      // Seed steps for this session if not present
      const osiMap = stepsByOsi.get(osiId);
      const sessionMap = osiMap?.get(nroSesion);
      if (!sessionMap || Object.keys(sessionMap).length === 0) {
        setSeeding(osiId);
        await ensureAllProcesoStepsExist(osiId, nroSesion);
        const freshMap = await getAllProcesoStepsBatch([osiId]);
        setStepsByOsi((prev) => {
          const newMap = new Map(prev);
          const fresh = freshMap.get(osiId);
          if (fresh) newMap.set(osiId, fresh);
          return newMap;
        });
        setSeeding(null);
      }
    },
    [stepsByOsi],
  );

  const formatDate = (dateStr: string | null | undefined) =>
    formatDateOnly(dateStr, "es-VE", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });

  const totalPages = Math.ceil(totalCount / itemsPerPage);

  return (
    <div className="space-y-4">
      {/* Sticky Warning Banner when there are rescheduled OSIs */}
      {rescheduledOsiIds.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 px-4 flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
            <p className="text-xs font-medium text-amber-900">
              Hay <span className="font-bold">{rescheduledOsiIds.length}</span> servicio(s) re-agendado(s) pendientes de reprogramación.
            </p>
          </div>
          {filterMode !== "reagendados" && (
            <button
              type="button"
              onClick={() => {
                setFilterMode("reagendados");
                setCurrentPage(1);
              }}
              className="text-xs font-semibold text-amber-800 hover:text-amber-950 underline flex items-center gap-1 flex-shrink-0"
            >
              Ver solo re-agendados &rarr;
            </button>
          )}
        </div>
      )}

      {/* OSI List */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-gray-200 bg-gray-50/50 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-blue-600" />
            <h3 className="font-semibold text-sm text-gray-900">
              Seguimiento de OSIs
            </h3>
            <span className="text-xs text-gray-500">
              {searchQuery.trim() || Object.values(filters).some((v) => v !== undefined && v !== "") || !!stepFilter
                ? `(${totalCount} resultados)`
                : `(${totalCount} OSIs)`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/dashboard/capacitacion/auditoria-soportes"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-sky-50 text-sky-800 hover:text-sky-900 border border-sky-200/80 hover:border-sky-300 text-xs font-semibold transition-all cursor-pointer shadow-2xs"
              title="Abrir revisión de documentos y calificaciones"
            >
              <Award className="w-3.5 h-3.5 text-amber-500" />
              <span>Revisión de documentos</span>
            </Link>
          </div>
        </div>

        {/* Quick-Filter Segmented Tabs */}
        <div className="px-4 py-2.5 border-b border-gray-200/80 bg-gray-50/40 flex items-center justify-between gap-4 flex-wrap">
          <div className="inline-flex p-1 bg-gray-200/60 rounded-xl border border-gray-200/80 gap-1 shadow-inner">
            <button
              type="button"
              onClick={() => {
                if (filterMode !== "todos") {
                  setFilterMode("todos");
                  setCurrentPage(1);
                }
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 flex items-center gap-1.5 ${
                filterMode === "todos"
                  ? "bg-white text-gray-900 shadow-xs border border-gray-200/80"
                  : "text-gray-500 hover:text-gray-900 hover:bg-white/40"
              }`}
            >
              <span>Todos los servicios</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (filterMode !== "activos") {
                  setFilterMode("activos");
                  setCurrentPage(1);
                }
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 flex items-center gap-1.5 ${
                filterMode === "activos"
                  ? "bg-white text-emerald-800 shadow-xs border border-emerald-200/80"
                  : "text-gray-500 hover:text-gray-900 hover:bg-white/40"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  filterMode === "activos" ? "bg-emerald-500" : "bg-gray-400"
                }`}
              />
              <span>Solo Activos</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (filterMode !== "reagendados") {
                  setFilterMode("reagendados");
                  setCurrentPage(1);
                }
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 flex items-center gap-1.5 ${
                filterMode === "reagendados"
                  ? "bg-white text-amber-900 shadow-xs border border-amber-200/80"
                  : "text-gray-500 hover:text-gray-900 hover:bg-white/40"
              }`}
            >
              <CalendarClock
                className={`w-3.5 h-3.5 ${
                  filterMode === "reagendados" ? "text-amber-600" : "text-gray-400"
                }`}
              />
              <span>Solo Re-agendados</span>
              {rescheduledOsiIds.length > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    filterMode === "reagendados"
                      ? "bg-amber-100 text-amber-800 border border-amber-300/80"
                      : "bg-gray-200/90 text-gray-700"
                  }`}
                >
                  {rescheduledOsiIds.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                if (filterMode !== "no_ejecutados") {
                  setFilterMode("no_ejecutados");
                  setCurrentPage(1);
                }
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 flex items-center gap-1.5 ${
                filterMode === "no_ejecutados"
                  ? "bg-white text-rose-900 shadow-xs border border-rose-200/80"
                  : "text-gray-500 hover:text-gray-900 hover:bg-white/40"
              }`}
            >
              <XCircle
                className={`w-3.5 h-3.5 ${
                  filterMode === "no_ejecutados" ? "text-rose-600" : "text-gray-400"
                }`}
              />
              <span>Solo No Ejecutados</span>
              {noEjecutadasOsiIds.length > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    filterMode === "no_ejecutados"
                      ? "bg-rose-100 text-rose-800 border border-rose-300/80"
                      : "bg-gray-200/90 text-gray-700"
                  }`}
                >
                  {noEjecutadasOsiIds.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Filter Bar — always visible */}
        {filterOptions && (
          <div className="px-4 py-3 border-b border-gray-200 bg-gray-50/30">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-gray-600 flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5" />
                Filtros
                {(Object.values(filters).some((v) => v !== undefined && v !== "") || !!stepFilter || !!searchInput.trim()) && (
                  <span className="bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded-full text-[10px] font-bold">
                    Activos
                  </span>
                )}
              </span>
              {(Object.values(filters).some((v) => v !== undefined && v !== "") || !!stepFilter || !!searchInput.trim()) ? (
                <button
                  onClick={() => {
                    setFilters({});
                    setStepFilter("");
                    setLocalCompany("");
                    setSearchInput("");
                    setSearchQuery("");
                    setCurrentPage(1);
                  }}
                  className="flex items-center gap-1 text-xs font-medium text-red-600 bg-red-50 border border-red-200 px-2.5 py-1 rounded-md hover:bg-red-100 transition-colors"
                >
                  <X className="w-3 h-3" />
                  Limpiar
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-3">
                {/* Buscar por OSI */}
                <div>
                  <label className="block text-[10px] font-medium text-gray-600 mb-1">
                    Nro. OSI / Búsqueda
                  </label>
                  <div className="relative">
                    {isFetching ? (
                      <Loader2 className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-blue-500 animate-spin" />
                    ) : (
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                    )}
                    <input
                      type="text"
                      placeholder="Ej: 3543 o empresa..."
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      onKeyDown={handleSearchKeyDown}
                      className="w-full pl-8 pr-7 py-1.5 border border-gray-300 rounded-md text-xs focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white placeholder-gray-400"
                    />
                    {searchInput && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchInput("");
                          setSearchQuery("");
                          setCurrentPage(1);
                        }}
                        className="absolute inset-y-0 right-0 w-7 flex items-center justify-center text-gray-400 hover:text-gray-600"
                        title="Borrar búsqueda"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Empresa — searchable combobox */}
                <div>
                  <label className="block text-[10px] font-medium text-gray-600 mb-1">
                    Empresa
                  </label>
                  <div className="relative" ref={companyDropdownRef}>
                    <Building2 className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 z-10" />
                    <input
                      type="text"
                      placeholder="Buscar empresa..."
                      value={localCompany}
                      onChange={(e) => {
                        setLocalCompany(e.target.value);
                        setCompanyDropdownOpen(true);
                        setCompanySelectedIndex(0);
                      }}
                      onFocus={() => setCompanyDropdownOpen(true)}
                      onKeyDown={handleCompanyKeyDown}
                      className="w-full pl-8 pr-7 py-1.5 border border-gray-300 rounded-md text-xs focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                      autoComplete="off"
                    />
                    {localCompany && (
                      <button
                        type="button"
                        onClick={() => {
                          setLocalCompany("");
                          setCompanyDropdownOpen(false);
                          setFilters((prev) => ({ ...prev, companyName: undefined }));
                          setCurrentPage(1);
                        }}
                        className="absolute inset-y-0 right-0 w-7 flex items-center justify-center text-gray-400 hover:text-gray-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    {companyDropdownOpen && filteredCompanies.length > 0 && (
                      <div className="absolute mt-1 w-full border border-gray-300 rounded-md shadow-lg bg-white max-h-60 overflow-y-auto z-50">
                        {filteredCompanies.map((company, index) => (
                          <div
                            key={company.id_empresa}
                            onClick={() => handleCompanySelect(company.nombre_empresa)}
                            className={`px-3 py-1.5 cursor-pointer border-b border-gray-100 last:border-b-0 text-xs ${
                              index === companySelectedIndex
                                ? "bg-blue-50 text-blue-700"
                                : "hover:bg-gray-50 text-gray-900"
                            }`}
                          >
                            {company.nombre_empresa}
                          </div>
                        ))}
                      </div>
                    )}
                    {companyDropdownOpen && localCompany && filteredCompanies.length === 0 && (
                      <div className="absolute mt-1 w-full border border-gray-300 rounded-md shadow-lg bg-white z-50">
                        <div className="px-3 py-1.5 text-xs text-gray-500 text-center">
                          Sin coincidencias
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Curso / Servicio */}
                <div>
                  <label className="block text-[10px] font-medium text-gray-600 mb-1">
                    Curso
                  </label>
                  <select
                    value={filters.servicio || ""}
                    onChange={(e) => {
                      setFilters((prev) => ({ ...prev, servicio: e.target.value || undefined }));
                      setCurrentPage(1);
                    }}
                    className="w-full px-3 py-1.5 border border-gray-300 rounded-md text-xs focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                  >
                    <option value="">Todos</option>
                    {courseOptions.map((course) => (
                      <option key={course} value={course}>
                        {course}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Fase del proceso */}
                <div>
                  <label className="block text-[10px] font-medium text-gray-600 mb-1">
                    Fase del proceso
                  </label>
                  <select
                    value={stepFilter}
                    onChange={(e) => {
                      setStepFilter(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="w-full px-3 py-1.5 border border-gray-300 rounded-md text-xs focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
                  >
                    <option value="">Todas</option>
                    <optgroup label="Planificación">
                      {PLANIFICACION_STEPS.map((step) => (
                        <option key={step.key} value={step.key}>
                          {step.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Ejecución">
                      {EJECUCION_STEPS.map((step) => (
                        <option key={step.key} value={step.key}>
                          {step.label}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>

                {/* Ejecutivo */}
                <div>
                  <label className="block text-[10px] font-medium text-gray-600 mb-1">
                    Ejecutivo
                  </label>
                  <div className="relative">
                    <User className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                    <select
                      value={filters.ejecutivo || ""}
                      onChange={(e) => {
                        setFilters((prev) => ({ ...prev, ejecutivo: e.target.value || undefined }));
                        setCurrentPage(1);
                      }}
                      className="w-full pl-8 pr-3 py-1.5 border border-gray-300 rounded-md text-xs focus:ring-2 focus:ring-blue-500 focus:border-transparent appearance-none bg-white"
                    >
                      <option value="">Todos</option>
                      {filterOptions.ejecutivos.map((ejecutivo) => (
                        <option key={ejecutivo} value={ejecutivo}>
                          {ejecutivo}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Fecha Servicio Desde */}
                <div>
                  <label className="block text-[10px] font-medium text-gray-600 mb-1">
                    Fecha Desde
                  </label>
                  <input
                    type="date"
                    value={filters.dateServiceFrom || ""}
                    onChange={(e) => {
                      setFilters((prev) => ({ ...prev, dateServiceFrom: e.target.value || undefined }));
                      setCurrentPage(1);
                    }}
                    className="w-full px-3 py-1.5 border border-gray-300 rounded-md text-xs focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                </div>

                {/* Fecha Servicio Hasta */}
                <div>
                  <label className="block text-[10px] font-medium text-gray-600 mb-1">
                    Fecha Hasta
                  </label>
                  <input
                    type="date"
                    value={filters.dateServiceTo || ""}
                    onChange={(e) => {
                      setFilters((prev) => ({ ...prev, dateServiceTo: e.target.value || undefined }));
                      setCurrentPage(1);
                    }}
                    className="w-full px-3 py-1.5 border border-gray-300 rounded-md text-xs focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  />
                </div>
              </div>
          </div>
        )}

        {/* Table */}
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
          </div>
        ) : filteredOsis.length === 0 ? (
          <div className="text-center py-16">
            <Briefcase className="w-10 h-10 text-gray-300 mx-auto" />
            <p className="mt-2 text-sm text-gray-500">No se encontraron OSIs</p>
          </div>
        ) : (
          <div className={isFetching ? "opacity-60 transition-opacity duration-150" : "transition-opacity duration-150"}>
            {/* Column headers */}
            <div className="flex items-center gap-3 px-4 py-2 border-b border-gray-200 bg-gray-50/50">
              <div className="w-4 flex-shrink-0" />
              <div className="flex-1 min-w-0 grid grid-cols-2 md:grid-cols-[2fr_2fr_1fr_1fr_0.7fr_0.6fr] gap-2 items-center">
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Empresa / OSI</span>
                <span className="hidden md:block text-[10px] font-bold uppercase tracking-wide text-gray-500">Servicio</span>
                <span className="hidden md:block text-[10px] font-bold uppercase tracking-wide text-gray-500">Emisión</span>
                <span className="hidden md:block text-[10px] font-bold uppercase tracking-wide text-gray-500">Ejecución</span>
                <span className="hidden md:block text-[10px] font-bold uppercase tracking-wide text-gray-500">Sesiones</span>
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500 text-right">Progreso</span>
              </div>
            </div>
            <div className="divide-y divide-gray-100">
              {filteredOsis.map((osi) => {
              const sessions = sessionsByOsi.get(osi.id_osi) || [];
              const hasMultipleSessions = sessions.length > 1;
              const isExpanded = expandedOsi === osi.id_osi;
              const osiStepsMap = stepsByOsi.get(osi.id_osi) || new Map();
              const currentNroSesion = selectedSession.get(osi.id_osi) ?? sessions[0]?.nro_sesion ?? 1;
              const sessionSteps: Record<string, ProcesoStepRecord> = osiStepsMap.get(currentNroSesion) || {};
              const completedCount = Object.values(sessionSteps).filter((s) => s.completed).length;

              const isAnySessionRescheduled =
                Array.from(osiStepsMap.values()).some((sMap) => {
                  const meta = (sMap as Record<string, ProcesoStepRecord>)["en_proceso"]?.step_metadata as Record<string, unknown> | undefined;
                  return meta?.is_rescheduled === true && !(sMap as Record<string, ProcesoStepRecord>)["en_proceso"]?.completed;
                }) ||
                sessions.some((s) => {
                  if (!s.is_rescheduled) return false;
                  const sMap = osiStepsMap.get(s.nro_sesion ?? 1);
                  return !sMap?.["en_proceso"]?.completed;
                });

              const currentSessionObj = sessions.find((s) => (s.nro_sesion ?? 1) === currentNroSesion);
              const currentSessionMeta = (sessionSteps["en_proceso"]?.step_metadata as Record<string, unknown> | undefined) || {};
              const isStepRescheduled = currentSessionMeta.is_rescheduled === true && !sessionSteps["en_proceso"]?.completed;
              const isShellSessionRescheduled = Boolean(currentSessionObj?.is_rescheduled) && !sessionSteps["en_proceso"]?.completed;
              const isCurrentSessionRescheduled = isStepRescheduled || isShellSessionRescheduled;
              const effectiveRescheduledDate =
                (typeof currentSessionMeta.new_date === "string" && currentSessionMeta.new_date) ||
                currentSessionObj?.fecha_reagendada ||
                null;
              const unmarkReason = (currentSessionMeta.unmark_reason as string) || (sessionSteps["en_proceso"]?.notes as string) || "";
              const currentSalon = (currentSessionMeta.salon as string | undefined) || null;
              const isShaDetected = isShaLocation(osi.direccion_ejecucion, osi.sede) || Boolean(currentSalon);
              const displayVenue = (osi.sede || osi.direccion_ejecucion || "").trim();

              return (
                <div key={osi.id_osi}>
                  {/* Row header — always expandable */}
                  <div
                    className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 transition-colors cursor-pointer"
                    onClick={() => handleExpand(osi.id_osi)}
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4 text-gray-400 flex-shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                    )}
                    <div className="flex-1 min-w-0 grid grid-cols-2 md:grid-cols-[2fr_2fr_1fr_1fr_0.7fr_0.6fr] gap-2 items-center">
                      <div className="min-w-0">
                        <p className="text-xs text-gray-500 truncate flex items-center gap-1">
                          <Building2 className="w-3 h-3 flex-shrink-0" />
                          <span className="truncate">{osi.nombre_empresa}</span>
                        </p>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-semibold text-gray-900 truncate">
                            {osi.nro_osi}
                          </p>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOsiFormatoPreview({ osiId: osi.id_osi, nroOsi: osi.nro_osi || "" });
                            }}
                            className="inline-flex items-center justify-center w-6 h-6 rounded-md text-gray-400 hover:text-sky-700 hover:bg-sky-50 transition-colors cursor-pointer"
                            title="Ver formato oficial de la OSI"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCommentsOsi({ osiId: osi.id_osi, nroOsi: osi.nro_osi || "", servicio: osi.servicio || undefined });
                            }}
                            className="inline-flex items-center justify-center w-6 h-6 rounded-md text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                            title="Comentarios de la OSI"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setAuditWorkspaceOsiId(osi.id_osi);
                            }}
                            className="inline-flex items-center justify-center w-6 h-6 rounded-md text-gray-400 hover:text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
                            title="Revisión de notas y soportes (Pantalla dividida)"
                          >
                            <Award className="w-3.5 h-3.5 text-amber-500" />
                          </button>
                          {isAnySessionRescheduled && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                              <CalendarClock className="w-3 h-3 text-amber-600" />
                              Re-agendado
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="hidden md:block min-w-0">
                        <p className="text-xs font-medium text-gray-800 truncate">{osi.servicio}</p>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          {displayVenue && (
                            <span className="text-[11px] text-gray-500 truncate max-w-[220px] flex items-center gap-1" title={displayVenue}>
                              <MapPin className="w-3 h-3 text-gray-400 shrink-0" />
                              <span className="truncate">{displayVenue}</span>
                            </span>
                          )}
                          {currentSalon ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-md text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-200">
                              <Landmark className="w-2.5 h-2.5 text-purple-600" />
                              {currentSalon}
                            </span>
                          ) : isShaDetected ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-md text-[10px] font-semibold bg-purple-50 text-purple-700 border border-purple-200/80">
                              <Landmark className="w-2.5 h-2.5 text-purple-500" />
                              Sede SHA
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <div className="hidden md:block min-w-0">
                        <p className="text-xs text-gray-500 truncate flex items-center gap-1">
                          <Calendar className="w-3 h-3 flex-shrink-0" />
                          <span className="truncate">{formatDate(osi.fecha_emision)}</span>
                        </p>
                      </div>
                      <div className="hidden md:block min-w-0">
                        <p className="text-xs text-gray-400 truncate flex items-center gap-1">
                          <Clock className="w-3 h-3 flex-shrink-0" />
                          <span className="truncate">{formatDate(getNextSessionDate(sessions))}</span>
                        </p>
                      </div>
                      <div className="hidden md:flex items-center gap-1 text-xs text-gray-500 min-w-0">
                        {sessions.length > 0 ? (
                          <>
                            <Layers className="w-3 h-3 flex-shrink-0" />
                            <span className="truncate">{sessions.length} {sessions.length === 1 ? "sesión" : "sesiones"}</span>
                          </>
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <span className="text-xs font-medium text-gray-500">
                          {completedCount}/{ALL_STEPS.length}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Expanded view */}
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-2 bg-gray-50/30 border-t border-gray-100">
                      {/* Rescheduled warning banner if current session is rescheduled */}
                      {isCurrentSessionRescheduled && (
                        <div className="mb-3 p-3 bg-amber-50/90 border border-amber-200 rounded-xl flex items-center justify-between gap-3 flex-wrap">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <CalendarClock className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                            <div className="text-xs min-w-0">
                              <div className="flex items-center gap-2 flex-wrap mb-0.5">
                                <span className="font-bold text-amber-900">
                                  {hasMultipleSessions
                                    ? `Sesión ${currentNroSesion} Re-agendada`
                                    : "Servicio Re-agendado"}
                                </span>
                                {effectiveRescheduledDate ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-200/80 text-amber-900 font-semibold text-[11px]">
                                    <Calendar className="w-3 h-3 text-amber-700" />
                                    Nueva fecha: {formatDate(effectiveRescheduledDate)}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] italic border border-amber-200">
                                    Fecha por confirmar
                                  </span>
                                )}
                                {currentSessionObj?.fecha_planificada &&
                                  currentSessionObj.fecha_planificada !== effectiveRescheduledDate && (
                                    <span className="text-[11px] text-amber-700">
                                      (Planificada original: {formatDate(currentSessionObj.fecha_planificada)})
                                    </span>
                                  )}
                              </div>
                              {(unmarkReason || isStepRescheduled) && (
                                <div className="text-amber-800 break-words mt-0.5">
                                  <span className="font-medium text-amber-900">Motivo: </span>
                                  {unmarkReason || "Pendiente de reprogramación"}
                                </div>
                              )}
                              {typeof currentSessionMeta.unmarked_at === "string" && (
                                <span className="block text-[10px] text-amber-700/80 mt-0.5">
                                  Registrado el {formatDate(currentSessionMeta.unmarked_at)}
                                </span>
                              )}
                            </div>
                          </div>
                          {isStepRescheduled && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRestoreToActivos(osi.id_osi, currentNroSesion);
                              }}
                              className="text-xs font-semibold px-3 py-1 bg-white border border-amber-300 text-amber-800 hover:bg-amber-100 rounded-lg transition-colors shadow-sm flex-shrink-0"
                            >
                              Restaurar a Activos
                            </button>
                          )}
                        </div>
                      )}

                      {/* Venue & Salon Management Bar */}
                      <div className="mb-3 px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 flex-wrap bg-white border-gray-200/90 shadow-2xs">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isShaDetected
                                ? "bg-purple-100 text-purple-700"
                                : "bg-gray-100 text-gray-600"
                            }`}
                          >
                            {isShaDetected ? (
                              <Landmark className="w-4 h-4" />
                            ) : (
                              <MapPin className="w-4 h-4" />
                            )}
                          </div>
                          <div className="text-xs min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[11px] font-medium text-gray-500">
                                Sede / Lugar:
                              </span>
                              <strong className="text-gray-900 truncate max-w-xs md:max-w-md">
                                {displayVenue || "Dirección no especificada"}
                              </strong>
                              {isShaDetected && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-200">
                                  🏛️ Instalaciones SHA
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                              <span className="text-[11px] text-gray-500">Salón:</span>
                              {currentSalon ? (
                                <span className="inline-flex items-center gap-1 font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-200 text-[11px]">
                                  {currentSalon}
                                </span>
                              ) : isShaDetected ? (
                                <span className="text-amber-700 font-medium italic text-[11px]">
                                  Pendiente de asignar salón
                                </span>
                              ) : (
                                <span className="text-gray-400 italic text-[11px]">
                                  No asignado / Externo
                                </span>
                              )}
                              {sessionSteps["en_proceso"]?.completed && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenExecutionModal(osi.id_osi);
                                  }}
                                  className="text-[11px] text-emerald-700 hover:text-emerald-800 font-medium ml-1 flex items-center gap-1 group cursor-pointer hover:underline"
                                  title="Gestionar fecha real de ejecución / salón"
                                >
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                  <span>
                                    Ejecutado{" "}
                                    {String(
                                      (sessionSteps["en_proceso"]?.step_metadata as Record<string, unknown> | undefined)?.fecha_ejecutada ||
                                        (sessionSteps["en_proceso"]?.completed_at
                                          ? sessionSteps["en_proceso"].completed_at.split("T")[0]
                                          : "")
                                    )}
                                  </span>
                                  <Pencil className="w-2.5 h-2.5 text-emerald-600 opacity-60 group-hover:opacity-100 shrink-0" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setAuditWorkspaceOsiId(osi.id_osi);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 transition cursor-pointer shrink-0 shadow-2xs"
                            title="Revisión de notas del facilitador vs. soportes físicos cargados (Pantalla dividida)"
                          >
                            <Award className="w-3.5 h-3.5 text-amber-600" />
                            <span>Revisión de Notas y Soportes</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenExecutionModal(osi.id_osi);
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer shrink-0 ${
                              sessionSteps["en_proceso"]?.completed
                                ? "bg-purple-50 text-purple-700 hover:bg-purple-100 border border-purple-200"
                                : "bg-emerald-600 text-white hover:bg-emerald-700 shadow-2xs"
                            }`}
                            title="Gestionar fecha real de ejecución y asignar salón de capacitación"
                          >
                            {sessionSteps["en_proceso"]?.completed ? (
                              <>
                                <Landmark className="w-3.5 h-3.5" />
                                Cambiar Salón / Fecha
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Asignar Salón / Ejecutar
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Session tabs (only for multi-session) */}
                      {hasMultipleSessions && (
                        <div className="mb-4">
                          <div className="inline-flex p-1 bg-gray-100/90 rounded-xl border border-gray-200/70 gap-1 flex-wrap shadow-inner">
                            {sessions.map((s) => {
                              const sesSteps = osiStepsMap.get(s.nro_sesion) || {};
                              const sesMeta = (sesSteps["en_proceso"]?.step_metadata as Record<string, unknown> | undefined) || {};
                              const isSesRescheduled =
                                (sesMeta.is_rescheduled === true || Boolean(s.is_rescheduled)) &&
                                !sesSteps["en_proceso"]?.completed;
                              const isCurrent = currentNroSesion === s.nro_sesion;
                              const executedDate =
                                sesSteps["en_proceso"]?.completed &&
                                typeof sesMeta.fecha_ejecutada === "string" &&
                                sesMeta.fecha_ejecutada
                                  ? sesMeta.fecha_ejecutada
                                  : null;
                              const rescheduledDate =
                                isSesRescheduled && typeof sesMeta.new_date === "string" && sesMeta.new_date
                                  ? sesMeta.new_date
                                  : (s.fecha_reagendada || null);
                              const tabDate = executedDate || rescheduledDate || s.fecha;

                              return (
                                <button
                                  key={s.nro_sesion}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSessionSelect(osi.id_osi, s.nro_sesion ?? 1);
                                  }}
                                  title={
                                    executedDate && s.fecha && executedDate !== s.fecha
                                      ? `Planificada: ${formatDate(s.fecha)} · Ejecutada: ${formatDate(executedDate)}`
                                      : undefined
                                  }
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-150 ${
                                    isCurrent
                                      ? "bg-white text-gray-900 shadow-xs border border-gray-200/80 font-semibold"
                                      : "text-gray-500 hover:text-gray-900 hover:bg-white/60"
                                  }`}
                                >
                                  <Layers className={`w-3.5 h-3.5 ${isCurrent ? "text-indigo-600" : "text-gray-400"}`} />
                                  <span>Sesión {s.nro_sesion}</span>
                                  {isSesRescheduled && (
                                    <span className="text-[9px] px-1.5 py-0.2 bg-amber-100 text-amber-800 border border-amber-200 rounded-md font-bold">
                                      Re-agendada
                                    </span>
                                  )}
                                  {tabDate && (
                                    <span className={`text-[11px] flex items-center gap-1 ${isCurrent ? "text-gray-600" : "text-gray-400"}`}>
                                      <Calendar className="w-2.5 h-2.5 opacity-70" />
                                      {formatDate(tabDate)}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {seeding === osi.id_osi ? (
                        <div className="flex items-center justify-center py-6">
                          <Loader2 className="w-5 h-5 animate-spin text-gray-400" />
                        </div>
                      ) : (
                        <ProcesoStepsTimeline
                          osiId={osi.id_osi}
                          nroSesion={currentNroSesion}
                          steps={ALL_STEPS}
                          completedSteps={sessionSteps}
                          canEdit={true}
                          onToggle={(stepKey, notes, metadata) =>
                            handleToggleStep(osi.id_osi, currentNroSesion, stepKey, notes, metadata)
                          }
                          onBulkToggle={(stepKeys) =>
                            handleBulkToggle(osi.id_osi, currentNroSesion, stepKeys)
                          }
                          onUpdateExecutionDate={(id, newDate) =>
                            handleUpdateExecutionDate(id, currentNroSesion, newDate)
                          }
                          onRequestExecutionAction={() =>
                            handleOpenExecutionModal(osi.id_osi)
                          }
                          onRequestUnmarkEnProceso={() =>
                            handleOpenExecutionModal(osi.id_osi)
                          }
                          onRequestMaterialEnvio={() =>
                            handleOpenMaterialEnvioModal(osi.id_osi)
                          }
                          onPreviewListaAsistencia={(id) =>
                            setPreviewOsi({ osiId: id, nroOsi: osi.nro_osi || "", nroSesion: currentNroSesion })
                          }
                          onPreviewCalificacion={(id) =>
                            setPreviewOsi({ osiId: id, nroOsi: osi.nro_osi || "", nroSesion: currentNroSesion, category: "hoja_calificacion", title: "Hoja de Calificación", showReceivedToggle: true })
                          }
                          onPreviewMaterialFotografico={(id) =>
                            setPreviewOsi({ osiId: id, nroOsi: osi.nro_osi || "", nroSesion: currentNroSesion, category: "material_fotografico", title: "Registro Fotográfico", showReceivedToggle: false })
                          }
                          onPreviewEncuestas={(id) =>
                            window.open(
                              `/dashboard/capacitacion/gestion-osi/${id}/survey-view?sesion=${currentNroSesion}`,
                              "_blank",
                            )
                          }
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          </div>
        )}

        {/* Pagination — server-side filtering allows full pagination across all pages */}
        <OSIPagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalCount={totalCount}
          itemsPerPage={itemsPerPage}
          onPageChange={handlePageChange}
          onItemsPerPageChange={handleItemsPerPageChange}
          loading={loading}
        />
      </div>

      {/* Attachment Preview Modal */}
      {previewOsi && (
        <ListaAsistenciaPreview
          osiId={previewOsi.osiId}
          nroOsi={previewOsi.nroOsi}
          nroSesion={previewOsi.nroSesion}
          isOpen={!!previewOsi}
          onClose={() => setPreviewOsi(null)}
          category={previewOsi.category}
          title={previewOsi.title}
          showReceivedToggle={previewOsi.showReceivedToggle !== false}
          onOpenAuditWorkspace={(id) => setAuditWorkspaceOsiId(id)}
          onAttachmentToggled={(received) => {
            if (received && previewOsi.nroSesion != null) {
              const stepKey = previewOsi.category === "hoja_calificacion" ? "calificacion" : "lista_asistencia";
              handleToggleStep(previewOsi.osiId, previewOsi.nroSesion, stepKey);
            }
          }}
        />
      )}

      {/* Facilitador Uploads Audit & Query Modal */}
      <FacilitadorUploadsAuditModal
        isOpen={isAuditModalOpen}
        onClose={() => setIsAuditModalOpen(false)}
        onOpenAuditWorkspace={(osiId) => setAuditWorkspaceOsiId(osiId)}
        onOpenOsiPreview={(osiId, nroOsi) => {
          setPreviewOsi({
            osiId,
            nroOsi,
            title: `Soportes y Documentos — OSI ${nroOsi}`,
            showReceivedToggle: true,
          });
        }}
        onSelectOsiInTable={(osiId) => {
          setSearchInput(String(osiId));
          setSearchQuery(String(osiId));
          setExpandedOsi(osiId);
          setCurrentPage(1);
        }}
      />

      {/* Official OSI format preview (in-place, no navigation) */}
      <OsiPreviewModal
        isOpen={Boolean(osiFormatoPreview)}
        osiId={osiFormatoPreview?.osiId ?? null}
        osiNumber={osiFormatoPreview?.nroOsi}
        onClose={() => setOsiFormatoPreview(null)}
      />

      {/* Ejecucion / Re-agendar Modal */}
      {executionModal && (
        <EjecucionOsiModal
          isOpen={!!executionModal}
          osiId={executionModal.osiId}
          nroOsi={executionModal.nroOsi}
          nroSesion={executionModal.nroSesion}
          empresa={executionModal.empresa}
          servicio={executionModal.servicio}
          direccion={executionModal.direccion}
          sede={executionModal.sede}
          stepRecord={executionModal.stepRecord}
          onClose={() => setExecutionModal(null)}
          onConfirmEjecutado={handleConfirmEjecutado}
          onConfirmReagendar={handleConfirmReagendar}
          onConfirmNoEjecutado={handleConfirmNoEjecutado}
          onRestoreToActive={handleRestoreFromModal}
        />
      )}

      {/* Material Envio (Digital / Fisico con Guia) Modal */}
      {materialEnvioModal && (
        <MaterialEnvioModal
          isOpen={!!materialEnvioModal}
          osiId={materialEnvioModal.osiId}
          nroOsi={materialEnvioModal.nroOsi}
          nroSesion={materialEnvioModal.nroSesion}
          empresa={materialEnvioModal.empresa}
          servicio={materialEnvioModal.servicio}
          stepRecord={materialEnvioModal.stepRecord}
          onClose={() => setMaterialEnvioModal(null)}
          onConfirm={handleConfirmMaterialEnvio}
          onUnmark={handleUnmarkMaterialEnvio}
        />
      )}

      {/* OSI Comments Sheet */}
      <OsiCommentsSheet
        osiId={commentsOsi?.osiId ?? null}
        nroOsi={commentsOsi?.nroOsi}
        servicio={commentsOsi?.servicio}
        open={Boolean(commentsOsi)}
        onClose={() => setCommentsOsi(null)}
      />

      {/* Audit Workspace Modal (Full split-screen in-place) */}
      <OsiAuditModal
        osiId={auditWorkspaceOsiId}
        isOpen={auditWorkspaceOsiId != null}
        onClose={() => setAuditWorkspaceOsiId(null)}
      />
    </div>
  );
}
