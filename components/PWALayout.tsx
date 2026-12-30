"use client";

import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { PWATopNav } from "./PWATopNav";
import { PWANavDrawer } from "./PWANavDrawer";
import { PWABreadcrumb } from "./PWABreadcrumb";
import { OfflineIndicator } from "./OfflineIndicator";
import { SyncBadge } from "./SyncBadge";
import { useNavigationContext } from "@/lib/navigation/use-navigation-context";
import { useInitNavigation } from "@/lib/navigation/use-init-navigation";
import { useKeyboardShortcuts, COMMON_SHORTCUTS } from "@/lib/navigation/use-keyboard-shortcuts";
import { getNavigationForContext } from "@/lib/navigation/navigation-config";

const SIDEBAR_STORAGE_KEY = "pwa_sidebar_open";

interface PWALayoutProps {
  children: React.ReactNode;
  title?: string;
  userName?: string;
  onLogout?: () => void;
  isNegociosReadOnly?: boolean;
}

export function PWALayout({
  children,
  title,
  userName,
  onLogout,
  isNegociosReadOnly = false,
}: PWALayoutProps) {
  const [isInShell, setIsInShell] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    }
    return false;
  });
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [hasRestored, setHasRestored] = useState(false);
  const pathname = usePathname();
  const context = useNavigationContext();

  // Initialize navigation caching on first load
  useInitNavigation();

  // Track last active portal or dashboard path for standalone PWA launch routing
  useEffect(() => {
    if (
      pathname &&
      (pathname.startsWith("/portal") || pathname.startsWith("/dashboard")) &&
      !pathname.endsWith("/login")
    ) {
      try {
        localStorage.setItem("pwa_install_path", pathname);
      } catch {}
    }
  }, [pathname]);

  // Detect if we're embedded in the PRISMA shell iframe.
  // When in the shell, the shell provides its own sidebar/nav — hide PWA chrome.
  useEffect(() => {
    try {
      setIsInShell(window.self !== window.top);
    } catch {
      setIsInShell(true);
    }
  }, []);

  // Restore sidebar state from localStorage (desktop preference)
  useEffect(() => {
    try {
      const stored = localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (stored !== null) {
        setIsMenuOpen(stored === "true");
      } else {
        // Default open on desktop, closed on mobile
        setIsMenuOpen(window.innerWidth >= 768);
      }
    } catch {
      setIsMenuOpen(false);
    }
    setHasRestored(true);
  }, []);

  // Persist sidebar state to localStorage
  useEffect(() => {
    // Skip until the restore effect has completed — otherwise we'd overwrite
    // the stored value with the default `false` before the restore's setState
    // is applied on the next render.
    if (!hasRestored) return;
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, String(isMenuOpen));
    } catch {
      // Non-fatal
    }
  }, [isMenuOpen, hasRestored]);

  // Close sidebar on route change (mobile behavior)
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setIsMenuOpen(false);
    }
  }, [pathname]);

  // Set up keyboard shortcuts
  useKeyboardShortcuts([
    {
      ...COMMON_SHORTCUTS.MENU_TOGGLE,
      handler: () => setIsMenuOpen(!isMenuOpen),
    },
  ]);

  // Get current page title from navigation if not provided
  let pageTitle = title;
  if (!pageTitle) {
    const nav = getNavigationForContext(context, isNegociosReadOnly);
    const findTitle = (items: any[]): string | undefined => {
      for (const item of items) {
        if (item.href === pathname) return item.label;
        if (item.children) {
          const found = findTitle(item.children);
          if (found) return found;
        }
      }
      return undefined;
    };
    pageTitle = findTitle(nav);
  }

  // Login pages render bare — no navbar/sidebar/chrome.
  // Login forms handle their own layout and offline UI.
  const isLoginPage = pathname.endsWith("/login");

  if (isLoginPage) {
    return <>{children}</>;
  }

  // When embedded in the PRISMA shell iframe, the shell provides navigation.
  // Render bare children — no PWA top nav, sidebar, or breadcrumbs.
  if (isInShell) {
    return <>{children}</>;
  }

  const handleLogout = async () => {
    try {
      localStorage.removeItem("pwa_install_path");
    } catch {}
    if (onLogout) {
      await onLogout();
    }
  };

  return (
    <div className="pwa-chrome h-screen bg-gray-50 flex flex-col overflow-hidden">
      {/* Top Navigation */}
      <PWATopNav
        title={pageTitle}
        context={context}
        userName={userName}
        isNegociosReadOnly={isNegociosReadOnly}
        onLogout={handleLogout}
        onSearchOpen={() => setIsMenuOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Navigation Drawer */}
        <PWANavDrawer
          isOpen={isMenuOpen}
          onClose={() => {
            // Only auto-close on mobile (slide-in drawer). On desktop the
            // sidebar is a persistent expand/collapse panel — navigating
            // should not collapse it.
            if (typeof window !== "undefined" && window.innerWidth < 768) {
              setIsMenuOpen(false);
            }
          }}
          onToggle={() => setIsMenuOpen(!isMenuOpen)}
          context={context}
          currentPath={pathname}
          isNegociosReadOnly={isNegociosReadOnly}
        />

        {/* Content */}
        <main className="flex-1 min-w-0 overflow-y-auto">
          {/* Breadcrumb */}
          <div className="sticky top-0 z-20 bg-white border-b border-gray-200 px-4 sm:px-6 lg:px-8 py-3">
            <PWABreadcrumb />
          </div>

          {/* Page Content */}
          <div className="p-4 sm:p-6 lg:p-8">
            {children}
          </div>
        </main>
      </div>

      {/* Offline Indicators (bottom right) */}
      <OfflineIndicator />
      <SyncBadge />
    </div>
  );
}
