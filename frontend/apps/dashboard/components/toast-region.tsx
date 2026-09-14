"use client";

import { tokens } from "@copilot/ui";

/**
 * "Global Toast Notifications" from the canvas's Dashboard Layout. A mount
 * point only: no toast store, queue or API in this milestone.
 */
export const ToastRegion = () => (
  <div
    id="toast-region"
    aria-live="polite"
    aria-atomic="false"
    style={{
      position: "fixed",
      right: tokens.space(4),
      bottom: tokens.space(4),
      display: "grid",
      gap: tokens.space(2),
      zIndex: 900
    }}
  />
);
