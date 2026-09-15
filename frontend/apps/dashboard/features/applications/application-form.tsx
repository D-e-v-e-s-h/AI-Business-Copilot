"use client";

import { useState, type FormEvent } from "react";
import { Button, Input, tokens } from "@copilot/ui";
import type {
  ApplicationCredentials,
  ApplicationType,
  AuthenticationType,
  CreateApplicationRequest,
  UpdateApplicationRequest
} from "@copilot/types";
import { APPLICATION_TYPES, AUTHENTICATION_TYPES } from "@copilot/types";

import { toFieldErrors } from "@copilot/api-client";

/**
 * Create and edit in one component, because the backend's create and update
 * bodies differ only in which fields are optional.
 *
 * Validation is the backend's. The form performs no shape checking of its own:
 * every rule — the origin format, the URL policy, the credential shape per
 * authentication type, `settingsPath` when `injectSettings` is on — is enforced
 * by Zod on the server, and duplicating it here would create two sources of
 * truth that drift. What the form does instead is render `error.fields` back
 * against the inputs that produced them.
 *
 * Credentials are write-only: the API returns `hasCredentials` and never the
 * values, so an edit form starts with the fields blank and sends them only when
 * the user actually types something.
 */

export interface ApplicationFormValues {
  applicationName: string;
  applicationType: ApplicationType;
  baseApiUrl: string;
  swaggerUrl: string;
  allowedOrigins: string;
  authenticationType: AuthenticationType;
  bearerToken: string;
  apiKey: string;
  headerName: string;
  clientId: string;
  clientSecret: string;
  tokenUrl: string;
  injectSettings: boolean;
  settingsPath: string;
}

export const emptyFormValues: ApplicationFormValues = {
  applicationName: "",
  applicationType: "OTHER",
  baseApiUrl: "",
  swaggerUrl: "",
  allowedOrigins: "",
  authenticationType: "NONE",
  bearerToken: "",
  apiKey: "",
  headerName: "",
  clientId: "",
  clientSecret: "",
  tokenUrl: "",
  injectSettings: false,
  settingsPath: ""
};

/** One origin per line: a comma would be ambiguous inside a URL. */
export const parseAllowedOrigins = (value: string): string[] =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

export const buildCredentials = (values: ApplicationFormValues): ApplicationCredentials | undefined => {
  switch (values.authenticationType) {
    case "BEARER":
      return values.bearerToken === "" ? undefined : { bearerToken: values.bearerToken };
    case "API_KEY":
      return values.apiKey === "" && values.headerName === ""
        ? undefined
        : { apiKey: values.apiKey, headerName: values.headerName };
    case "OAUTH2":
      return values.clientId === "" && values.clientSecret === "" && values.tokenUrl === ""
        ? undefined
        : { clientId: values.clientId, clientSecret: values.clientSecret, tokenUrl: values.tokenUrl };
    default:
      // NONE: the backend rejects credentials outright, so none are sent.
      return undefined;
  }
};

export const toCreateRequest = (values: ApplicationFormValues): CreateApplicationRequest => {
  const credentials = buildCredentials(values);

  return {
    applicationName: values.applicationName,
    applicationType: values.applicationType,
    baseApiUrl: values.baseApiUrl,
    swaggerUrl: values.swaggerUrl,
    allowedOrigins: parseAllowedOrigins(values.allowedOrigins),
    authenticationType: values.authenticationType,
    ...(credentials === undefined ? {} : { credentials }),
    injectSettings: values.injectSettings,
    ...(values.injectSettings && values.settingsPath !== "" ? { settingsPath: values.settingsPath } : {})
  };
};

/**
 * Only what changed. The backend requires at least one field, rejects
 * `credentials` without `authenticationType`, and **replaces** `allowedOrigins`
 * rather than merging — so an unchanged list is omitted entirely rather than
 * resent.
 */
