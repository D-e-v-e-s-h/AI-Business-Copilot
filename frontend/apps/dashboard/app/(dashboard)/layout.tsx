import type { ReactNode } from "react";
import { tokens } from "@copilot/ui";

import { Header } from "../../components/header";
import { Sidebar } from "../../components/sidebar";
import { ToastRegion } from "../../components/toast-region";

/**
 * Dashboard Layout (Architecture_Design.excalidraw):
 *   Sidebar, Header, Company Context, User Menu, Main Content,
 *   Global Toast Notifications.
 *
 * A Server Component: nothing here holds state or handles an event, so the
 * client boundary stays at the providers in the root layout.
 *
 * There is deliberately no authentication guard, no redirect-to-login and no
 * session check. The Copilot owns no login, and a guard here would be the first
 * step towards inventing one.
 */
const DashboardLayout = ({ children }: { children: ReactNode }) => (
  <div style={{ display: "flex", minHeight: "100vh", background: tokens.color.background }}>
    <Sidebar />
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, minWidth: 0 }}>
      <Header />
      <main style={{ flexGrow: 1, padding: tokens.space(6) }}>{children}</main>
    </div>
    <ToastRegion />
  </div>
);

export default DashboardLayout;
