"use client";

import { useState, useMemo, useCallback } from "react";
import {
  Printer,
  CheckCircle2,
  Clock,
  CreditCard,
  Search,
  RefreshCw,
  MessageSquare,
  Check,
  X,
  Loader2,
  Calculator,
  Calendar,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  CheckSquare,
  Square,
} from "lucide-react";
import {
  IMPRESION_START_LABEL,
  type LoteImpresionItem,
} from "@/lib/impresion-cutoff";
import {
  toggleLoteImpresionAction,
  bulkMarkLotesImpresosAction,
  updateLoteImpresionNotasAction,
} from "@/app/actions/control-impresion";
import { useToast } from "@/lib/ui/toast-context";

interface LotesImpresionTabProps {
  lotes: LoteImpresionItem[];
  loading: boolean;
  onRefresh: () => void;
  onLotesChange: React.Dispatch<React.SetStateAction<LoteImpresionItem[]>>;
  onSwitchToCalculator: () => void;
}

type StatusFilter = "pendientes" | "impresos" | "todos";
type DocFilter = "todos" | "cert_pendientes" | "carnet_pendientes";

function formatShortDate(dateStr: string | null): string {
  if (!dateStr) return "Sin fecha";
  // Handle YYYY-MM-DD safely without timezone drift
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("es-VE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatStamp(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("es-VE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isBatchPending(lote: LoteImpresionItem): boolean {
  const certPending = lote.certificados_count > 0 && !lote.certificados_impresos;
  const carnetPending = lote.carnets_count > 0 && !lote.carnets_impresos;
  return certPending || carnetPending;
}

export function LotesImpresionTab({
  lotes,
  loading,
  onRefresh,
  onLotesChange,
  onSwitchToCalculator,
}: LotesImpresionTabProps) {
  const { addToast } = useToast();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("pendientes");
  const [docFilter, setDocFilter] = useState<DocFilter>("todos");
  const [osiSort, setOsiSort] = useState<"desc" | "asc">("desc");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);

  // Inline note editing state
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  // KPI metrics (computed across all batches from cutoff onward)
  const kpis = useMemo(() => {
    let lotesPendientes = 0;
    let lotesCompletados = 0;
    let certsPorImprimir = 0;
    let carnetsPorImprimir = 0;

    for (const l of lotes) {
      if (isBatchPending(l)) {
        lotesPendientes++;
      } else {
        lotesCompletados++;
      }
      if (!l.certificados_impresos) certsPorImprimir += l.certificados_count;
      if (l.carnets_count > 0 && !l.carnets_impresos) {
        carnetsPorImprimir += l.carnets_count;
      }
    }

    return {
      lotesPendientes,
      lotesCompletados,
      certsPorImprimir,
      carnetsPorImprimir,
    };
  }, [lotes]);

  const filteredLotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lotes.filter((l) => {
      if (statusFilter === "pendientes" && !isBatchPending(l)) return false;
      if (statusFilter === "impresos" && isBatchPending(l)) return false;

      if (docFilter === "cert_pendientes" && l.certificados_impresos) {
        return false;
      }
      if (
        docFilter === "carnet_pendientes" &&
        (l.carnets_count === 0 || l.carnets_impresos)
      ) {
        return false;
      }

      if (q) {
        const hay = `${l.nro_osi} ${l.company_name} ${l.course_name} ${l.notas || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) =>
      osiSort === "asc" ? a.nro_osi - b.nro_osi : b.nro_osi - a.nro_osi
    );
  }, [lotes, search, statusFilter, docFilter, osiSort]);

  const handleToggle = useCallback(
    async (lote: LoteImpresionItem, target: "certificados" | "carnets") => {
      const nextPrinted =
        target === "certificados"
          ? !lote.certificados_impresos
          : !lote.carnets_impresos;
      const keyStr = `${lote.batch_id}:${target}`;
      setSavingKey(keyStr);

      // Optimistic update
      const prevLote = lote;
      onLotesChange((prev) =>
        prev.map((item) => {
          if (item.batch_id !== lote.batch_id) return item;
          return target === "certificados"
            ? {
                ...item,
                certificados_impresos: nextPrinted,
                certificados_impresos_at: nextPrinted
                  ? new Date().toISOString()
                  : null,
              }
            : {
                ...item,
                carnets_impresos: nextPrinted,
                carnets_impresos_at: nextPrinted
                  ? new Date().toISOString()
                  : null,
              };
        })
      );

      const res = await toggleLoteImpresionAction(
        {
          nro_osi: lote.nro_osi,
          id_curso: lote.id_curso,
          id_empresa: lote.id_empresa,
          fecha_emision: lote.fecha_emision,
        },
        target,
        nextPrinted
      );

      setSavingKey(null);

      if (!res.success) {
        // Revert optimistic update
        onLotesChange((prev) =>
          prev.map((item) =>
            item.batch_id === lote.batch_id ? prevLote : item
          )
        );
        addToast(res.error || "No se pudo actualizar el estado", "error");
        return;
      }

      // Stamp authoritative timestamp & user name
      onLotesChange((prev) =>
        prev.map((item) => {
          if (item.batch_id !== lote.batch_id) return item;
          return target === "certificados"
            ? {
                ...item,
                certificados_impresos: nextPrinted,
                certificados_impresos_at: res.timestamp ?? null,
                certificados_impresos_by_name: res.userName ?? null,
              }
            : {
                ...item,
                carnets_impresos: nextPrinted,
                carnets_impresos_at: res.timestamp ?? null,
                carnets_impresos_by_name: res.userName ?? null,
              };
        })
      );

      addToast(
        nextPrinted
          ? `${target === "certificados" ? "Certificados" : "Carnets"} de OSI #${lote.nro_osi} marcados como impresos`
          : `${target === "certificados" ? "Certificados" : "Carnets"} de OSI #${lote.nro_osi} marcados como pendientes`,
        "success"
      );
    },
    [onLotesChange, addToast]
  );

  const handleBulkAction = useCallback(
    async (target: "certificados" | "carnets" | "ambos", printed: boolean) => {
      const targetLotes = lotes.filter((l) => selectedIds.has(l.batch_id));
      if (targetLotes.length === 0) return;

      setBulkSaving(true);
      const res = await bulkMarkLotesImpresosAction(
        targetLotes.map((l) => ({
          nro_osi: l.nro_osi,
          id_curso: l.id_curso,
          id_empresa: l.id_empresa,
          fecha_emision: l.fecha_emision,
          hasCarnets: l.carnets_count > 0,
        })),
        target,
        printed
      );
      setBulkSaving(false);

      if (!res.success) {
        addToast(res.error || "Error al actualizar lotes", "error");
        return;
      }

      const idSet = new Set(targetLotes.map((l) => l.batch_id));
      onLotesChange((prev) =>
        prev.map((item) => {
          if (!idSet.has(item.batch_id)) return item;
          const next = { ...item };
          if (target === "certificados" || target === "ambos") {
            next.certificados_impresos = printed;
            next.certificados_impresos_at = res.timestamp ?? null;
            next.certificados_impresos_by_name = res.userName ?? null;
          }
          if (
            (target === "carnets" || target === "ambos") &&
            item.carnets_count > 0
          ) {
            next.carnets_impresos = printed;
            next.carnets_impresos_at = res.timestamp ?? null;
            next.carnets_impresos_by_name = res.userName ?? null;
          }
          return next;
        })
      );

      setSelectedIds(new Set());
      addToast(
        `${res.updatedCount} lote(s) actualizado(s) correctamente`,
        "success"
      );
    },
    [lotes, selectedIds, onLotesChange, addToast]
  );

  const handleSaveNote = useCallback(
    async (lote: LoteImpresionItem) => {
      setSavingNote(true);
      const res = await updateLoteImpresionNotasAction(
        {
          nro_osi: lote.nro_osi,
          id_curso: lote.id_curso,
          id_empresa: lote.id_empresa,
          fecha_emision: lote.fecha_emision,
        },
        noteDraft
      );
      setSavingNote(false);

      if (!res.success) {
        addToast(res.error || "Error al guardar la nota", "error");
        return;
      }

      const cleaned = noteDraft.trim() || null;
      onLotesChange((prev) =>
        prev.map((item) =>
          item.batch_id === lote.batch_id ? { ...item, notas: cleaned } : item
        )
      );
      setEditingNoteId(null);
      setNoteDraft("");
      addToast("Nota actualizada", "success");
    },
    [noteDraft, onLotesChange, addToast]
  );

  const allVisibleSelected =
    filteredLotes.length > 0 &&
    filteredLotes.every((l) => selectedIds.has(l.batch_id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredLotes.map((l) => l.batch_id)));
    }
  };

  const toggleSelectOne = (batchId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(batchId)) next.delete(batchId);
      else next.add(batchId);
      return next;
    });
  };

  return (
    <div className="space-y-5">
      {/* Cutoff notice strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200/80 bg-blue-50/70 px-4 py-2.5 text-xs text-blue-800">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 shrink-0 text-blue-600" />
          <span>
            Control activo desde el <strong>{IMPRESION_START_LABEL}</strong>.
            Solo se muestran lotes generados a partir de esta fecha (los lotes
            históricos anteriores no afectan esta lista).
          </span>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Actualizar
        </button>
      </div>

      {/* Compact KPI strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Lotes Pendientes
            </span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">
            {kpis.lotesPendientes}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Certificados por Imprimir
            </span>
            <Printer className="h-4 w-4 text-blue-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-blue-700">
            {kpis.certsPorImprimir}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Carnets PVC por Imprimir
            </span>
            <CreditCard className="h-4 w-4 text-violet-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-violet-700">
            {kpis.carnetsPorImprimir}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Lotes Impresos
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700">
            {kpis.lotesCompletados}
          </p>
        </div>
      </div>

      {/* Filters bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por OSI, empresa, curso o nota..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50/50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100/70 p-0.5 text-xs font-medium">
            {(
              [
                { id: "pendientes", label: "Pendientes" },
                { id: "impresos", label: "Impresos" },
                { id: "todos", label: "Todos" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`rounded-md px-3 py-1.5 transition-colors ${
                  statusFilter === opt.id
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={docFilter}
            onChange={(e) => setDocFilter(e.target.value as DocFilter)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-400 focus:outline-none"
          >
            <option value="todos">Todos los documentos</option>
            <option value="cert_pendientes">Solo cert. pendientes</option>
            <option value="carnet_pendientes">Solo carnets pendientes</option>
          </select>

          <button
            type="button"
            onClick={() => setOsiSort((s) => (s === "desc" ? "asc" : "desc"))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            title="Ordenar por N° OSI"
          >
            {osiSort === "desc" ? (
              <ArrowDown className="h-3.5 w-3.5 text-blue-600" />
            ) : (
              <ArrowUp className="h-3.5 w-3.5 text-blue-600" />
            )}
            OSI {osiSort === "desc" ? "Mayor → Menor" : "Menor → Mayor"}
          </button>

          <button
            type="button"
            disabled={filteredLotes.length === 0}
            onClick={toggleSelectAllVisible}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            {allVisibleSelected ? (
              <>
                <Square className="h-3.5 w-3.5 text-slate-500" />
                Deseleccionar todos
              </>
            ) : (
              <>
                <CheckSquare className="h-3.5 w-3.5 text-blue-600" />
                Seleccionar todos ({filteredLotes.length})
              </>
            )}
          </button>
        </div>
      </div>

      {/* Bulk action bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5">
          <span className="text-xs font-semibold text-blue-900">
            {selectedIds.size} lote(s) seleccionado(s)
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkSaving}
              onClick={() => handleBulkAction("ambos", true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {bulkSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              Marcar todo impreso
            </button>
            <button
              type="button"
              disabled={bulkSaving}
              onClick={() => handleBulkAction("certificados", true)}
              className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
            >
              Solo Certificados
            </button>
            <button
              type="button"
              disabled={bulkSaving}
              onClick={() => handleBulkAction("carnets", true)}
              className="rounded-lg border border-violet-200 bg-white px-2.5 py-1.5 text-xs font-medium text-violet-700 hover:bg-violet-50 disabled:opacity-50"
            >
              Solo Carnets
            </button>
            <button
              type="button"
              disabled={bulkSaving}
              onClick={() => handleBulkAction("ambos", false)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              Volver a pendiente
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="p-1 text-slate-500 hover:text-slate-800"
              title="Limpiar selección"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        {loading && lotes.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            Cargando lotes de impresión...
          </div>
        ) : filteredLotes.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
              <Printer className="h-6 w-6" />
            </div>
            <h3 className="mt-3 text-sm font-semibold text-slate-800">
              {lotes.length === 0
                ? `Aún no hay lotes generados desde el ${IMPRESION_START_LABEL}`
                : "No hay lotes que coincidan con los filtros"}
            </h3>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {lotes.length === 0
                ? "A medida que se generen nuevos lotes de certificados o carnets, aparecerán aquí automáticamente para marcar su impresión."
                : "Prueba cambiando el filtro de estado o limpiando la búsqueda."}
            </p>
            {lotes.length === 0 && (
              <button
                type="button"
                onClick={onSwitchToCalculator}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Calculator className="h-3.5 w-3.5" />
                Calcular Certificados/Carnets por Imprimir (Est.)
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                  </th>
                  <th className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() =>
                        setOsiSort((s) => (s === "desc" ? "asc" : "desc"))
                      }
                      className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-slate-900"
                    >
                      OSI / Emisión
                      {osiSort === "desc" ? (
                        <ArrowDown className="h-3.5 w-3.5 text-blue-600" />
                      ) : osiSort === "asc" ? (
                        <ArrowUp className="h-3.5 w-3.5 text-blue-600" />
                      ) : (
                        <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
                      )}
                    </button>
                  </th>
                  <th className="px-3 py-3">Empresa y Curso</th>
                  <th className="px-3 py-3">Certificados</th>
                  <th className="px-3 py-3">Carnets PVC</th>
                  <th className="w-16 px-3 py-3 text-center">Nota</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLotes.map((lote) => {
                  const certSaving =
                    savingKey === `${lote.batch_id}:certificados`;
                  const carnetSaving = savingKey === `${lote.batch_id}:carnets`;
                  const isEditingNote = editingNoteId === lote.batch_id;

                  return (
                    <tr
                      key={lote.batch_id}
                      className={`transition-colors hover:bg-slate-50/70 ${
                        selectedIds.has(lote.batch_id) ? "bg-blue-50/30" : ""
                      }`}
                    >
                      <td className="px-3 py-3 align-top">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(lote.batch_id)}
                          onChange={() => toggleSelectOne(lote.batch_id)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 align-top">
                        <div className="font-semibold text-slate-900">
                          OSI #{lote.nro_osi}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {formatShortDate(lote.fecha_emision)}
                        </div>
                      </td>
                      <td className="max-w-xs px-3 py-3 align-top">
                        <div className="font-medium text-slate-800 line-clamp-1">
                          {lote.company_name}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 line-clamp-2">
                          {lote.course_name}
                        </div>
                        {lote.notas && !isEditingNote && (
                          <div className="mt-1.5 inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                            <MessageSquare className="h-3 w-3 shrink-0 text-slate-400" />
                            <span>{lote.notas}</span>
                          </div>
                        )}
                        {isEditingNote && (
                          <div className="mt-2 flex items-center gap-1.5">
                            <input
                              type="text"
                              value={noteDraft}
                              onChange={(e) => setNoteDraft(e.target.value)}
                              placeholder="Ej: Faltan 2 carnets por cinta..."
                              maxLength={500}
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === "Enter") handleSaveNote(lote);
                                if (e.key === "Escape") {
                                  setEditingNoteId(null);
                                  setNoteDraft("");
                                }
                              }}
                              className="w-full rounded-md border border-blue-300 bg-white px-2 py-1 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-100"
                            />
                            <button
                              type="button"
                              disabled={savingNote}
                              onClick={() => handleSaveNote(lote)}
                              className="rounded-md bg-blue-600 p-1 text-white hover:bg-blue-700 disabled:opacity-50"
                              title="Guardar nota"
                            >
                              {savingNote ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Check className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(null);
                                setNoteDraft("");
                              }}
                              className="rounded-md border border-slate-200 bg-white p-1 text-slate-500 hover:text-slate-700"
                              title="Cancelar"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>

                      {/* Certificados toggle pill */}
                      <td className="whitespace-nowrap px-3 py-3 align-top">
                        <button
                          type="button"
                          disabled={certSaving}
                          onClick={() => handleToggle(lote, "certificados")}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
                            lote.certificados_impresos
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              : "border-amber-200 bg-amber-50 text-amber-800 hover:border-emerald-300 hover:bg-emerald-50/70 hover:text-emerald-700"
                          }`}
                          title={
                            lote.certificados_impresos
                              ? "Clic para volver a pendiente"
                              : "Clic para marcar certificados como impresos"
                          }
                        >
                          {certSaving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : lote.certificados_impresos ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <Printer className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {lote.certificados_impresos
                              ? "Impreso"
                              : "Pendiente"}{" "}
                            · {lote.certificados_count}
                          </span>
                        </button>
                        {lote.certificados_impresos &&
                          (lote.certificados_impresos_at ||
                            lote.certificados_impresos_by_name) && (
                            <div className="mt-1 text-[11px] text-slate-400">
                              {formatStamp(lote.certificados_impresos_at)}
                              {lote.certificados_impresos_by_name
                                ? ` · ${lote.certificados_impresos_by_name}`
                                : ""}
                            </div>
                          )}
                      </td>

                      {/* Carnets PVC toggle pill */}
                      <td className="whitespace-nowrap px-3 py-3 align-top">
                        {lote.carnets_count === 0 ? (
                          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-400">
                            {lote.emite_carnet ? "Sin generar" : "No aplica"}
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={carnetSaving}
                              onClick={() => handleToggle(lote, "carnets")}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
                                lote.carnets_impresos
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                  : "border-violet-200 bg-violet-50 text-violet-800 hover:border-emerald-300 hover:bg-emerald-50/70 hover:text-emerald-700"
                              }`}
                              title={
                                lote.carnets_impresos
                                  ? "Clic para volver a pendiente"
                                  : "Clic para marcar carnets como impresos"
                              }
                            >
                              {carnetSaving ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : lote.carnets_impresos ? (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              ) : (
                                <CreditCard className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {lote.carnets_impresos
                                  ? "Impreso"
                                  : "Pendiente"}{" "}
                                · {lote.carnets_count}
                              </span>
                            </button>
                            {lote.carnets_impresos &&
                              (lote.carnets_impresos_at ||
                                lote.carnets_impresos_by_name) && (
                                <div className="mt-1 text-[11px] text-slate-400">
                                  {formatStamp(lote.carnets_impresos_at)}
                                  {lote.carnets_impresos_by_name
                                    ? ` · ${lote.carnets_impresos_by_name}`
                                    : ""}
                                </div>
                              )}
                          </>
                        )}
                      </td>

                      {/* Note button */}
                      <td className="px-3 py-3 text-center align-top">
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingNote) {
                              setEditingNoteId(null);
                              setNoteDraft("");
                            } else {
                              setEditingNoteId(lote.batch_id);
                              setNoteDraft(lote.notas || "");
                            }
                          }}
                          className={`rounded-lg p-1.5 transition-colors ${
                            lote.notas
                              ? "bg-blue-50 text-blue-600 hover:bg-blue-100"
                              : "text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                          }`}
                          title={lote.notas ? "Editar nota" : "Agregar nota"}
                        >
                          <MessageSquare className="h-4 w-4" />
                        </button>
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
  );
}