export const toUpdateRequest = (
  values: ApplicationFormValues,
  initial: ApplicationFormValues
): UpdateApplicationRequest => {
  const body: UpdateApplicationRequest = {};

  if (values.applicationName !== initial.applicationName) {
    body.applicationName = values.applicationName;
  }

  if (values.applicationType !== initial.applicationType) {
    body.applicationType = values.applicationType;
  }

  if (values.baseApiUrl !== initial.baseApiUrl) {
    body.baseApiUrl = values.baseApiUrl;
  }

  if (values.swaggerUrl !== initial.swaggerUrl) {
    body.swaggerUrl = values.swaggerUrl;
  }

  if (values.allowedOrigins !== initial.allowedOrigins) {
    body.allowedOrigins = parseAllowedOrigins(values.allowedOrigins);
  }

  if (values.injectSettings !== initial.injectSettings) {
    body.injectSettings = values.injectSettings;
  }

  if (values.settingsPath !== initial.settingsPath) {
    body.settingsPath = values.settingsPath;
  }

  const credentials = buildCredentials(values);
  const authenticationTypeChanged = values.authenticationType !== initial.authenticationType;

  if (authenticationTypeChanged || credentials !== undefined) {
    // The backend refuses credentials without an authenticationType, so the two
    // always travel together.
    body.authenticationType = values.authenticationType;

    if (credentials !== undefined) {
      body.credentials = credentials;
    }
  }

  return body;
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

const selectStyle = {
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.text,
  background: tokens.color.background,
  padding: `${tokens.space(2)} ${tokens.space(3)}`,
  border: `1px solid ${tokens.color.border}`,
  borderRadius: tokens.radius.sm,
  width: "100%"
} as const;

const FieldError = ({ message }: { message: string | undefined }) =>
  message === undefined ? null : (
    <p style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.danger }}>{message}</p>
  );

export interface ApplicationFormProps {
  mode: "create" | "edit";
  initialValues: ApplicationFormValues;
  submitting: boolean;
  error: unknown;
  hasCredentials?: boolean;
  onSubmit: (values: ApplicationFormValues) => void;
  onCancel?: () => void;
}

