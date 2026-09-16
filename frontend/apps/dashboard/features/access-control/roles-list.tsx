"use client";

import { useState } from "react";
import { Badge, Button, Card, Table, tokens, type TableColumn } from "@copilot/ui";
import type { AiRole } from "@copilot/types";

import { DEFAULT_ROLE_PAGE_SIZE, useRoles } from "../../hooks/use-roles";
import { AccessControlError } from "./access-control-states";
import { RolesPagination } from "./roles-pagination";

/**
 * The company's custom roles, filtered by active state and paged.
 *
 * `isActive` is sent as the literal `true`/`false` the backend's enum accepts,
 * and "Any" sends no parameter at all — the DTO is strict and rejects an empty
 * one.
 */

const filterLabelStyle = {
  display: "flex",
  alignItems: "center",
  gap: tokens.space(2),
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.textMuted
} as const;

const selectStyle = {
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.text,
  background: tokens.color.background,
  padding: `${tokens.space(1)} ${tokens.space(2)}`,
  border: `1px solid ${tokens.color.border}`,
  borderRadius: tokens.radius.sm
} as const;

type ActiveFilter = "any" | "true" | "false";

export interface RolesListProps {
  selectedRoleId: string;
  onSelect: (roleId: string) => void;
  onCreate: () => void;
}

export const RolesList = ({ selectedRoleId, onSelect, onCreate }: RolesListProps) => {
  const [page, setPage] = useState(1);
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>("any");

  const { data, error, isPending, isFetching } = useRoles({
    page,
    limit: DEFAULT_ROLE_PAGE_SIZE,
    ...(activeFilter === "any" ? {} : { isActive: activeFilter === "true" })
  });

  const columns: Array<TableColumn<AiRole>> = [
    { key: "roleName", header: "Role", render: (role) => role.roleName },
    { key: "mappedMainRole", header: "Mapped main role", render: (role) => <code>{role.mappedMainRole}</code> },
    {
      key: "isActive",
      header: "State",
      render: (role) => <Badge tone={role.isActive ? "success" : "neutral"}>{role.isActive ? "ACTIVE" : "INACTIVE"}</Badge>
    },
    {
      key: "updatedAt",
      header: "Updated",
      render: (role) => new Date(role.updatedAt).toLocaleDateString()
    },
    {
      key: "open",
      header: "",
      render: (role) => (
        <Button
          variant="secondary"
          disabled={role.aiRoleId === selectedRoleId}
          onClick={() => {
            onSelect(role.aiRoleId);
          }}
        >
          {role.aiRoleId === selectedRoleId ? "Selected" : "Manage"}
        </Button>
      )
    }
  ];

  return (
    <div style={{ display: "grid", gap: tokens.space(4) }}>
      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: tokens.space(3) }}>
        <label style={filterLabelStyle}>
          State
          <select
            value={activeFilter}
            onChange={(event) => {
              setActiveFilter(event.target.value as ActiveFilter);
              // A filter change re-pages from the start; page 3 of one filter is
              // rarely page 3 of another.
              setPage(1);
            }}
            style={selectStyle}
          >
            <option value="any">Any</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </select>
        </label>

        <Button onClick={onCreate}>New role</Button>
      </div>

      {error ? (
        <AccessControlError
          title="Could not load roles"
          error={error}
          permission="role:view"
          what="Viewing roles"
        />
      ) : isPending ? (
        <Card description="Loading roles…" />
      ) : (
        <Card>
          <div style={{ overflowX: "auto" }}>
            <Table
              columns={columns}
              rows={data.data}
              rowKey={(role) => role.aiRoleId}
              emptyMessage={
                activeFilter === "any"
                  ? "No custom roles yet. Predefined roles are built in and are not listed here."
                  : `No ${activeFilter === "true" ? "active" : "inactive"} custom roles.`
              }
            />
          </div>

          <RolesPagination pagination={data.pagination} isFetching={isFetching} onPageChange={setPage} />
        </Card>
      )}
    </div>
  );
};
