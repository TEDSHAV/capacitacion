"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, usePathname } from "next/navigation";
import { LogOut, ChevronDown, Check, SlidersHorizontal } from "lucide-react";
import { PWAGlobalSearch } from "./PWAGlobalSearch";
import { getContextInfo, type NavigationContext } from "@/lib/navigation/navigation-config";
import { useCapacitacionRole } from "@/lib/navigation/capacitacion-role-context";
import {
  ROLE_SELECTOR_ENABLED,
  CAPACITACION_ROLES,
  ALL_ROLE_IDS,
  type CapacitacionRoleId,
} from "@/lib/navigation/capacitacion-roles";
import { toTitleCase } from "@/utils/string-utils";

interface PWATopNavProps {
  title?: string;
  context: NavigationContext;
  userName?: string;
  isNegociosReadOnly?: boolean;
  onLogout?: () => void;
  onSearchOpen?: () => void;
}

export function PWATopNav({
  title,
  context,
  userName,
  isNegociosReadOnly = false,
  onLogout,
  onSearchOpen,
}: PWATopNavProps) {
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showRoleMenu, setShowRoleMenu] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const roleMenuRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const contextInfo = getContextInfo(context);
  const { role, selectRole, openSelector } = useCapacitacionRole();

  const showRoleSwitcher =
    ROLE_SELECTOR_ENABLED && context === "dashboard" && !isNegociosReadOnly;
  const activeRoleMeta = role ? CAPACITACION_ROLES[role] : CAPACITACION_ROLES.todos;
  const ActiveRoleIcon = activeRoleMeta.icon;

  // Close menus when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
      }
      if (roleMenuRef.current && !roleMenuRef.current.contains(event.target as Node)) {
        setShowRoleMenu(false);
      }
    };

    if (showUserMenu || showRoleMenu) {
      document.addEventListener("mousedown", handleClickOutside);
    }

    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showUserMenu, showRoleMenu]);

  const handleOpenRoleSelector = () => {
    setShowRoleMenu(false);
    openSelector();
    if (pathname !== "/dashboard/capacitacion") {
      router.push("/dashboard/capacitacion?selector=1");
    }
  };

  const handleQuickRoleSelect = (nextRole: CapacitacionRoleId) => {
    selectRole(nextRole);
    setShowRoleMenu(false);
  };

  return (
    <nav className={`sticky top-0 z-40 border-b ${contextInfo.borderColor} bg-white shadow-sm`}>
      <div className="max-w-full mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between items-center h-16 sm:h-16">
          {/* Left: Logo */}
          <div className="flex items-center gap-3">
            {/* Logo only — no text branding */}
            <Link href={getHomeHref(context)} className="flex items-center hover:opacity-80 transition-opacity">
              <Image
                src="/logo.png"
                alt="SHA de Venezuela"
                width={878}
                height={275}
                className="h-7 sm:h-9 lg:h-11 w-auto"
                priority
              />
            </Link>
          </div>

          {/* Center: Page Title */}
          {title && (
            <div className="hidden md:block flex-1 text-center px-4">
              <h1 className="text-lg font-semibold text-gray-900 truncate">{title}</h1>
            </div>
          )}

          {/* Right: Role Switcher + Search + User Menu */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Role Workspace Switcher (Dashboard only) */}
            {showRoleSwitcher && (
              <div className="relative" ref={roleMenuRef}>
                <button
                  type="button"
                  onClick={() => setShowRoleMenu((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    role
                      ? `${activeRoleMeta.theme.pillBg} ${activeRoleMeta.theme.pillText} ${activeRoleMeta.theme.pillBorder} hover:brightness-95`
                      : "bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200/70"
                  }`}
                  title="Cambiar espacio de trabajo por rol"
                >
                  <ActiveRoleIcon className="w-3.5 h-3.5 flex-shrink-0" />
                  <span className="hidden sm:inline max-w-[130px] truncate">
                    {role ? activeRoleMeta.shortLabel : "Elegir espacio"}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 opacity-70 transition-transform ${
                      showRoleMenu ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {showRoleMenu && (
                  <div className="absolute right-0 mt-2 w-72 bg-white rounded-2xl shadow-xl border border-slate-200 py-2 z-50 overflow-hidden">
                    <div className="px-3.5 py-2 border-b border-slate-100">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Espacio de Trabajo
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Filtra el menú y el inicio según tu rol
                      </p>
                    </div>

                    <div className="p-1.5 space-y-0.5">
                      {ALL_ROLE_IDS.map((roleId) => {
                        const meta = CAPACITACION_ROLES[roleId];
                        const Icon = meta.icon;
                        const isSelected = role === roleId;

                        return (
                          <button
                            key={roleId}
                            type="button"
                            onClick={() => handleQuickRoleSelect(roleId)}
                            className={`w-full flex items-start gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                              isSelected
                                ? "bg-slate-100/90"
                                : "hover:bg-slate-50"
                            }`}
                          >
                            <div
                              className={`w-8 h-8 rounded-lg bg-gradient-to-br ${meta.theme.gradient} flex items-center justify-center flex-shrink-0 mt-0.5 shadow-2xs`}
                            >
                              <Icon className="w-4 h-4 text-white" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {meta.shortLabel}
                                </span>
                                {isSelected && (
                                  <Check className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 line-clamp-1">
                                {meta.subtitle}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="border-t border-slate-100 p-1.5">
                      <button
                        type="button"
                        onClick={handleOpenRoleSelector}
                        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-950 hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Abrir pantalla de selección</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Global Search */}
            <PWAGlobalSearch onOpen={onSearchOpen} />

            {/* User Menu Dropdown */}
            <div className="relative" ref={userMenuRef}>
              <button
                onClick={() => setShowUserMenu(!showUserMenu)}
                className="flex items-center gap-2 px-3 py-2 hover:bg-gray-100 rounded-lg transition-colors"
              >
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-400 to-blue-600 flex items-center justify-center">
                  <span className="text-xs font-bold text-white">
                    {userName?.charAt(0).toUpperCase() || "U"}
                  </span>
                </div>
                <span className="hidden sm:inline text-sm font-medium text-gray-700">
                  {userName ? toTitleCase(userName.split(" ")[0]) : "Usuario"}
                </span>
              </button>

              {/* Dropdown Menu */}
              {showUserMenu && (
                <div className="absolute right-0 mt-2 w-48 bg-white rounded-lg shadow-lg border border-gray-200 py-2 z-50">
                  {userName && (
                    <div className="px-4 py-2 border-b border-gray-100">
                      <p className="text-sm font-medium text-gray-900">{toTitleCase(userName)}</p>
                      <p className="text-xs text-gray-500 capitalize">
                        {context.replace("portal-", "").replace("-", " ")}
                      </p>
                    </div>
                  )}

                  <button
                    onClick={() => {
                      setShowUserMenu(false);
                      onLogout?.();
                    }}
                    className="w-full flex items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    Cerrar Sesión
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </nav>
  );
}

/**
 * Get home URL for a context
 */
function getHomeHref(context: NavigationContext): string {
  switch (context) {
    case "portal-facilitador":
      return "/portal/facilitador/dashboard";
    case "portal-cliente":
      return "/portal/cliente/dashboard";
    case "dashboard":
      return "/dashboard/capacitacion";
    default:
      return "/";
  }
}