export const ApplicationForm = ({
  mode,
  initialValues,
  submitting,
  error,
  hasCredentials = false,
  onSubmit,
  onCancel
}: ApplicationFormProps) => {
  const [values, setValues] = useState<ApplicationFormValues>(initialValues);

  // Field-level messages from the backend's VALIDATION_ERROR envelope, keyed by
  // this form's own field names. The backend sends "body.applicationName";
  // toFieldErrors strips the request-component prefix and folds nested paths
  // onto their top-level field.
  const fields = toFieldErrors(error);

  const update = <TKey extends keyof ApplicationFormValues>(key: TKey, value: ApplicationFormValues[TKey]): void => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onSubmit(values);
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: "grid", gap: tokens.space(4), maxWidth: "640px" }}>
      <label style={labelStyle}>
        Application name
        <Input
          value={values.applicationName}
          onChange={(event) => {
            update("applicationName", event.target.value);
          }}
          required
        />
        <FieldError message={fields.applicationName} />
      </label>

      <label style={labelStyle}>
        Application type
        <select
          value={values.applicationType}
          onChange={(event) => {
            update("applicationType", event.target.value as ApplicationType);
          }}
          style={selectStyle}
        >
          {APPLICATION_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <FieldError message={fields.applicationType} />
      </label>

      <label style={labelStyle}>
        Base API URL
        <Input
          value={values.baseApiUrl}
          onChange={(event) => {
            update("baseApiUrl", event.target.value);
          }}
          placeholder="https://erp.customer.com/api"
          required
        />
        <p style={hintStyle}>Must be https and must not point at a private or loopback address.</p>
        <FieldError message={fields.baseApiUrl} />
      </label>

      <label style={labelStyle}>
        Swagger / OpenAPI URL
        <Input
          value={values.swaggerUrl}
          onChange={(event) => {
            update("swaggerUrl", event.target.value);
          }}
          placeholder="https://erp.customer.com/swagger.json"
          required
        />
        <p style={hintStyle}>OpenAPI 3.x. Swagger 2.0 is rejected.</p>
        <FieldError message={fields.swaggerUrl} />
      </label>

      <label style={labelStyle}>
        Allowed browser origins
        <textarea
          value={values.allowedOrigins}
          onChange={(event) => {
            update("allowedOrigins", event.target.value);
          }}
          rows={3}
          placeholder={"https://shop.customer.com\nhttp://localhost:5173"}
          style={{ ...selectStyle, resize: "vertical", boxSizing: "border-box" }}
        />
        <p style={hintStyle}>
          One per line. Exact origins only — <code>scheme://host[:port]</code>, no trailing slash and no path. These are
          the sites whose embedded widget may call this application&rsquo;s chat API. Leave empty to permit none.
        </p>
        <FieldError message={fields.allowedOrigins} />
      </label>

      <label style={labelStyle}>
        Authentication type
        <select
          value={values.authenticationType}
          onChange={(event) => {
            update("authenticationType", event.target.value as AuthenticationType);
          }}
          style={selectStyle}
        >
          {AUTHENTICATION_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <p style={hintStyle}>
          How the Copilot authenticates to <em>this customer&rsquo;s</em> API. OAUTH2 can be stored but cannot be
          executed — the architecture defines no token exchange.
        </p>
        <FieldError message={fields.authenticationType} />
      </label>

      {values.authenticationType !== "NONE" ? (
        <fieldset
          style={{
            display: "grid",
            gap: tokens.space(3),
            border: `1px solid ${tokens.color.border}`,
            borderRadius: tokens.radius.md,
            padding: tokens.space(4)
          }}
        >
          <legend style={{ fontFamily: tokens.font.family, fontSize: tokens.font.size.md, padding: `0 ${tokens.space(2)}` }}>
            Credentials
          </legend>

          {mode === "edit" ? (
            <p style={hintStyle}>
              {hasCredentials
                ? "Credentials are stored encrypted and are never returned. Leave blank to keep the existing ones."
                : "No credentials are stored for this application yet."}
            </p>
          ) : null}

          {values.authenticationType === "BEARER" ? (
            <label style={labelStyle}>
              Bearer token
              <Input
                type="password"
                value={values.bearerToken}
                onChange={(event) => {
                  update("bearerToken", event.target.value);
                }}
                autoComplete="off"
              />
            </label>
          ) : null}

          {values.authenticationType === "API_KEY" ? (
            <>
              <label style={labelStyle}>
                API key
                <Input
                  type="password"
                  value={values.apiKey}
                  onChange={(event) => {
                    update("apiKey", event.target.value);
                  }}
                  autoComplete="off"
                />
              </label>
              <label style={labelStyle}>
                Header name
                <Input
                  value={values.headerName}
                  onChange={(event) => {
                    update("headerName", event.target.value);
                  }}
                  placeholder="X-API-Key"
                />
              </label>
            </>
          ) : null}

          {values.authenticationType === "OAUTH2" ? (
            <>
              <label style={labelStyle}>
                Client ID
                <Input
                  value={values.clientId}
                  onChange={(event) => {
                    update("clientId", event.target.value);
                  }}
                  autoComplete="off"
                />
              </label>
              <label style={labelStyle}>
                Client secret
                <Input
                  type="password"
                  value={values.clientSecret}
                  onChange={(event) => {
                    update("clientSecret", event.target.value);
                  }}
                  autoComplete="off"
                />
              </label>
              <label style={labelStyle}>
                Token URL
                <Input
                  value={values.tokenUrl}
                  onChange={(event) => {
                    update("tokenUrl", event.target.value);
                  }}
                />
              </label>
            </>
          ) : null}

          <FieldError message={fields.credentials} />
        </fieldset>
      ) : null}

      <label style={{ ...labelStyle, gridTemplateColumns: "auto 1fr", alignItems: "center", gap: tokens.space(2) }}>
        <input
          type="checkbox"
          checked={values.injectSettings}
          onChange={(event) => {
            update("injectSettings", event.target.checked);
          }}
        />
        Inject settings into outbound requests
      </label>

      {values.injectSettings ? (
        <label style={labelStyle}>
          Settings path
          <Input
            value={values.settingsPath}
            onChange={(event) => {
              update("settingsPath", event.target.value);
            }}
            required
          />
          <FieldError message={fields.settingsPath} />
        </label>
      ) : null}

      <div style={{ display: "flex", gap: tokens.space(2) }}>
        <Button type="submit" disabled={submitting}>
          {submitting ? "Saving…" : mode === "create" ? "Create application" : "Save changes"}
        </Button>
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
};
