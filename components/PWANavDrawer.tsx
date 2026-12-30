"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Wifi,
  WifiOff,
  LayoutGrid,
  SlidersHorizontal,
} from "lucide-react";
import {
  getNavigationForContext,
  getContextInfo,
  type NavigationContext,
  type NavItem,
} from "@/lib/navigation/navigation-config";
import { useCapacitacionRole } from "@/lib/navigation/capacitacion-role-context";
import {
  ROLE_SELECTOR_ENABLED,
  CAPACITACION_ROLES,
} from "@/lib/navigation/capacitacion-roles";
import { useBadgeCounts } from "@/lib/navigation/use-badge-counts";
import { useOnlineStatus } from "@/lib/offline/use-online-status";

interface PWANavDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onToggle: () => void;
  context: NavigationContext;
  currentPath: string;
  isNegociosReadOnly?: boolean;
}

export function PWANavDrawer({
  isOpen,
  onClose,
  onToggle,
  context,
  currentPath,
  isNegociosReadOnly = false,
}: PWANavDrawerProps) {
  const router = useRouter();
  const { role, selectRole, openSelector } = useCapacitacionRole();
  const isRoleFiltered =
    ROLE_SELECTOR_ENABLED &&
    context === "dashboard" &&
    !isNegociosReadOnly &&
    role !== null &&
    role !== "todos";

  const navItems = useMemo(
    () =>
      getNavigationForContext(
        context,
        isNegociosReadOnly,
        ROLE_SELECTOR_ENABLED && context === "dashboard" ? role : undefined,
      ),
    [context, isNegociosReadOnly, role],
  );
  const contextInfo = getContextInfo(context);
  const badgeCounts = useBadgeCounts(context);
  const isOnline = useOnlineStatus();
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set());

  // Auto-expand any navigation group whose children contain the current active route
  useEffect(() => {
    const autoExpanded = new Set<string>();
    navItems.forEach((item) => {
      if (item.children?.some((child) => child.href !== "#" && currentPath.startsWith(child.href))) {
        autoExpanded.add(item.id);
      }
    });
    if (autoExpanded.size > 0) {
      setExpandedItems((prev) => new Set([...prev, ...autoExpanded]));
    }
  }, [currentPath, navItems]);

  const toggleExpanded = (id: string) => {
    const newExpanded = new Set(expandedItems);
    if (newExpanded.has(id)) {
      newExpanded.delete(id);
    } else {
      newExpanded.add(id);
    }
    setExpandedItems(newExpanded);
  };

  const isActive = (href: string) => {
    if (href === "#") return false;
    if (href === "/dashboard/capacitacion") {
      return currentPath === href;
    }
    return currentPath.startsWith(href);
  };

  // Desktop: isOpen = expanded (labels), !isOpen = collapsed (icons only)
  // Mobile: isOpen = visible, !isOpen = hidden (slid off-screen)

  const isDev = process.env.NODE_ENV === "development";

  const renderNavItem = (item: NavItem, depth = 0) => {
    // Skip dev-only items in production
    if (item.devOnly && !isDev) return null;

    const hasChildren = item.children && item.children.length > 0;
    const isExpanded = expandedItems.has(item.id);
    const active = isActive(item.href);
    const badgeCount = badgeCounts[item.id];
    const isOnlineOnly = item.requiresOnline && !isOnline;

    return (
      <div key={item.id}>
        {hasChildren ? (
          <button
            onClick={() => toggleExpanded(item.id)}
            title={item.label}
            className={`w-full flex items-center justify-between px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
              active
                ? `${contextInfo.bgColor} ${contextInfo.textColor}`
                : "text-gray-700 hover:bg-gray-100"
            } ${isOnlineOnly ? "opacity-50 cursor-not-allowed" : ""} ${
              isOpen ? "md:px-4" : "md:px-0 md:justify-center"
            }`}
            disabled={isOnlineOnly}
          >
            <div className="flex items-center gap-2 min-w-0">
              <item.icon className="w-4 h-4 flex-shrink-0" />
              <span className={`truncate ${isOpen ? "inline" : "hidden md:hidden"}`}>{item.label}</span>
              {badgeCount && badgeCount > 0 && (
                <span className={`ml-auto mr-2 inline-flex items-center justify-center px-2 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700 ${
                  isOpen ? "md:inline" : "md:absolute md:right-1 md:top-1 md:mr-0 md:px-1 md:text-[10px]"
                }`}>
                  {badgeCount}
                </span>
              )}
            </div>
            <ChevronDown
              className={`w-4 h-4 transition-transform flex-shrink-0 ${isExpanded ? "rotate-180" : ""} ${isOpen ? "md:inline" : "md:hidden"}`}
            />
          </button>
        ) : item.external ? (
          <a
            href={item.href}
            onClick={onClose}
            title={item.label}
            className={`flex items-center justify-between px-4 py-2 text-sm font-medium rounded-lg transition-colors text-gray-700 hover:bg-gray-100 ${
              isOnlineOnly ? "opacity-50 cursor-not-allowed pointer-events-none" : ""
            } ${isOpen ? "md:px-4" : "md:px-0 md:justify-center"}`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <item.icon className="w-4 h-4 flex-shrink-0" />
              <span className={`truncate ${isOpen ? "inline" : "hidden md:hidden"}`}>{item.label}</span>
            </div>
            {isOnlineOnly && <WifiOff className={`w-4 h-4 text-gray-400 flex-shrink-0 ${isOpen ? "md:inline" : "md:hidden"}`} />}
          </a>
        ) : (
          <Link
            href={item.href}
            onClick={onClose}
            title={item.label}
            className={`flex items-center justify-between px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
              active
                ? `${contextInfo.bgColor} ${contextInfo.textColor}`
                : "text-gray-700 hover:bg-gray-100"
            } ${isOnlineOnly ? "opacity-50 cursor-not-allowed pointer-events-none" : ""} ${
              isOpen ? "md:px-4" : "md:px-0 md:justify-center"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <item.icon className="w-4 h-4 flex-shrink-0" />
              <span className={`truncate ${isOpen ? "inline" : "hidden md:hidden"}`}>{item.label}</span>
              {badgeCount && badgeCount > 0 && (
                <span className={`ml-auto inline-flex items-center justify-center px-2 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700 ${
                  isOpen ? "md:inline" : "md:absolute md:right-1 md:top-1 md:mr-0 md:px-1 md:text-[10px]"
                }`}>
                  {badgeCount}
                </span>
              )}
            </div>
            {isOnlineOnly && <WifiOff className={`w-4 h-4 text-gray-400 flex-shrink-0 ${isOpen ? "md:inline" : "md:hidden"}`} />}
          </Link>
        )}

        {/* Children */}
        {hasChildren && isExpanded && (
          <div className="ml-2 border-l border-gray-200 pl-2 space-y-1 mt-1">
            {item.children!.map((child) => renderNavItem(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const activeRoleMeta = role ? CAPACITACION_ROLES[role] : null;
  const ActiveRoleIcon = activeRoleMeta?.icon;

  return (
    <>
      {/* Mobile Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-50 md:hidden"
          onClick={onClose}
        />
      )}

      {/* Drawer */}
      {/* Mobile: fixed slide-in/out. Desktop: sticky, collapses to icon-only (w-16) when !isOpen */}
      <div
        className={`fixed left-0 top-16 bottom-0 w-64 bg-white border-r border-gray-200 shadow-lg transform transition-all duration-300 z-50 md:z-30 overflow-y-auto overflow-x-hidden self-start flex flex-col ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        } md:sticky md:top-0 md:h-full md:shadow-none md:flex-shrink-0 md:translate-x-0 ${
          isOpen ? "md:w-64" : "md:w-16"
        }`}
      >
        <div className={`space-y-2 flex-1 ${isOpen ? "p-4" : "p-2"}`}>
          {/* Online Status Indicator */}
          <div className={`flex items-center gap-2 px-2 py-2 rounded-lg bg-gray-50 text-xs font-medium text-gray-600 mb-3 ${
            isOpen ? "md:justify-start" : "md:justify-center md:px-0"
          }`}>
            {isOnline ? (
              <>
                <Wifi className="w-4 h-4 text-green-600 flex-shrink-0" />
                <span className={isOpen ? "md:inline" : "md:hidden"}>En línea</span>
              </>
            ) : (
              <>
                <WifiOff className="w-4 h-4 text-amber-600 flex-shrink-0" />
                <span className={isOpen ? "md:inline" : "md:hidden"}>Sin conexión</span>
              </>
            )}
          </div>

          {/* Active Role Space Banner (Dashboard only, dev-only for now) */}
          {ROLE_SELECTOR_ENABLED &&
            context === "dashboard" &&
            !isNegociosReadOnly &&
            activeRoleMeta &&
            ActiveRoleIcon && (
            <button
              type="button"
              onClick={() => {
                openSelector();
                if (currentPath !== "/dashboard/capacitacion") {
                  router.push("/dashboard/capacitacion?selector=1");
                }
                onClose();
              }}
              title={`Espacio: ${activeRoleMeta.shortLabel} (clic para cambiar)`}
              className={`w-full mb-3 rounded-xl border transition-all cursor-pointer flex items-center gap-2.5 ${activeRoleMeta.theme.pillBg} ${activeRoleMeta.theme.pillBorder} hover:brightness-95 ${
                isOpen ? "px-3 py-2 text-left" : "p-2 justify-center"
              }`}
            >
              <div
                className={`w-7 h-7 rounded-lg bg-gradient-to-br ${activeRoleMeta.theme.gradient} flex items-center justify-center flex-shrink-0 shadow-2xs`}
              >
                <ActiveRoleIcon className="w-3.5 h-3.5 text-white" />
              </div>
              {isOpen && (
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 leading-none">
                    Espacio activo
                  </p>
                  <p className={`text-xs font-bold truncate mt-0.5 ${activeRoleMeta.theme.pillText}`}>
                    {activeRoleMeta.shortLabel}
                  </p>
                </div>
              )}
              {isOpen && (
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
              )}
            </button>
          )}

          {/* Navigation Items */}
          {navItems.map((item) => renderNavItem(item))}

          {/* Quick "Show All Modules" escape hatch when sidebar is filtered */}
          {isRoleFiltered && isOpen && (
            <div className="pt-3 mt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => selectRole("todos")}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                <span className="truncate">Ver todos los módulos</span>
              </button>
            </div>
          )}
        </div>

        {/* Collapse/Expand Toggle — bottom of sidebar (desktop only) */}
        <div className="md:sticky md:bottom-0 md:left-0 md:right-0 md:bg-white md:border-t md:border-gray-100 md:p-2">
          <button
            onClick={onToggle}
            className="hidden md:flex w-full items-center justify-center gap-2 py-2 text-xs font-medium text-gray-500 hover:bg-gray-100 rounded-lg transition-colors"
            aria-label={isOpen ? "Contraer menú" : "Expandir menú"}
            title={isOpen ? "Contraer menú" : "Expandir menú"}
          >
            {isOpen ? (
              <>
                <ChevronLeft className="w-4 h-4" />
                <span>Contraer</span>
              </>
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>
    </>
  );
}
