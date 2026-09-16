"use client";

import { Card, tokens } from "@copilot/ui";

/**
 * The section's one piece of standing explanation.
 *
 * The six predefined roles are **not named here on purpose**. They are backend
 * code constants with no document and no id; `GET /roles` excludes them, and no
 * endpoint returns their names. Listing them in this file would put a second
 * copy of a backend constant in the frontend, free to drift from the one the
 * authorization middleware actually falls back to. When somebody tries to claim
 * one, the backend answers 409 naming that role, and *that* message is what the
 * form shows.
 */
export const PredefinedRolesNote = () => (
  <Card title="About roles">
    <div style={{ display: "grid", gap: tokens.space(2), fontSize: tokens.font.size.md, color: tokens.color.text }}>
      <p style={{ margin: 0 }}>
        Predefined roles are built into the system, are not shown or editable here, and their names are reserved.
      </p>
      <p style={{ margin: 0, color: tokens.color.textMuted }}>
        This page manages your company&apos;s custom roles. A role grants its permissions to everyone whose main
        application role matches its mapped main role — and only while the role is active. One active role per mapped
        main role.
      </p>
      <p style={{ margin: 0, color: tokens.color.textMuted }}>
        Roles cannot be deleted; deactivate one to stop it granting anything.
      </p>
    </div>
  </Card>
);
