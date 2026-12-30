"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import {
  ROLE_SELECTOR_ENABLED,
  type CapacitacionRoleId,
  isValidCapacitacionRole,
} from "./capacitacion-roles";

const ROLE_STORAGE_KEY = "capacitacion_workspace_role";
const REMEMBER_STORAGE_KEY = "capacitacion_workspace_remember";

interface CapacitacionRoleContextValue {
  /** Currently active workspace role, or null when the user hasn't picked one yet */
  role: CapacitacionRoleId | null;
  /** True once initial client hydration from localStorage / URL has completed */
  hydrated: boolean;
  /** Whether the full-screen Role Selector Gate is open on the home page */
  isSelectorOpen: boolean;
  /** Whether to remember the chosen role across sessions */
  rememberChoice: boolean;
  setRememberChoice: (remember: boolean) => void;
  /** Switch to a role and dismiss the selector gate */
  selectRole: (nextRole: CapacitacionRoleId, options?: { remember?: boolean }) => void;
  /** Re-open the Role Selector Gate */
  openSelector: () => void;
  /** Close the selector gate (only if a role is already set) */
  closeSelector: () => void;
}

const CapacitacionRoleContext = createContext<CapacitacionRoleContextValue | null>(
  null,
);

export function CapacitacionRoleProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [role, setRole] = useState<CapacitacionRoleId | null>(
    ROLE_SELECTOR_ENABLED ? null : "todos",
  );
  const [hydrated, setHydrated] = useState(!ROLE_SELECTOR_ENABLED);
  const [isSelectorOpen, setIsSelectorOpen] = useState(false);
  const [rememberChoice, setRememberChoiceState] = useState(true);

  // Hydrate initial role from URL (?rol=...) or localStorage
  useEffect(() => {
    if (!ROLE_SELECTOR_ENABLED) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const urlRole = params.get("rol");
      const urlSelector = params.get("selector") === "1";

      const storedRemember = localStorage.getItem(REMEMBER_STORAGE_KEY);
      const shouldRemember = storedRemember !== "false";
      setRememberChoiceState(shouldRemember);

      if (urlSelector) {
        const storedRole = localStorage.getItem(ROLE_STORAGE_KEY);
        if (isValidCapacitacionRole(storedRole)) {
          setRole(storedRole);
        }
        setIsSelectorOpen(true);
      } else if (isValidCapacitacionRole(urlRole)) {
        setRole(urlRole);
        setIsSelectorOpen(false);
        if (shouldRemember) {
          localStorage.setItem(ROLE_STORAGE_KEY, urlRole);
        }
      } else {
        const storedRole = shouldRemember
          ? localStorage.getItem(ROLE_STORAGE_KEY)
          : sessionStorage.getItem(ROLE_STORAGE_KEY);

        if (isValidCapacitacionRole(storedRole)) {
          setRole(storedRole);
          setIsSelectorOpen(false);
        } else {
          setRole(null);
          setIsSelectorOpen(true);
        }
      }
    } catch {
      setRole(null);
      setIsSelectorOpen(true);
    } finally {
      setHydrated(true);
    }
  }, []);

  // Sync changes across browser tabs
  useEffect(() => {
    if (!ROLE_SELECTOR_ENABLED) return;
    const handleStorage = (e: StorageEvent) => {
      if (e.key === ROLE_STORAGE_KEY && isValidCapacitacionRole(e.newValue)) {
        setRole(e.newValue);
        setIsSelectorOpen(false);
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const setRememberChoice = useCallback((remember: boolean) => {
    if (!ROLE_SELECTOR_ENABLED) return;
    setRememberChoiceState(remember);
    try {
      localStorage.setItem(REMEMBER_STORAGE_KEY, String(remember));
      if (!remember) {
        localStorage.removeItem(ROLE_STORAGE_KEY);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const selectRole = useCallback(
    (nextRole: CapacitacionRoleId, options?: { remember?: boolean }) => {
      if (!ROLE_SELECTOR_ENABLED) return;
      const shouldRemember = options?.remember ?? rememberChoice;
      setRole(nextRole);
      setIsSelectorOpen(false);
      try {
        localStorage.setItem(REMEMBER_STORAGE_KEY, String(shouldRemember));
        if (shouldRemember) {
          localStorage.setItem(ROLE_STORAGE_KEY, nextRole);
          sessionStorage.setItem(ROLE_STORAGE_KEY, nextRole);
        } else {
          localStorage.removeItem(ROLE_STORAGE_KEY);
          sessionStorage.setItem(ROLE_STORAGE_KEY, nextRole);
        }
        // Clean transient ?selector=1 or stale ?rol= params so refreshing keeps the chosen workspace
        const url = new URL(window.location.href);
        if (url.searchParams.has("selector") || url.searchParams.has("rol")) {
          url.searchParams.delete("selector");
          url.searchParams.delete("rol");
          window.history.replaceState({}, "", url.pathname + url.search + url.hash);
        }
      } catch {
        // Non-fatal
      }
    },
    [rememberChoice],
  );

  const openSelector = useCallback(() => {
    if (!ROLE_SELECTOR_ENABLED) return;
    setIsSelectorOpen(true);
  }, []);

  const closeSelector = useCallback(() => {
    setIsSelectorOpen((prev) => (role ? false : prev));
  }, [role]);

  const value = useMemo<CapacitacionRoleContextValue>(
    () => ({
      role,
      hydrated,
      isSelectorOpen,
      rememberChoice,
      setRememberChoice,
      selectRole,
      openSelector,
      closeSelector,
    }),
    [
      role,
      hydrated,
      isSelectorOpen,
      rememberChoice,
      setRememberChoice,
      selectRole,
      openSelector,
      closeSelector,
    ],
  );

  return (
    <CapacitacionRoleContext.Provider value={value}>
      {children}
    </CapacitacionRoleContext.Provider>
  );
}

/**
 * Access the current Capacitación workspace role.
 * Safe to call outside the provider (returns a fallback "todos" view).
 */
export function useCapacitacionRole(): CapacitacionRoleContextValue {
  const ctx = useContext(CapacitacionRoleContext);
  if (!ctx) {
    return {
      role: "todos",
      hydrated: true,
      isSelectorOpen: false,
      rememberChoice: true,
      setRememberChoice: () => {},
      selectRole: () => {},
      openSelector: () => {},
      closeSelector: () => {},
    };
  }
  return ctx;
}
