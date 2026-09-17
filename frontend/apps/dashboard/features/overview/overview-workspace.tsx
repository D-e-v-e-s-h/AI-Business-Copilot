"use client";

import { Card, tokens } from "@copilot/ui";

import { ApplicationsTile } from "./applications-tile";
import { LatestAnalyticsTile } from "./latest-analytics-tile";
import { NotificationsTile } from "./notifications-tile";
import { RecentActivityTile } from "./recent-activity-tile";
import { RecentReportsTile } from "./recent-reports-tile";
import { RolesTile } from "./roles-tile";

/**
 * Dashboard Overview - the ninth section on the canvas, and the last one that
 * could be built from contracts that already exist.
 *
 * There is no overview endpoint. The backend defines none, none was added, and
 * nothing here aggregates anything: each tile runs one of the section listings
 * the other eight pages already run, reads the `pagination.total` (or
 * `unreadCount`) that listing returned, and shows it. That is why the tiles are
 * counts and newest-five lists rather than trends - the API answers "how many
 * are there" and "what are the newest", so those are the two questions this page
 * asks.
 *
 * Six tiles across five permissions, and no reader is expected to hold all of
 * them. The tiles run independently and fail independently: a refused request
 * replaces one tile's body with the permission it needs and touches nothing
 * else, so an Employee - who holds `notification:view` and no other read here -
 * still gets a page that works, and still learns what to ask an administrator
 * for. Nothing is hidden ahead of the backend's answer.
 *
 * Read-only, and with no timer: there is no polling, no WebSocket and no
 * streaming anywhere in this dashboard. The page refreshes when its queries
 * refetch - on navigation, once the shared 30-second staleness window has
 * passed.
 */
export const OverviewWorkspace = () => (
  <div style={{ display: "grid", gap: tokens.space(5), fontFamily: tokens.font.family }}>
    <h1 style={{ margin: 0, fontSize: tokens.font.size.xl }}>Dashboard</h1>

    <Card description="A read-only summary of your company's Copilot. Each panel reads the section it links to; panels you do not have permission for say which permission they need." />

    {/* Counts first, at a width that keeps four or five figures on one line. */}
    <div style={{ display: "grid", gap: tokens.space(4), gridTemplateColumns: "repeat(auto-fit, minmax(min(300px, 100%), 1fr))" }}>
      <ApplicationsTile />
      <NotificationsTile />
      <RolesTile />
    </div>

    {/* Then the listings, which need room for a table. */}
    <div style={{ display: "grid", gap: tokens.space(4), gridTemplateColumns: "repeat(auto-fit, minmax(min(420px, 100%), 1fr))" }}>
      <RecentActivityTile />
      <RecentReportsTile />
      <LatestAnalyticsTile />
    </div>
  </div>
);
