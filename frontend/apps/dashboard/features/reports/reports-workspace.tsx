"use client";

import { tokens } from "@copilot/ui";

import { ReportSettingsPanel } from "./report-settings-panel";
import { ReportsList } from "./reports-list";

/**
 * The Reports section: what the scheduled pipeline has produced, and the
 * settings that produce it.
 *
 * Two backend resources, one dashboard section, because that is how the canvas
 * names it — `reports/` is one of the nine, and there is no `report-settings/`.
 */
export const ReportsWorkspace = () => (
  <div style={{ display: "grid", gap: tokens.space(5), fontFamily: tokens.font.family }}>
    <h1 style={{ margin: 0, fontSize: tokens.font.size.xl }}>Reports</h1>

    <ReportsList />

    <ReportSettingsPanel />
  </div>
);
