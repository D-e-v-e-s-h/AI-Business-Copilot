import { mountWidget } from "./bootstrap/mount";
import { resolveWidgetConfig } from "./token-provider/resolve-config";
import type { WidgetConfig, WidgetInstance } from "./types";

/**
 * PUBLIC API (Architecture_Design.excalidraw): `AIBusinessCopilot.init(config)`.
 *
 * WIDGET INTEGRATION FLOW:
 *   Customer application authenticates its user and generates a JWT
 *     -> provides tokenProvider()
 *     -> AIBusinessCopilot.init({ applicationId, tokenProvider })
 *     -> user opens the widget
 *     -> widget calls tokenProvider()
 *     -> JWT attached as a Bearer token
 *     -> POST /api/chat/applications/:applicationId/messages
 *     -> backend validates the JWT, checks company/application ownership,
 *        applies RBAC, and answers.
 *
 * The bundle is IIFE with `output.extend`, so the library name attaches to
 * `window.AIBusinessCopilot` without clobbering anything the page already put
 * there.
 */

let instance: WidgetInstance | null = null;

const init = (config: WidgetConfig): WidgetInstance => {
  // Re-initialising replaces the previous widget rather than stacking a second
  // launcher onto the page - a customer SPA can re-run this on navigation.
  destroy();

  const resolved = resolveWidgetConfig(config);
  instance = mountWidget(resolved);

  return instance;
};

function destroy(): void {
  if (instance !== null) {
    instance.destroy();
    instance = null;
  }
}

export { init, destroy };
export type { WidgetConfig, WidgetInstance } from "./types";
