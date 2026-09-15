"use client";

import { Button, tokens } from "@copilot/ui";

import { useToast } from "../providers/toast-provider";

/**
 * "Global Toast Notifications" from the canvas's Dashboard Layout. Renders the
 * queue held by `ToastProvider`; it owns no state of its own.
 */
export const ToastRegion = () => {
  const { toasts, dismissToast } = useToast();

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      style={{
        position: "fixed",
        right: tokens.space(4),
        bottom: tokens.space(4),
        display: "grid",
        gap: tokens.space(2),
        zIndex: 900,
        maxWidth: "min(420px, calc(100vw - 32px))"
      }}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.tone === "error" ? "alert" : "status"}
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: tokens.space(3),
            padding: tokens.space(3),
            borderRadius: tokens.radius.md,
            border: `1px solid ${toast.tone === "error" ? tokens.color.danger : tokens.color.success}`,
            background: tokens.color.background,
            boxShadow: "0 8px 24px rgba(20, 22, 26, 0.18)",
            fontFamily: tokens.font.family,
            fontSize: tokens.font.size.md,
            color: tokens.color.text
          }}
        >
          <div style={{ flexGrow: 1, minWidth: 0 }}>
            <p style={{ margin: 0, wordBreak: "break-word" }}>{toast.message}</p>
            {/* The id the backend logged this failure under. */}
            {toast.requestId ? (
              <p
                style={{
                  margin: `${tokens.space(1)} 0 0`,
                  fontSize: tokens.font.size.sm,
                  color: tokens.color.textMuted
                }}
              >
                Request id: {toast.requestId}
              </p>
            ) : null}
          </div>

          <Button
            variant="ghost"
            aria-label="Dismiss"
            onClick={() => {
              dismissToast(toast.id);
            }}
            style={{ padding: `0 ${tokens.space(2)}`, lineHeight: 1.4 }}
          >
            ×
          </Button>
        </div>
      ))}
    </div>
  );
};
