import { Suspense } from "react";
import { ControlImpresionClient } from "./ControlImpresionClient";

export const metadata = {
  title: "Control de Impresión | Capacitación",
  description:
    "Control de lotes impresos de certificados y carnets PVC, y cálculo estimado de certificados por imprimir.",
};

export default function ControlImpresionPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
          Cargando Control de Impresión...
        </div>
      }
    >
      <ControlImpresionClient />
    </Suspense>
  );
}
