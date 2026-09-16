"use client";

import { useMemo, useState } from "react";
import { Button, Card, tokens } from "@copilot/ui";
import { toFieldErrors } from "@copilot/api-client";
import type { AiRole } from "@copilot/types";

import { useAvailablePermissions, useRolePermissions } from "../../hooks/use-roles";
import { useUpdateRolePermissions } from "../../hooks/use-role-mutations";
import { AccessControlError } from "./access-control-states";
import { PermissionGroup, groupPermissions } from "./permission-group";

/**
 * One role's permission set.
 *
 * **The save is a full replacement, not a delta**: the backend stores exactly
 * what it is sent, so an unchecked box is a revoked permission and an empty set
 * is a real revocation of everything. That is why the whole selection lives in
 * local state and goes out together on an explicit Save — saving on each toggle
 * would write the entire set on every click, and a half-finished edit would
 * already be in force.
 *
 * The vocabulary comes from `GET /permissions` at runtime. Nothing here knows
 * what permissions exist, which is what stops this panel offering one the
 * backend would refuse or hiding one it has added.
 */

const toSelection = (permissions: string[]): Set<string> => new Set(permissions);

const sameSelection = (selected: ReadonlySet<string>, stored: string[]): boolean =>
  selected.size === stored.length && stored.every((permission) => selected.has(permission));

export const RolePermissionsPanel = ({ role }: { role: AiRole }) => {
  const vocabulary = useAvailablePermissions();
  const stored = useRolePermissions(role.aiRoleId);
  const save = useUpdateRolePermissions();

  const storedPermissions = useMemo(() => stored.data?.permissions ?? [], [stored.data]);

  // The seed is keyed on the stored set's *content*, not the array: a refetch
  // returning the same permissions produces a new array every time, and keying
  // on identity would throw away an edit in progress for no reason. A genuine
  // server-side change does re-seed, deliberately — a stale edit must not be
  // saved back over somebody else's.
  const storedKey = storedPermissions.join("|");

  // Seeded during render rather than in an effect. An effect runs *after* the
  // paint, so the frame between the permissions arriving and the effect firing
  // would show every box unchecked and an "Unsaved changes" marker over an
  // untouched form. React re-renders immediately on this and commits neither.
  const [selection, setSelection] = useState<{ key: string | null; permissions: ReadonlySet<string> }>({
    key: null,
    permissions: new Set<string>()
  });

  if (selection.key !== storedKey) {
    setSelection({ key: storedKey, permissions: new Set(storedPermissions) });
  }

  const selected = selection.permissions;

  const setSelected = (update: (current: ReadonlySet<string>) => ReadonlySet<string>): void => {
    setSelection((current) => ({ key: current.key, permissions: update(current.permissions) }));
  };

  if (vocabulary.error) {
    return (
      <AccessControlError
        title="Could not load the permission list"
        error={vocabulary.error}
        permission="permission:view"
        what="Viewing permissions"
      />
    );
  }

  if (stored.error) {
    return (
      <AccessControlError
        title="Could not load this role's permissions"
        error={stored.error}
        permission="permission:view"
        what="Viewing permissions"
      />
    );
  }

  if (vocabulary.isPending || stored.isPending) {
    return <Card description="Loading permissions…" />;
  }

  const groups = groupPermissions(vocabulary.data);
  const dirty = !sameSelection(selected, storedPermissions);
  const saveFields = toFieldErrors(save.error);
  // An unknown permission is reported under `permissions` (and under its exact
  // index). It should be unreachable — every box comes from the vocabulary the
  // backend just sent — so it is shown rather than swallowed.
  const permissionsError = saveFields.permissions;

  const toggle = (permission: string, checked: boolean): void => {
    setSelected((current) => {
      const next = new Set(current);

      if (checked) {
        next.add(permission);
      } else {
        next.delete(permission);
      }

      return next;
    });
  };

  const setAll = (all: boolean): void => {
    setSelected(() => (all ? new Set(vocabulary.data) : new Set<string>()));
  };

  return (
    <Card title="Permissions">
      <div style={{ display: "grid", gap: tokens.space(4) }}>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: tokens.space(3) }}>
          <span style={{ fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>
            {selected.size} of {vocabulary.data.length} selected
          </span>

          <Button
            variant="secondary"
            disabled={save.isPending}
            onClick={() => {
              setAll(true);
            }}
          >
            Select all
          </Button>
          <Button
            variant="secondary"
            disabled={save.isPending}
            onClick={() => {
              setAll(false);
            }}
          >
            Clear all
          </Button>

          {dirty ? (
            <span style={{ fontSize: tokens.font.size.sm, color: tokens.color.danger }}>Unsaved changes</span>
          ) : null}
        </div>

        {stored.data.updatedAt === null ? (
          <p style={{ margin: 0, fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>
            This role has never been given permissions. Until it has, it grants nothing.
          </p>
        ) : null}

        {permissionsError === undefined ? null : (
          <p style={{ margin: 0, fontSize: tokens.font.size.md, color: tokens.color.danger }}>{permissionsError}</p>
        )}

        <div style={{ display: "grid", gap: tokens.space(3) }}>
          {groups.map((group) => (
            <PermissionGroup
              key={group.group}
              group={group.group}
              permissions={group.permissions}
              selected={selected}
              disabled={save.isPending}
              onToggle={toggle}
            />
          ))}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: tokens.space(3) }}>
          <Button
            disabled={!dirty || save.isPending}
            onClick={() => {
              // The complete set, ordered as the vocabulary is, so a saved set
              // reads back in the same order it was presented in.
              save.mutate({
                roleId: role.aiRoleId,
                body: { permissions: vocabulary.data.filter((permission) => selected.has(permission)) }
              });
            }}
          >
            {save.isPending ? "Saving…" : "Save permissions"}
          </Button>

          {dirty ? (
            <Button
              variant="secondary"
              disabled={save.isPending}
              onClick={() => {
                setSelected(() => toSelection(storedPermissions));
              }}
            >
              Discard changes
            </Button>
          ) : null}
        </div>

        <p style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
          Saving replaces this role&apos;s whole permission set. Anything left unchecked is revoked.
        </p>
      </div>
    </Card>
  );
};
