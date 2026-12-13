"use client";

import { useState, useRef, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  LogOut,
  Mail,
  MessageCircle,
  Headphones,
  ChevronDown,
  Building2,
} from "lucide-react";
import { toTitleCase } from "@/utils/string-utils";

interface ClientePortalShellProps {
  children: React.ReactNode;
  footer?: React.ReactNode;
  displayName?: string;
  empresaNombre?: string;
  logoUrl?: string | null;
  onLogout: () => Promise<void>;
}

const CONTACT_EMAIL = "mercadeo@shadevenezuela.com.ve";
const CONTACT_WHATSAPP = "584122195393";
const CONTACT_PHONE_DISPLAY = "0412-2195393";

export function ClientePortalShell({
  children,
  footer,
  displayName,
  empresaNombre,
  logoUrl,
  onLogout,
}: ClientePortalShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showSupportMenu, setShowSupportMenu] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const supportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
      }
      if (supportMenuRef.current && !supportMenuRef.current.contains(event.target as Node)) {
        setShowSupportMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Login renders full-viewport with its own light architectural layout
  if (pathname?.endsWith("/login")) {
    return <>{children}</>;
  }

  const formattedUser = displayName ? toTitleCase(displayName) : "Usuario";
  const initials = formattedUser
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("") || "U";

  const whatsappSupportUrl = `https://wa.me/${CONTACT_WHATSAPP}?text=${encodeURIComponent(
    `Hola, soy ${formattedUser}${empresaNombre ? ` de ${empresaNombre}` : ""}. Necesito asistencia desde el Portal de Clientes de SHA de Venezuela.`,
  )}`;

  const handleLogoutClick = async () => {
    setLoggingOut(true);
    setShowUserMenu(false);
    try {
      await onLogout();
      router.push("/portal/cliente/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900 font-sans">
      {/* Slim Frosted-White Architectural Header */}
      <header className="sticky top-0 z-40 h-16 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          {/* Left: SHA Brand + Portal Tag */}
          <div className="flex items-center gap-3.5 min-w-0">
            <Link
              href="/portal/cliente/dashboard"
              className="flex items-center shrink-0 hover:opacity-85 transition-opacity"
            >
              <Image
                src="/logo.png"
                alt="SHA de Venezuela"
                width={878}
                height={275}
                className="h-8 sm:h-9 w-auto"
                priority
              />
            </Link>
            <span className="hidden sm:block h-5 w-px bg-slate-200" aria-hidden="true" />
            <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold tracking-wide uppercase bg-emerald-50 text-emerald-700 border border-emerald-200/70">
              Portal de Clientes
            </span>
          </div>

          {/* Right: Support Contact + User Account Menu */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Support / Executive Contact Popover */}
            <div className="relative" ref={supportMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setShowSupportMenu((v) => !v);
                  setShowUserMenu(false);
                }}
                className="inline-flex items-center gap-2 h-9 px-3 rounded-xl text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:border-slate-300 hover:text-slate-900 hover:bg-slate-50 transition-all"
                title="Contactar a tu ejecutivo"
              >
                <Headphones className="w-3.5 h-3.5 text-emerald-600" />
                <span className="hidden md:inline">Soporte y Renovaciones</span>
              </button>

              {showSupportMenu && (
                <div className="absolute right-0 mt-2 w-72 bg-white rounded-2xl shadow-lg shadow-slate-900/5 border border-slate-200/90 p-3 z-50">
                  <div className="px-2 pb-2.5 mb-2 border-b border-slate-100">
                    <p className="text-xs font-semibold text-slate-900">
                      Atención al Cliente SHA
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                      Coordina renovaciones, consultas o solicitudes con tu ejecutivo comercial.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <a
                      href={whatsappSupportUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setShowSupportMenu(false)}
                      className="flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-emerald-50/80 transition-colors group"
                    >
                      <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                        <MessageCircle className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-800 group-hover:text-emerald-700">
                          WhatsApp Comercial
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {CONTACT_PHONE_DISPLAY}
                        </p>
                      </div>
                    </a>
                    <a
                      href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(
                        `Consulta Portal de Clientes${empresaNombre ? ` — ${empresaNombre}` : ""}`,
                      )}`}
                      onClick={() => setShowSupportMenu(false)}
                      className="flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-slate-50 transition-colors group"
                    >
                      <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200/70 text-slate-600 flex items-center justify-center shrink-0">
                        <Mail className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-800">
                          Correo Electrónico
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {CONTACT_EMAIL}
                        </p>
                      </div>
                    </a>
                  </div>
                </div>
              )}
            </div>

            {/* User Menu */}
            <div className="relative" ref={userMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setShowUserMenu((v) => !v);
                  setShowSupportMenu(false);
                }}
                className="inline-flex items-center gap-2.5 h-10 pl-1.5 pr-2.5 rounded-xl bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50/70 transition-all"
              >
                <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center text-xs font-semibold tracking-tight shrink-0">
                  {initials}
                </div>
                <span className="hidden sm:inline text-sm font-semibold text-slate-800 max-w-[160px] truncate">
                  {formattedUser}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {showUserMenu && (
                <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl shadow-lg shadow-slate-900/5 border border-slate-200/90 py-2 z-50">
                  <div className="px-4 py-2.5 border-b border-slate-100">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {formattedUser}
                    </p>
                    {empresaNombre && (
                      <div className="flex items-center gap-1.5 mt-1 text-xs text-slate-500">
                        {logoUrl ? (
                          <Image
                            src={logoUrl}
                            alt={empresaNombre}
                            width={16}
                            height={16}
                            className="w-4 h-4 rounded object-contain shrink-0"
                          />
                        ) : (
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate">{empresaNombre}</span>
                      </div>
                    )}
                  </div>

                  <div className="p-1.5">
                    <button
                      type="button"
                      onClick={handleLogoutClick}
                      disabled={loggingOut}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors disabled:opacity-50"
                    >
                      <LogOut className="w-4 h-4" />
                      {loggingOut ? "Cerrando sesión..." : "Cerrar Sesión"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full">{children}</main>

      {/* Subtle Footer */}
      {footer}
    </div>
  );
}
