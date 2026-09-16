"use client";

import { useState, type FormEvent } from "react";
import { Button, Input, tokens } from "@copilot/ui";
import { ApiError, toFieldErrors } from "@copilot/api-client";
import type { CreateAiRoleRequest, UpdateAiRoleRequest } from "@copilot/types";

/**
 * Create and edit in one component, because the backend's two bodies differ
 * only in which fields are optional.
 *
 * Validation is the backend's. The form checks no shape of its own — the length
 * caps, the reserved names, the duplicate name and the one-active-role-per-
 * mapping rule are all enforced server-side, and duplicating any of them here
 * would create two sources of truth that drift.
 */

export interface RoleFormValues {
  roleName: string;
  mappedMainRole: string;
}

export const emptyRoleFormValues: RoleFormValues = { roleName: "", mappedMainRole: "" };

export const toCreateRoleRequest = (values: RoleFormValues): CreateAiRoleRequest => ({
  roleName: values.roleName,
  mappedMainRole: values.mappedMainRole
});

/**
 * Only what changed — the backend requires at least one field and answers a
 * body that changes nothing with a validation error rather than a silent no-op.
 */
export const toUpdateRoleRequest = (values: RoleFormValues, initial: RoleFormValues): UpdateAiRoleRequest => {
  const body: UpdateAiRoleRequest = {};

  if (values.roleName !== initial.roleName) {
    body.roleName = values.roleName;
  }

  if (values.mappedMainRole !== initial.mappedMainRole) {
    body.mappedMainRole = values.mappedMainRole;
  }

  return body;
};

/**
 * Which field a 409 is about.
 *
 * A conflict is a bare `AppError` with no `fields`, so there is nothing to map
 * — but every conflict message quotes the offending value, and the caller knows
 * which value it just submitted. Matching the quoted text against the submitted
 * values attributes the message to a field **without parsing the backend's
 * English**: if the quote matches neither, or matches both because the two
 * fields were given the same value, it stays a form-level message rather than
 * being attached to a guess.
 */
export const conflictFieldOf = (error: unknown, values: RoleFormValues): keyof RoleFormValues | null => {
  if (!(error instanceof ApiError) || error.status !== 409) {
    return null;
  }

  const quoted = [...error.message.matchAll(/"([^"]*)"/g)].map((match) => match[1]);
  const matchesRoleName = values.roleName !== "" && quoted.includes(values.roleName);
  const matchesMapped = values.mappedMainRole !== "" && quoted.includes(values.mappedMainRole);

  if (matchesRoleName && !matchesMapped) {
    return "roleName";
  }

  if (matchesMapped && !matchesRoleName) {
    return "mappedMainRole";
  }

  return null;
};

const labelStyle = {
  display: "grid",
  gap: tokens.space(1),
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.text
} as const;

const hintStyle = {
  margin: 0,
  fontSize: tokens.font.size.sm,
  color: tokens.color.textMuted
} as const;

const FieldError = ({ message }: { message: string | undefined }) =>
  message === undefined ? null : (
    <p style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.danger }}>{message}</p>
  );

export interface RoleFormProps {
  mode: "create" | "edit";
  initialValues: RoleFormValues;
  submitting: boolean;
  error: unknown;
  onSubmit: (values: RoleFormValues) => void;
  onCancel?: () => void;
}

export const RoleForm = ({ mode, initialValues, submitting, error, onSubmit, onCancel }: RoleFormProps) => {
  const [values, setValues] = useState<RoleFormValues>(initialValues);

  // Field-level messages from the backend's VALIDATION_ERROR envelope, keyed by
  // this form's own field names. A bare `body` key is how "at least one field
  // must be provided" arrives, and it belongs above the fields rather than on
  // one of them.
  const fields = toFieldErrors(error);
  const conflictField = conflictFieldOf(error, values);
  const conflictMessage = error instanceof ApiError && error.status === 409 ? error.message : undefined;

  const formLevelMessage = conflictField === null ? conflictMessage ?? fields.body : fields.body;

  const update = (key: keyof RoleFormValues, value: string): void => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onSubmit(values);
  };

  const unchanged =
    mode === "edit" &&
    values.roleName === initialValues.roleName &&
    values.mappedMainRole === initialValues.mappedMainRole;

  return (
    <form onSubmit={handleSubmit} style={{ display: "grid", gap: tokens.space(4), maxWidth: "560px" }}>
      {formLevelMessage === undefined ? null : (
        <p style={{ margin: 0, fontSize: tokens.font.size.md, color: tokens.color.danger }}>{formLevelMessage}</p>
      )}

      <label style={labelStyle}>
        Role name
        <Input
          value={values.roleName}
          onChange={(event) => {
            update("roleName", event.target.value);
          }}
          required
        />
        <p style={hintStyle}>The label people read. Must be unique within your company.</p>
        <FieldError message={conflictField === "roleName" ? conflictMessage : fields.roleName} />
      </label>

      <label style={labelStyle}>
        Mapped main role
        <Input
          value={values.mappedMainRole}
          onChange={(event) => {
            update("mappedMainRole", event.target.value);
          }}
          required
        />
        <p style={hintStyle}>
          Matched against the role your main application puts in its token — exactly, including capitalisation. Only
          one active role per mapped main role.
        </p>
        <FieldError message={conflictField === "mappedMainRole" ? conflictMessage : fields.mappedMainRole} />
      </label>

      <div style={{ display: "flex", gap: tokens.space(2) }}>
        <Button type="submit" disabled={submitting || unchanged}>
          {submitting ? "Saving…" : mode === "create" ? "Create role" : "Save changes"}
        </Button>

        {onCancel === undefined ? null : (
          <Button type="button" variant="secondary" disabled={submitting} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>

      {unchanged ? <p style={hintStyle}>Change a field to save.</p> : null}
    </form>
  );
};
