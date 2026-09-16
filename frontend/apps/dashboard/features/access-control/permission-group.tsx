"use client";

import { tokens } from "@copilot/ui";

/**
 * The permission checkboxes for one group.
 *
 * Grouping is computed from the strings the API returned — the part before the
 * first `:` — and nothing about the vocabulary is stored here. A permission the
 * backend adds tomorrow appears in its group with no frontend change; a group
 * this file has never heard of renders under its own prefix rather than being
 * dropped.
 *
 * The checkbox is a plain input rather than a shared component: `@copilot/ui`
 * names exactly six components and a Checkbox is not among them, so adding one
 * would be an architecture change rather than a feature.
 */

/** `chat:conversation:create` -> `chat`. A string with no colon is its own group. */
export const groupOf = (permission: string): string => {
  const separator = permission.indexOf(":");

  return separator === -1 ? permission : permission.slice(0, separator);
};

/** `report-settings` -> `Report settings`. Display only; the value is never rewritten. */
export const groupLabel = (group: string): string => {
  const spaced = group.replace(/-/g, " ");

  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

/**
 * Groups in the order the API listed their first member, so the backend's own
 * grouping and order survive rather than being re-sorted into something else.
 */
export const groupPermissions = (permissions: string[]): Array<{ group: string; permissions: string[] }> => {
  const groups = new Map<string, string[]>();

  for (const permission of permissions) {
    const group = groupOf(permission);
    const existing = groups.get(group);

    if (existing === undefined) {
      groups.set(group, [permission]);
    } else {
      existing.push(permission);
    }
  }

  return [...groups].map(([group, entries]) => ({ group, permissions: entries }));
};

export interface PermissionGroupProps {
  group: string;
  permissions: string[];
  selected: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (permission: string, checked: boolean) => void;
}

export const PermissionGroup = ({ group, permissions, selected, disabled, onToggle }: PermissionGroupProps) => (
  <fieldset
    style={{
      margin: 0,
      padding: tokens.space(3),
      border: `1px solid ${tokens.color.border}`,
      borderRadius: tokens.radius.sm
    }}
  >
    <legend
      style={{
        padding: `0 ${tokens.space(1)}`,
        fontSize: tokens.font.size.sm,
        fontWeight: 600,
        color: tokens.color.textMuted,
        textTransform: "uppercase",
        letterSpacing: "0.04em"
      }}
    >
      {groupLabel(group)}
    </legend>

    <div style={{ display: "grid", gap: tokens.space(2) }}>
      {permissions.map((permission) => (
        <label
          key={permission}
          style={{
            display: "flex",
            alignItems: "center",
            gap: tokens.space(2),
            fontSize: tokens.font.size.md,
            color: disabled ? tokens.color.textMuted : tokens.color.text,
            fontFamily: tokens.font.family
          }}
        >
          <input
            type="checkbox"
            checked={selected.has(permission)}
            disabled={disabled}
            onChange={(event) => {
              onToggle(permission, event.target.checked);
            }}
          />
          {/* The permission string itself, never a friendly rewrite: this is the
              value the backend enforces, and an administrator granting it should
              see exactly what they are granting. */}
          <code style={{ fontSize: tokens.font.size.md }}>{permission}</code>
        </label>
      ))}
    </div>
  </fieldset>
);
