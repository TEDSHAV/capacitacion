"use client";

import { useState, useMemo, useCallback } from "react";
import {
  Search,
  Copy,
  Download,
  Info,
  ChevronDown,
  ChevronUp,
  Printer,
  CreditCard,
  X,
  Loader2,
  CheckSquare,
  Square,
  RotateCcw,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import {
  resolveCalculatorCounts,
  type ImpresionCalculatorItem,
  type CertCountSource,
  type CarnetCountSource,
} from "@/lib/impresion-cutoff";
import { getImpresionCalculatorItemsAction } from "@/app/actions/control-impresion";
import { useToast } from "@/lib/ui/toast-context";

interface CalculadoraImpresionTabProps {
  initialItems: ImpresionCalculatorItem[];
  loadingInitial: boolean;
}

type SourceFilter =
  | "todos"
  | "certificados_emitidos"
  | "lista_facilitador"
  | "estimados";

const CERT_SOURCE_META: Record<
  CertCountSource,
  { label: string; shortLabel: string; badgeClass: string; barClass: string }
> = {
  certificados_emitidos: {
    label: "Certificados emitidos",
    shortLabel: "Emitidos",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
    barClass: "bg-emerald-500",
  },
  impreso: {
    label: "Ya impreso",
    shortLabel: "Impreso",
    badgeClass: "border-slate-200 bg-slate-100 text-slate-500",
    barClass: "bg-slate-300",
  },
  lista_facilitador: {
    label: "Lista facilitador",
    shortLabel: "Facilitador",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
    barClass: "bg-blue-500",
  },
  estimado_osi: {
    label: "Estimado OSI",
    shortLabel: "Est. OSI",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    barClass: "bg-amber-400",
  },
  estimado_solped: {
    label: "Estimado SOLPED",
    shortLabel: "Est. SOLPED",
    badgeClass: "border-orange-200 bg-orange-50 text-orange-800",
    barClass: "bg-orange-400",
  },
  sin_datos: {
    label: "Sin datos",
    shortLabel: "Sin datos",
    badgeClass: "border-slate-200 bg-slate-50 text-slate-500",
    barClass: "bg-slate-300",
  },
};

const CARNET_SOURCE_LABEL: Record<CarnetCountSource, string> = {
  carnets_emitidos: "Emitidos",
  impreso: "Impreso",
  no_aplica: "No aplica",
  lista_facilitador_aprobados: "Aprobados",
  estimado_osi: "Est. OSI",
  estimado_solped: "Est. SOLPED",
  sin_datos: "Sin datos",
};

function formatDate(dateStr: string | null): string {
  if (!dateStr) return "Sin fecha";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  return dateStr;
}

export function CalculadoraImpresionTab({
  initialItems,
  loadingInitial,
}: CalculadoraImpresionTabProps) {
  const { addToast } = useToast();
  const [items, setItems] = useState<ImpresionCalculatorItem[]>(initialItems);
  const [syncedInitial, setSyncedInitial] = useState(initialItems);
  if (initialItems !== syncedInitial) {
    setSyncedInitial(initialItems);
    setItems(initialItems);
  }

  // Keep a lookup map of every OSI ever selected so server searches don't lose selections
  const [selectedMap, setSelectedMap] = useState<
    Map<number, ImpresionCalculatorItem>
  >(new Map());

  const [searchInput, setSearchInput] = useState("");
  const [searchingServer, setSearchingServer] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("todos");
  const [osiSort, setOsiSort] = useState<"desc" | "asc">("desc");
  const [hidePrinted, setHidePrinted] = useState(true);
  const [showLegend, setShowLegend] = useState(true);

  const enrichedItems = useMemo(() => {
    return items.map((item) => ({
      item,
      resolved: resolveCalculatorCounts(item),
    }));
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return enrichedItems.filter(({ item, resolved }) => {
      if (hidePrinted && resolved.certSource === "impreso") return false;

      if (
        sourceFilter === "certificados_emitidos" &&
        resolved.certSource !== "certificados_emitidos"
      ) {
        return false;
      }
      if (
        sourceFilter === "lista_facilitador" &&
        resolved.certSource !== "lista_facilitador"
      ) {
        return false;
      }
      if (
        sourceFilter === "estimados" &&
        resolved.certSource !== "estimado_osi" &&
        resolved.certSource !== "estimado_solped"
      ) {
        return false;
      }

      if (q) {
        const hay = `${item.nro_osi} ${item.company_name} ${item.course_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => {
      const numA = a.item.nro_osi_int ?? 0;
      const numB = b.item.nro_osi_int ?? 0;
      if (numA !== numB) {
        return osiSort === "asc" ? numA - numB : numB - numA;
      }
      return osiSort === "asc"
        ? a.item.nro_osi.localeCompare(b.item.nro_osi)
        : b.item.nro_osi.localeCompare(a.item.nro_osi);
    });
  }, [enrichedItems, hidePrinted, sourceFilter, searchInput, osiSort]);

  const handleServerSearch = useCallback(async () => {
    setSearchingServer(true);
    const res = await getImpresionCalculatorItemsAction(
      searchInput.trim() || undefined,
      700
    );
    setSearchingServer(false);
    if (res.success) {
      setItems(res.data);
    } else {
      addToast(res.error || "Error al buscar OSIs", "error");
    }
  }, [searchInput, addToast]);

  const toggleItem = useCallback((item: ImpresionCalculatorItem) => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(item.osi_id)) next.delete(item.osi_id);
      else next.set(item.osi_id, item);
      return next;
    });
  }, []);

  const allVisibleSelected =
    filteredItems.length > 0 &&
    filteredItems.every(({ item }) => selectedMap.has(item.osi_id));

  const toggleSelectAllVisible = useCallback(() => {
    if (allVisibleSelected) {
      setSelectedMap((prev) => {
        const next = new Map(prev);
        for (const { item } of filteredItems) {
          next.delete(item.osi_id);
        }
        return next;
      });
    } else {
      setSelectedMap((prev) => {
        const next = new Map(prev);
        for (const { item } of filteredItems) {
          next.set(item.osi_id, item);
        }
        return next;
      });
    }
  }, [allVisibleSelected, filteredItems]);

  const clearSelection = useCallback(() => {
    setSelectedMap(new Map());
  }, []);

  // Compute live summary across selected OSIs
  const summary = useMemo(() => {
    const selectedList = Array.from(selectedMap.values()).map((item) => ({
      item,
      resolved: resolveCalculatorCounts(item),
    }));

    let totalCerts = 0;
    let totalCarnets = 0;

    const bySource: Record<
      CertCountSource,
      { osis: number; certs: number }
    > = {
      certificados_emitidos: { osis: 0, certs: 0 },
      lista_facilitador: { osis: 0, certs: 0 },
      estimado_osi: { osis: 0, certs: 0 },
      estimado_solped: { osis: 0, certs: 0 },
      impreso: { osis: 0, certs: 0 },
      sin_datos: { osis: 0, certs: 0 },
    };

    for (const { resolved } of selectedList) {
      totalCerts += resolved.certCount;
      totalCarnets += resolved.carnetCount;
      bySource[resolved.certSource].osis += 1;
      bySource[resolved.certSource].certs += resolved.certCount;
    }

    const realCerts =
      bySource.certificados_emitidos.certs + bySource.lista_facilitador.certs;
    const realPct =
      totalCerts > 0 ? Math.round((realCerts / totalCerts) * 100) : 0;

    return {
      selectedList,
      totalCerts,
      totalCarnets,
      bySource,
      realPct,
    };
  }, [selectedMap]);

  const handleCopySummary = useCallback(() => {
    if (summary.selectedList.length === 0) return;

    const lines = [
      `Resumen de Impresión (${summary.selectedList.length} OSIs seleccionadas)`,
      `• Total Certificados pendientes: ${summary.totalCerts}`,
      `• Total Carnets PVC estimados: ${summary.totalCarnets}`,
      ``,
      `Desglose de origen (Certificados):`,
      `- Certificados emitidos: ${summary.bySource.certificados_emitidos.certs} (${summary.bySource.certificados_emitidos.osis} OSIs)`,
      `- Lista facilitador: ${summary.bySource.lista_facilitador.certs} (${summary.bySource.lista_facilitador.osis} OSIs)`,
      `- Estimado OSI: ${summary.bySource.estimado_osi.certs} (${summary.bySource.estimado_osi.osis} OSIs)`,
      `- Estimado SOLPED: ${summary.bySource.estimado_solped.certs} (${summary.bySource.estimado_solped.osis} OSIs)`,
      ``,
      `Detalle por OSI:`,
      ...summary.selectedList.map(({ item, resolved }) => {
        const src = CERT_SOURCE_META[resolved.certSource].label;
        const carnetPart =
          resolved.carnetCount > 0 ? ` | Carnets: ${resolved.carnetCount}` : "";
        return `• OSI #${item.nro_osi} (${item.company_name}) — ${resolved.certCount} cert. [${src}]${carnetPart}`;
      }),
    ];

    navigator.clipboard
      .writeText(lines.join("\n"))
      .then(() => addToast("Resumen copiado al portapapeles", "success"))
      .catch(() => addToast("No se pudo copiar al portapapeles", "error"));
  }, [summary, addToast]);

  const handleExportCsv = useCallback(() => {
    if (summary.selectedList.length === 0) return;

    const header = [
      "OSI",
      "Empresa",
      "Curso",
      "Fecha",
      "Certificados Pendientes",
      "Origen Certificados",
      "Carnets PVC Pendientes",
      "Origen Carnets",
      "Emitidos (Activos)",
      "Facilitador Total",
      "Facilitador Aprobados",
      "Estimado OSI",
      "Estimado SOLPED",
    ];

    const escapeCsv = (val: unknown) => {
      const s = String(val ?? "");
      if (s.includes(",") || s.includes('"') || s.includes("\n")) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const rows = summary.selectedList.map(({ item, resolved }) =>
      [
        item.nro_osi,
        item.company_name,
        item.course_name,
        item.fecha_servicio || "",
        resolved.certCount,
        CERT_SOURCE_META[resolved.certSource].label,
        resolved.carnetCount,
        CARNET_SOURCE_LABEL[resolved.carnetSource],
        item.certificados_emitidos,
        item.participantes_facilitador_total,
        item.participantes_facilitador_aprobados,
        item.participantes_ejecucion,
        item.participantes_max_solped,
      ]
        .map(escapeCsv)
        .join(",")
    );

    const csv = "\uFEFF" + [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `calculo-impresion-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [summary]);

  return (
    <div className="space-y-5">
      {/* Transparent Calculation Priority Legend */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <button
          type="button"
          onClick={() => setShowLegend((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-3 text-left"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <Info className="h-4 w-4 text-blue-600" />
            <span>Orden de prioridad del cálculo (origen del dato)</span>
          </div>
          {showLegend ? (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {showLegend && (
          <div className="border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-emerald-100 bg-emerald-50/40 p-2.5">
                <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  1. Certificados emitidos
                </span>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                  Prioridad máxima. Si Capacitación ya emitió certificados
                  digitales (no impresos), se usa esa cantidad exacta aunque el
                  facilitador haya cargado más.
                </p>
              </div>

              <div className="rounded-lg border border-blue-100 bg-blue-50/40 p-2.5">
                <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                  2. Lista facilitador
                </span>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                  Si aún no hay certificados emitidos, cuenta{" "}
                  <strong>todos</strong> los participantes cargados por el
                  facilitador (para carnets solo los que cumplen nota
                  aprobatoria).
                </p>
              </div>

              <div className="rounded-lg border border-amber-100 bg-amber-50/40 p-2.5">
                <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  3. Estimado OSI
                </span>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                  Si no hay certificados ni lista cargada, usa{" "}
                  <code className="rounded bg-amber-100/70 px-1">
                    participantes_ejecucion
                  </code>{" "}
                  de la OSI.
                </p>
              </div>

              <div className="rounded-lg border border-orange-100 bg-orange-50/40 p-2.5">
                <span className="inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-800">
                  4. Estimado SOLPED
                </span>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                  Último respaldo cuando no hay dato de ejecución: usa{" "}
                  <code className="rounded bg-orange-100/70 px-1">
                    participantes_max_solped
                  </code>
                  .
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main 2-column workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Selectable OSIs */}
        <div className="space-y-3 lg:col-span-8">
          {/* Search & Filters */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleServerSearch();
                  }}
                  placeholder="Filtrar o buscar en servidor por N° OSI, empresa o curso..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <button
                type="button"
                onClick={handleServerSearch}
                disabled={searchingServer}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {searchingServer ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                Buscar en BD
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "todos", label: "Todos" },
                    { id: "certificados_emitidos", label: "Emitidos" },
                    { id: "lista_facilitador", label: "Lista facilitador" },
                    { id: "estimados", label: "Estimado OSI/SOLPED" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setSourceFilter(pill.id)}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                      sourceFilter === pill.id
                        ? "border-blue-300 bg-blue-50 text-blue-700"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={hidePrinted}
                  onChange={(e) => setHidePrinted(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                Ocultar ya impresos
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
              <span>
                Mostrando <strong className="text-slate-700">{filteredItems.length}</strong>{" "}
                OSIs
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setOsiSort((s) => (s === "desc" ? "asc" : "desc"))
                  }
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                  title="Ordenar por N° OSI"
                >
                  {osiSort === "desc" ? (
                    <ArrowDown className="h-3.5 w-3.5 text-blue-600" />
                  ) : (
                    <ArrowUp className="h-3.5 w-3.5 text-blue-600" />
                  )}
                  OSI {osiSort === "desc" ? "↓" : "↑"}
                </button>
                <button
                  type="button"
                  onClick={toggleSelectAllVisible}
                  disabled={filteredItems.length === 0}
                  className="inline-flex items-center gap-1 font-medium text-blue-600 hover:text-blue-800 disabled:opacity-40"
                >
                  {allVisibleSelected ? (
                    <>
                      <Square className="h-3.5 w-3.5" />
                      Deseleccionar visibles
                    </>
                  ) : (
                    <>
                      <CheckSquare className="h-3.5 w-3.5" />
                      Seleccionar todos ({filteredItems.length})
                    </>
                  )}
                </button>
                {selectedMap.size > 0 && (
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Limpiar ({selectedMap.size})
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Selectable OSI table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            {loadingInitial && items.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                Cargando OSIs...
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No se encontraron OSIs con los filtros actuales.
              </div>
            ) : (
              <div className="max-h-[580px] overflow-y-auto">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="w-10 px-3 py-2.5">
                        <button
                          type="button"
                          onClick={toggleSelectAllVisible}
                          disabled={filteredItems.length === 0}
                          className="flex items-center text-slate-500 hover:text-blue-600 disabled:opacity-40"
                          title={
                            allVisibleSelected
                              ? "Deseleccionar todos"
                              : "Seleccionar todos"
                          }
                        >
                          {allVisibleSelected ? (
                            <CheckSquare className="h-4 w-4 text-blue-600" />
                          ) : (
                            <Square className="h-4 w-4 text-slate-400" />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            setOsiSort((s) => (s === "desc" ? "asc" : "desc"))
                          }
                          className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-slate-900"
                        >
                          OSI / Fecha
                          {osiSort === "desc" ? (
                            <ArrowDown className="h-3.5 w-3.5 text-blue-600" />
                          ) : (
                            <ArrowUp className="h-3.5 w-3.5 text-blue-600" />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2.5">Empresa y Curso</th>
                      <th className="px-3 py-2.5 text-right">Certificados</th>
                      <th className="px-3 py-2.5 text-right">Carnets PVC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredItems.map(({ item, resolved }) => {
                      const isSelected = selectedMap.has(item.osi_id);
                      const meta = CERT_SOURCE_META[resolved.certSource];
                      const tooltip = [
                        `Emitidos: ${item.certificados_emitidos} (${item.certificados_pendientes_impresion} pend.)`,
                        `Facilitador: ${item.participantes_facilitador_total} (${item.participantes_facilitador_aprobados} aprob. ≥${item.nota_aprobatoria})`,
                        `Est. OSI: ${item.participantes_ejecucion}`,
                        `Est. SOLPED: ${item.participantes_max_solped}`,
                      ].join(" · ");

                      return (
                        <tr
                          key={item.osi_id}
                          onClick={() => toggleItem(item)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? "bg-blue-50/50 hover:bg-blue-50/80"
                              : "hover:bg-slate-50/70"
                          }`}
                        >
                          <td className="px-3 py-2.5 align-top">
                            {isSelected ? (
                              <CheckSquare className="mt-0.5 h-4 w-4 text-blue-600" />
                            ) : (
                              <Square className="mt-0.5 h-4 w-4 text-slate-300" />
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 align-top">
                            <div className="font-semibold text-slate-900">
                              OSI #{item.nro_osi}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatDate(item.fecha_servicio)}
                            </div>
                          </td>
                          <td className="max-w-xs px-3 py-2.5 align-top">
                            <div className="font-medium text-slate-800 line-clamp-1">
                              {item.company_name}
                            </div>
                            <div className="text-xs text-slate-500 line-clamp-1">
                              {item.course_name}
                            </div>
                          </td>
                          <td
                            className="whitespace-nowrap px-3 py-2.5 text-right align-top"
                            title={tooltip}
                          >
                            <div className="font-bold text-slate-900">
                              {resolved.certCount}
                            </div>
                            <span
                              className={`mt-0.5 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                            >
                              {meta.shortLabel}
                            </span>
                          </td>
                          <td
                            className="whitespace-nowrap px-3 py-2.5 text-right align-top"
                            title={tooltip}
                          >
                            {resolved.carnetSource === "no_aplica" ? (
                              <span className="text-xs text-slate-400">—</span>
                            ) : (
                              <>
                                <div className="font-semibold text-slate-700">
                                  {resolved.carnetCount}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {CARNET_SOURCE_LABEL[resolved.carnetSource]}
                                </div>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right: Sticky Live Summary */}
        <div className="lg:col-span-4">
          <div className="sticky top-4 space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Resumen de Impresión
              </h3>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                {summary.selectedList.length} OSIs
              </span>
            </div>

            {/* Big Totals */}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-blue-700">
                  <Printer className="h-3.5 w-3.5" />
                  Certificados
                </div>
                <p className="mt-1 text-3xl font-extrabold tracking-tight text-blue-900">
                  {summary.totalCerts}
                </p>
              </div>
              <div className="rounded-xl border border-violet-100 bg-violet-50/60 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-violet-700">
                  <CreditCard className="h-3.5 w-3.5" />
                  Carnets PVC
                </div>
                <p className="mt-1 text-3xl font-extrabold tracking-tight text-violet-900">
                  {summary.totalCarnets}
                </p>
              </div>
            </div>

            {/* Source breakdown */}
            {summary.selectedList.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-xs text-slate-500">
                Selecciona una o más OSIs en la lista para calcular la cantidad
                total de certificados y carnets pendientes por imprimir.
              </div>
            ) : (
              <>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">
                      Origen del cálculo (Certificados)
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {summary.realPct}% dato real
                    </span>
                  </div>

                  {/* Stacked bar */}
                  {summary.totalCerts > 0 && (
                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      {(
                        [
                          "certificados_emitidos",
                          "lista_facilitador",
                          "estimado_osi",
                          "estimado_solped",
                        ] as const
                      ).map((src) => {
                        const pct =
                          (summary.bySource[src].certs / summary.totalCerts) *
                          100;
                        if (pct <= 0) return null;
                        return (
                          <div
                            key={src}
                            style={{ width: `${pct}%` }}
                            className={CERT_SOURCE_META[src].barClass}
                            title={`${CERT_SOURCE_META[src].label}: ${summary.bySource[src].certs}`}
                          />
                        );
                      })}
                    </div>
                  )}

                  {/* Per-source rows */}
                  <div className="space-y-1.5 text-xs">
                    {(
                      [
                        "certificados_emitidos",
                        "lista_facilitador",
                        "estimado_osi",
                        "estimado_solped",
                        "sin_datos",
                      ] as const
                    ).map((src) => {
                      const entry = summary.bySource[src];
                      if (entry.osis === 0) return null;
                      const meta = CERT_SOURCE_META[src];
                      return (
                        <div
                          key={src}
                          className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5"
                        >
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="font-semibold text-slate-800">
                            {entry.certs}{" "}
                            <span className="font-normal text-slate-400">
                              ({entry.osis} OSI{entry.osis > 1 ? "s" : ""})
                            </span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Selected OSIs compact list */}
                <div className="space-y-1.5 border-t border-slate-100 pt-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    OSIs incluidas
                  </div>
                  <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                    {summary.selectedList.map(({ item, resolved }) => (
                      <div
                        key={item.osi_id}
                        className="flex items-center justify-between gap-2 rounded-md border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-800">
                            #{item.nro_osi}
                          </span>{" "}
                          <span className="truncate text-slate-500">
                            {item.company_name}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="font-bold text-slate-900">
                            {resolved.certCount}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleItem(item)}
                            className="text-slate-400 hover:text-red-500"
                            title="Quitar"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Export / Copy Actions */}
                <div className="flex items-center gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copiar resumen
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
