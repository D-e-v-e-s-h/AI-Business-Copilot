"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

/**
 * "Global Toast Notifications" from the canvas's Dashboard Layout.
 *
 * Deliberately small: an in-memory queue for the result of an action the user
 * just took. It is **not** the Notifications feature — those are Firestore
 * documents served by `/api/notifications` and owned by their own dashboard
 * section. Nothing here is persisted or sent anywhere.
 */

export type ToastTone = "success" | "error";

export interface Toast {
  id: string;
  tone: ToastTone;
  message: string;
  /** Correlation id from the failed response, so a user can quote it. */
  requestId?: string | null;
}

interface ToastContextValue {
  toasts: Toast[];
  showToast: (toast: Omit<Toast, "id">) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue>({
  toasts: [],
  showToast: () => undefined,
  dismissToast: () => undefined
});

const DISMISS_AFTER_MS = 6_000;

let nextToastId = 0;

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback(
    (toast: Omit<Toast, "id">) => {
      nextToastId += 1;
      const id = `toast-${nextToastId}`;

      setToasts((current) => [...current, { ...toast, id }]);

      // Errors stay until dismissed: they usually carry a request id, and a
      // message that disappears before it is read is worse than none.
      if (toast.tone === "success") {
        setTimeout(() => {
          dismissToast(id);
        }, DISMISS_AFTER_MS);
      }
    },
    [dismissToast]
  );

  const value = useMemo<ToastContextValue>(
    () => ({ toasts, showToast, dismissToast }),
    [toasts, showToast, dismissToast]
  );

  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
};

export const useToast = (): ToastContextValue => useContext(ToastContext);
