"use client";

import { useState } from "react";
import {
  Search,
  X,
  SlidersHorizontal,
  IdCard,
  Layers,
  Calendar,
} from "lucide-react";
import type { ClienteCertificateFilters, ClienteFilterOptions } from "@/types";
import DebouncedInput from "@/components/performance/debounced-input";

interface ClienteFiltersProps {
  filters: ClienteCertificateFilters;
  onChange: (filters: ClienteCertificateFilters) => void;
  onClear: () => void;
  options: ClienteFilterOptions;
  showSedeFilter?: boolean;
  showCiudadFilter?: boolean;
  totalBatchesCount?: number;
}

export function ClienteFilters({
  filters,
  onChange,
  onClear,
  options,
  showSedeFilter = false,
  showCiudadFilter = false,
  totalBatchesCount,
}: ClienteFiltersProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);

  const advancedCount = [
    filters.courseId,
    filters.cityId,
    filters.sedeId,
    filters.dateFrom,
    filters.dateTo,
  ].filter(Boolean).length;

  const hasActiveFilters =
    !!filters.searchTerm ||
    filters.type === "carnets" ||
    advancedCount > 0;

  const updateFilter = (updates: Partial<ClienteCertificateFilters>) => {
    onChange({ ...filters, ...updates });
  };

  const selectedCourseName = options.courses.find((c) => c.id === filters.courseId)?.nombre;
  const selectedCityName = options.cities.find((c) => c.id === filters.cityId)?.nombre_ciudad;
  const selectedSedeName = options.sedes.find((s) => s.id === filters.sedeId)?.nombre_sede;

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-4 space-y-3.5">
      {/* Primary Toolbar Row */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
        {/* Search Input */}
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none z-10" />
          <DebouncedInput
            value={filters.searchTerm || ""}
            onChange={(val) => updateFilter({ searchTerm: val.trim() || undefined })}
            placeholder="Buscar por participante, cédula o Nro. OSI..."
            delay={350}
            className="w-full h-10 pl-10 pr-9 text-sm text-slate-900 bg-slate-50/70 border border-slate-200 rounded-xl placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 transition-all"
          />
          {filters.searchTerm && (
            <button
              type="button"
              onClick={() => updateFilter({ searchTerm: undefined })}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 transition-colors cursor-pointer"
              title="Limpiar búsqueda"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Document Type Segmented Toggle */}
        <div className="inline-flex items-center p-1 rounded-xl bg-slate-100/90 border border-slate-200/70 shrink-0">
          <button
            type="button"
            onClick={() => updateFilter({ type: "all" })}
            className={`inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-all flex-1 md:flex-initial cursor-pointer ${
              filters.type !== "carnets"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Todos</span>
          </button>
          <button
            type="button"
            onClick={() => updateFilter({ type: "carnets" })}
            className={`inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-all flex-1 md:flex-initial cursor-pointer ${
              filters.type === "carnets"
                ? "bg-white text-sky-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <IdCard className="w-3.5 h-3.5" />
            <span>Con Carnet PVC</span>
          </button>
        </div>

        {/* Advanced Filters Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className={`inline-flex items-center justify-center gap-2 h-10 px-3.5 rounded-xl text-xs font-semibold border transition-all flex-1 md:flex-initial cursor-pointer ${
              showAdvanced || advancedCount > 0
                ? "bg-emerald-50/70 text-emerald-800 border-emerald-200"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filtros</span>
            {advancedCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold bg-emerald-600 text-white font-mono">
                {advancedCount}
              </span>
            )}
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center justify-center gap-1 h-10 px-3 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200/80 transition-colors cursor-pointer"
              title="Restablecer todos los filtros"
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Limpiar</span>
            </button>
          )}
        </div>
      </div>

      {/* Expandable Structured Filter Grid */}
      {showAdvanced && (
        <div className="pt-3.5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Course */}
          <div className="space-y-1">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Capacitación / Curso
            </label>
            <select
              value={filters.courseId || ""}
              onChange={(e) =>
                updateFilter({
                  courseId: e.target.value ? Number(e.target.value) : undefined,
                })
              }
              className="w-full h-9 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10"
            >
              <option value="">Todos los cursos ({options.courses.length})</option>
              {options.courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.nombre}
                </option>
              ))}
            </select>
          </div>

          {/* Sede */}
          {showSedeFilter && options.sedes.length > 0 && (
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Sede
              </label>
              <select
                value={filters.sedeId || ""}
                onChange={(e) =>
                  updateFilter({
                    sedeId: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
                className="w-full h-9 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10"
              >
                <option value="">Todas las sedes</option>
                {options.sedes.map((sede) => (
                  <option key={sede.id} value={sede.id}>
                    {sede.nombre_sede}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Ciudad */}
          {showCiudadFilter && options.cities.length > 0 && (
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Ciudad
              </label>
              <select
                value={filters.cityId || ""}
                onChange={(e) =>
                  updateFilter({
                    cityId: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
                className="w-full h-9 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10"
              >
                <option value="">Todas las ciudades</option>
                {options.cities.map((city) => (
                  <option key={city.id} value={city.id}>
                    {city.nombre_ciudad}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Date Range */}
          <div className="space-y-1 sm:col-span-2 lg:col-span-1">
            <label className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <Calendar className="w-3 h-3" />
              Emisión (desde / hasta)
            </label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={filters.dateFrom || ""}
                onChange={(e) =>
                  updateFilter({ dateFrom: e.target.value || undefined })
                }
                aria-label="Fecha desde"
                className="min-w-0 w-full h-9 px-2.5 text-xs text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10"
              />
              <input
                type="date"
                value={filters.dateTo || ""}
                onChange={(e) =>
                  updateFilter({ dateTo: e.target.value || undefined })
                }
                aria-label="Fecha hasta"
                className="min-w-0 w-full h-9 px-2.5 text-xs text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10"
              />
            </div>
          </div>
        </div>
      )}

      {/* Active Filter Chips */}
      {hasActiveFilters && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {filters.searchTerm && (
            <FilterChip
              label={`Búsqueda: "${filters.searchTerm}"`}
              onRemove={() => updateFilter({ searchTerm: undefined })}
            />
          )}
          {filters.type === "carnets" && (
            <FilterChip
              label="Solo con Carnet PVC"
              onRemove={() => updateFilter({ type: "all" })}
            />
          )}
          {selectedCourseName && (
            <FilterChip
              label={`Curso: ${selectedCourseName}`}
              onRemove={() => updateFilter({ courseId: undefined })}
            />
          )}
          {selectedSedeName && (
            <FilterChip
              label={`Sede: ${selectedSedeName}`}
              onRemove={() => updateFilter({ sedeId: undefined })}
            />
          )}
          {selectedCityName && (
            <FilterChip
              label={`Ciudad: ${selectedCityName}`}
              onRemove={() => updateFilter({ cityId: undefined })}
            />
          )}
          {(filters.dateFrom || filters.dateTo) && (
            <FilterChip
              label={`Emisión: ${filters.dateFrom || "..."} → ${filters.dateTo || "..."}`}
              onRemove={() => updateFilter({ dateFrom: undefined, dateTo: undefined })}
            />
          )}
          {totalBatchesCount != null && (
            <span className="ml-auto text-xs text-slate-500 font-mono tabular-nums">
              {totalBatchesCount} {totalBatchesCount === 1 ? "lote" : "lotes"}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function FilterChip({
  label,
  onRemove,
}: {
  label: string;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg text-xs font-medium bg-emerald-50/80 text-emerald-800 border border-emerald-200/70">
      <span className="max-w-[220px] truncate">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        className="p-0.5 rounded hover:bg-emerald-200/60 transition-colors cursor-pointer"
        aria-label={`Quitar filtro ${label}`}
      >
        <X className="w-3 h-3" />
      </button>
    </span>
  );
}
