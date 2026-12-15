"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  User,
  KeyRound,
  Loader2,
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Mail,
  MessageCircle,
  Award,
  CalendarClock,
  ShieldCheck,
  Building2,
} from "lucide-react";
import Image from "next/image";
import { loginCliente } from "@/app/actions/cliente-portal";

export interface ClienteLoginBranding {
  prefilledUsername?: string;
  displayName?: string | null;
  companyName?: string | null;
  logoUrl?: string | null;
  qrErrorMessage?: string | null;
  existingSessionUsername?: string | null;
}

export function ClienteLoginForm({
  branding,
}: {
  branding?: ClienteLoginBranding;
} = {}) {
  const router = useRouter();
  const [username, setUsername] = useState(branding?.prefilledUsername ?? "");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(branding?.qrErrorMessage ?? null);
  const [showPassword, setShowPassword] = useState(false);
  const isSubmitting = useRef(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting.current) return;
    if (!username.trim() || !password) {
      setError("Ingresa tu usuario y contraseña para continuar.");
      return;
    }

    isSubmitting.current = true;
    setLoading(true);
    setError(null);

    try {
      const result = await loginCliente(username.trim(), password);

      if (result.success) {
        router.push("/portal/cliente/dashboard");
        router.refresh();
      } else {
        setError(result.error || "Error al iniciar sesión");
        isSubmitting.current = false;
        setLoading(false);
      }
    } catch {
      setError("Error inesperado al iniciar sesión. Intenta nuevamente.");
      isSubmitting.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col lg:grid lg:grid-cols-12 font-sans">
      {/* Left Architectural Light Showcase Panel */}
      <div className="hidden lg:flex lg:col-span-6 xl:col-span-7 relative flex-col justify-between p-12 xl:p-16 bg-white border-r border-slate-200/80 overflow-hidden">
        {/* Subtle architectural dot pattern */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.45]"
          style={{
            backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)",
            backgroundSize: "24px 24px",
          }}
          aria-hidden="true"
        />
        {/* Soft ambient light tint */}
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-96 h-96 rounded-full bg-emerald-50/80 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-center gap-3.5">
          <Image
            src="/logo.png"
            alt="SHA de Venezuela"
            width={878}
            height={275}
            className="h-10 w-auto"
            priority
          />
          <span className="h-5 w-px bg-slate-200" aria-hidden="true" />
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold tracking-wide uppercase bg-emerald-50 text-emerald-700 border border-emerald-200/70">
            Portal de Clientes
          </span>
        </div>

        <div className="relative z-10 max-w-xl my-auto py-10 space-y-8">
          <div className="space-y-4">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-600">
              Centro de Documentación y Cumplimiento
            </p>
            <h1 className="text-3xl xl:text-4xl font-semibold tracking-tight text-slate-900 leading-[1.15]">
              Toda tu documentación técnica y de capacitación, en un solo panel.
            </h1>
            <p className="text-base text-slate-500 leading-relaxed">
              Consulta, visualiza y descarga certificados, carnets PVC, constancias e informes técnicos emitidos por SHA de Venezuela con seguimiento claro de vigencias.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3.5">
            <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/95 border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                <Award className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Certificados, Carnets y Soportes
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Descarga lotes completos en ZIP, certificaciones de competencias y notas de entrega al instante.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/95 border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                <CalendarClock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Control de Próximas Renovaciones
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Visualiza alertas de vigencias próximas a vencer y coordina actualizaciones con tu ejecutivo.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/95 border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-100 text-[#EA580C] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Informes de Servicios Técnicos
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Accede a evaluaciones de higiene ocupacional y documentación técnica asociada a tus sedes.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-400">
          <span>© {new Date().getFullYear()} SHA de Venezuela, C.A.</span>
          <span>Plataforma PRISMA</span>
        </div>
      </div>

      {/* Right Sign-in Form Column */}
      <div className="flex-1 lg:col-span-6 xl:col-span-5 flex flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          {/* Mobile Brand Header */}
          <div className="flex flex-col items-center lg:hidden text-center space-y-3 mb-2">
            <Image
              src="/logo.png"
              alt="SHA de Venezuela"
              width={878}
              height={275}
              className="h-10 w-auto"
              priority
            />
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold tracking-wide uppercase bg-emerald-50 text-emerald-700 border border-emerald-200/70">
              Portal de Clientes
            </span>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_8px_30px_rgba(15,23,42,0.04)] p-7 sm:p-9">
            {branding?.companyName && (
              <div className="mb-6 flex items-center gap-3.5 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3.5">
                {branding.logoUrl ? (
                  <img
                    src={branding.logoUrl}
                    alt={branding.companyName}
                    className="h-11 w-11 rounded-lg border border-slate-200 bg-white object-contain p-1 shrink-0"
                  />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-white text-emerald-600">
                    <Building2 className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                    Acceso directo al portal
                  </p>
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {branding.companyName}
                  </p>
                  {branding.displayName && (
                    <p className="truncate text-xs text-slate-600">
                      {branding.displayName}
                    </p>
                  )}
                </div>
              </div>
            )}

            {branding?.existingSessionUsername && (
              <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
                Tienes una sesión activa como{" "}
                <strong className="font-semibold">
                  {branding.existingSessionUsername}
                </strong>
                . Ingresa la contraseña para cambiar de cuenta o{" "}
                <Link
                  href="/portal/cliente/dashboard"
                  className="font-semibold underline hover:text-amber-950"
                >
                  ir al panel actual
                </Link>
                .
              </div>
            )}

            <div className="mb-7">
              <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
                Iniciar sesión
              </h2>
              <p className="text-sm text-slate-500 mt-1.5">
                {branding?.prefilledUsername
                  ? "Ingresa tu contraseña actual para acceder a tu documentación."
                  : "Ingresa tus credenciales para acceder a tu panel de control."}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="space-y-1.5">
                <label
                  htmlFor="username"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Usuario
                </label>
                <div className="relative">
                  <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    id="username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="usuario.empresa"
                    autoComplete="username"
                    disabled={loading}
                    className="w-full h-11 pl-10 pr-3.5 text-sm text-slate-900 bg-white border border-slate-200 rounded-xl placeholder:text-slate-400 focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 transition-all disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Contraseña
                </label>
                <div className="relative">
                  <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    disabled={loading}
                    className="w-full h-11 pl-10 pr-11 text-sm text-slate-900 bg-white border border-slate-200 rounded-xl placeholder:text-slate-400 focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 transition-all disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 transition-colors"
                    tabIndex={-1}
                    aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <div className="p-3.5 bg-rose-50 border border-rose-200/80 rounded-xl flex items-start gap-2.5 text-rose-700 text-xs font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold shadow-sm shadow-emerald-600/15 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Verificando acceso...
                  </>
                ) : (
                  <>
                    Ingresar al Panel
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <div className="mt-7 pt-6 border-t border-slate-100">
              <p className="text-xs text-slate-500 text-center">
                ¿Necesitas acceso o asistencia con tu cuenta? Contacta a tu ejecutivo:
              </p>
              <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <a
                  href="https://wa.me/584122195393"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-emerald-700 bg-emerald-50/80 hover:bg-emerald-100/80 border border-emerald-200/60 transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  0412-2195393
                </a>
                <a
                  href="mailto:mercadeo@shadevenezuela.com.ve"
                  className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200/80 transition-colors truncate"
                >
                  <Mail className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                  <span className="truncate">Mercadeo</span>
                </a>
              </div>
            </div>
          </div>

          <p className="text-center text-[11px] text-slate-400 lg:hidden">
            © {new Date().getFullYear()} SHA de Venezuela, C.A. — Plataforma PRISMA
          </p>
        </div>
      </div>
    </div>
  );
}
