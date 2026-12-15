"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Printer, Calculator } from "lucide-react";
import {
  getLotesImpresionAction,
  getImpresionCalculatorItemsAction,
} from "@/app/actions/control-impresion";
import type {
  LoteImpresionItem,
  ImpresionCalculatorItem,
} from "@/lib/impresion-cutoff";
import { LotesImpresionTab } from "./components/LotesImpresionTab";
import { CalculadoraImpresionTab } from "./components/CalculadoraImpresionTab";
import { useToast } from "@/lib/ui/toast-context";

type ActiveTab = "lotes" | "calculadora";

export function ControlImpresionClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { addToast } = useToast();

  const tabParam = searchParams.get("tab");
  const urlTab: ActiveTab = tabParam === "calculadora" ? "calculadora" : "lotes";
  const [activeTab, setActiveTab] = useState<ActiveTab>(urlTab);
  const [syncedTabParam, setSyncedTabParam] = useState(tabParam);
  if (tabParam !== syncedTabParam) {
    setSyncedTabParam(tabParam);
    setActiveTab(urlTab);
  }

  const [lotes, setLotes] = useState<LoteImpresionItem[]>([]);
  const [loadingLotes, setLoadingLotes] = useState(true);

  const [calcItems, setCalcItems] = useState<ImpresionCalculatorItem[]>([]);
  const [loadingCalc, setLoadingCalc] = useState(true);

  const loadLotes = useCallback(async () => {
    setLoadingLotes(true);
    const res = await getLotesImpresionAction();
    setLoadingLotes(false);
    if (res.success) {
      setLotes(res.data);
    } else {
      addToast(res.error || "Error al cargar lotes de impresión", "error");
    }
  }, [addToast]);

  // Fetch both lightweight RPCs in parallel so switching tabs is instant
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getLotesImpresionAction(),
      getImpresionCalculatorItemsAction(undefined, 700),
    ]).then(([lotesRes, calcRes]) => {
      if (cancelled) return;
      setLoadingLotes(false);
      setLoadingCalc(false);
      if (lotesRes.success) {
        setLotes(lotesRes.data);
      } else {
        addToast(lotesRes.error || "Error al cargar lotes de impresión", "error");
      }
      if (calcRes.success) {
        setCalcItems(calcRes.data);
      } else {
        addToast(
          calcRes.error || "Error al cargar OSIs para cálculo de impresión",
          "error"
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [addToast]);

  const handleTabChange = (next: ActiveTab) => {
    setActiveTab(next);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", next);
    router.replace(`?${params.toString()}`, { scroll: false });
  };

  return (
    <div className="min-h-screen bg-slate-50/70">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
                <Printer className="h-5 w-5" />
              </div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                Control de Impresión
              </h1>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Seguimiento de lotes impresos (certificados y carnets PVC) y
              cálculo estimado de certificados por imprimir.
            </p>
          </div>

          {/* Tab switcher */}
          <div className="inline-flex max-w-full flex-wrap self-start rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
            <button
              type="button"
              onClick={() => handleTabChange("lotes")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                activeTab === "lotes"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <Printer className="h-3.5 w-3.5" />
              Control de Lotes
            </button>
            <button
              type="button"
              onClick={() => handleTabChange("calculadora")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                activeTab === "calculadora"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <Calculator className="h-3.5 w-3.5 shrink-0" />
              <span>Calcular Certificados/Carnets por Imprimir (Est.)</span>
            </button>
          </div>
        </div>

        {/* Active Tab Content */}
        {activeTab === "lotes" ? (
          <LotesImpresionTab
            lotes={lotes}
            loading={loadingLotes}
            onRefresh={loadLotes}
            onLotesChange={setLotes}
            onSwitchToCalculator={() => handleTabChange("calculadora")}
          />
        ) : (
          <CalculadoraImpresionTab
            initialItems={calcItems}
            loadingInitial={loadingCalc}
          />
        )}
      </div>
    </div>
  );
}
