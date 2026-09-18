import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { createApiStub, fails, ok } from "../../test/api-stub";
import { anApplication } from "../../test/fixtures";
import { renderWithProviders } from "../../test/harness";
import { ApplicationDetail } from "./application-detail";

/**
 * One application: what the detail shows, what an edit actually sends, and the
 * four action routes.
 *
 * The edit is a PATCH of **only what changed** - the backend requires at least
 * one field, replaces `allowedOrigins` rather than merging, and refuses
 * credentials that arrive without an `authenticationType`. Those three rules are
 * why the form cannot simply post its own state back, and they are what most of
 * the assertions below are about.
 */

const ID = "app_1";
const DETAIL = `/api/integrations/${ID}`;

const stored = anApplication({
  integrationId: ID,
  applicationName: "Shop",
  baseApiUrl: "https://api.example",
  allowedOrigins: ["https://shop.example"],
  authenticationType: "BEARER",
  hasCredentials: true,
  status: "ACTIVE"
});

const detailStub = (application = stored) => createApiStub().get(DETAIL, () => ok(application));

const startEditing = async (): Promise<void> => {
  await screen.findByRole("heading", { name: "Shop" });
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  await screen.findByRole("button", { name: "Save changes" });
};

const save = async (): Promise<void> => {
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
};

describe("reading one application", () => {
  it("shows the stored configuration, including every allowed origin", async () => {
    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub: detailStub() });

    expect(await screen.findByRole("heading", { name: "Shop" })).toBeInTheDocument();
    expect(screen.getByText("https://api.example")).toBeInTheDocument();
    expect(screen.getByText("https://shop.example")).toBeInTheDocument();
    expect(screen.getByText(/credentials stored/)).toBeInTheDocument();
  });

  it("says plainly when no origin is allowed, rather than showing an empty list", async () => {
    const stub = detailStub(anApplication({ integrationId: ID, applicationName: "Shop", allowedOrigins: [] }));

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await screen.findByRole("heading", { name: "Shop" });

    expect(
      screen.getByText(/No website’s embedded widget may call this application’s chat API/)
    ).toBeInTheDocument();
  });

  it("reports a 404 as a load failure — another company's application looks identical by design", async () => {
    const stub = createApiStub().get(DETAIL, () => fails(404, "NOT_FOUND", "Integration not found"));

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });

    expect(await screen.findByText("Could not load application")).toBeInTheDocument();
    expect(screen.getByText("Integration not found")).toBeInTheDocument();
  });
});

describe("editing", () => {
  it("never populates the credential fields, because the API does not return them", async () => {
    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub: detailStub() });
    await startEditing();

    expect(screen.getByLabelText(/Bearer token/)).toHaveValue("");
    expect(screen.getByText(/Leave blank to keep the existing ones/)).toBeInTheDocument();
  });

  it("sends only the field that changed", async () => {
    const stub = detailStub().patch(DETAIL, () => ok(anApplication({ integrationId: ID, applicationName: "Storefront" })));

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await startEditing();

    await userEvent.clear(screen.getByLabelText(/Application name/));
    await userEvent.type(screen.getByLabelText(/Application name/), "Storefront");
    await save();

    await waitFor(() => {
      expect(stub.callsTo("PATCH", DETAIL)).toHaveLength(1);
    });
    expect(stub.callsTo("PATCH", DETAIL)[0]?.body).toEqual({ applicationName: "Storefront" });
  });

  it("sends nothing at all when nothing changed, rather than a body the backend would reject", async () => {
    const stub = detailStub().patch(DETAIL, () => ok(stored));

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await startEditing();
    await save();

    // "At least one field must be provided" is a confusing thing to show
    // someone who simply changed nothing, so the form closes instead.
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    });
    expect(stub.callsTo("PATCH", DETAIL)).toHaveLength(0);
  });

  it("resends the whole origin list when one changes, because the backend replaces rather than merges", async () => {
    const stub = detailStub().patch(DETAIL, () => ok(stored));

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await startEditing();

    const origins = screen.getByLabelText(/Allowed browser origins/);

    await userEvent.clear(origins);
    await userEvent.type(origins, "https://shop.example\nhttps://admin.example");
    await save();

    await waitFor(() => {
      expect(stub.callsTo("PATCH", DETAIL)[0]?.body).toEqual({
        allowedOrigins: ["https://shop.example", "https://admin.example"]
      });
    });
  });

  it("sends the authentication type alongside any credential, which the backend requires", async () => {
    const stub = detailStub().patch(DETAIL, () => ok(stored));

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await startEditing();

    // The type itself is unchanged — it travels only because a credential does.
    await userEvent.type(screen.getByLabelText(/Bearer token/), "rotated-token");
    await save();

    await waitFor(() => {
      expect(stub.callsTo("PATCH", DETAIL)[0]?.body).toEqual({
        authenticationType: "BEARER",
        credentials: { bearerToken: "rotated-token" }
      });
    });
  });

  it("renders a validation failure against its own field and leaves the form open", async () => {
    const stub = detailStub().patch(DETAIL, () =>
      fails(400, "VALIDATION_ERROR", "Validation failed", { "body.baseApiUrl": "Must not be a private address." })
    );

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await startEditing();

    await userEvent.clear(screen.getByLabelText(/Base API URL/));
    await userEvent.type(screen.getByLabelText(/Base API URL/), "https://10.0.0.1/api");
    await save();

    expect(await screen.findByText("Must not be a private address.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("closes and refetches on success", async () => {
    const stub = detailStub().patch(DETAIL, () => ok(anApplication({ integrationId: ID, applicationName: "Storefront" })));

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await startEditing();

    await userEvent.clear(screen.getByLabelText(/Application name/));
    await userEvent.type(screen.getByLabelText(/Application name/), "Storefront");

    const before = stub.callsTo("GET", DETAIL).length;

    await save();

    await waitFor(() => {
      expect(stub.callsTo("GET", DETAIL).length).toBeGreaterThan(before);
    });
    expect(await screen.findByRole("button", { name: "Edit" })).toBeInTheDocument();
  });
});

describe("the action routes", () => {
  it("reports a refused connection in place, because a 200 can still carry success: false", async () => {
    const stub = detailStub().post(`${DETAIL}/test-connection`, () =>
      // The request reached us; the customer's API refused it. That is the
      // answer the user asked for, not an error to toast.
      ok({ success: false, statusCode: 401, message: "Unauthorized" })
    );

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await screen.findByRole("heading", { name: "Shop" });

    await userEvent.click(screen.getByRole("button", { name: "Test connection" }));

    expect(await screen.findByText(/Connection failed \(HTTP 401\) — Unauthorized/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("reports a successful connection in the same place", async () => {
    const stub = detailStub().post(`${DETAIL}/test-connection`, () => ok({ success: true, message: "Reachable" }));

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await screen.findByRole("heading", { name: "Shop" });

    await userEvent.click(screen.getByRole("button", { name: "Test connection" }));

    expect(await screen.findByText(/Connection succeeded — Reachable/)).toBeInTheDocument();
  });

  it("keeps the generated tool count on screen beside the application it describes", async () => {
    const stub = detailStub().post(`${DETAIL}/generate-tools`, () =>
      ok({ integration: anApplication({ integrationId: ID, status: "ACTIVE" }), toolsGenerated: 7, tools: [] })
    );

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await screen.findByRole("heading", { name: "Shop" });

    await userEvent.click(screen.getByRole("button", { name: "Generate tools" }));

    expect(await screen.findByText(/7 tools generated from the Swagger document/)).toBeInTheDocument();
    // And the count is also reported as a toast, with the resulting status.
    expect(await screen.findByRole("status")).toHaveTextContent("7 tools generated. Status is now ACTIVE.");
  });

  it("offers Deactivate for an active application and Activate for an inactive one", async () => {
    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub: detailStub() });
    await screen.findByRole("heading", { name: "Shop" });

    expect(screen.getByRole("button", { name: "Deactivate" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Activate" })).not.toBeInTheDocument();
  });

  it("activates through the dedicated route and refetches the application", async () => {
    const inactive = anApplication({ integrationId: ID, applicationName: "Shop", status: "INACTIVE" });
    const stub = detailStub(inactive).patch(`${DETAIL}/activate`, () =>
      ok(anApplication({ integrationId: ID, applicationName: "Shop", status: "ACTIVE" }))
    );

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await screen.findByRole("heading", { name: "Shop" });

    const before = stub.callsTo("GET", DETAIL).length;

    await userEvent.click(screen.getByRole("button", { name: "Activate" }));

    await waitFor(() => {
      expect(stub.callsTo("PATCH", `${DETAIL}/activate`)).toHaveLength(1);
    });
    await waitFor(() => {
      expect(stub.callsTo("GET", DETAIL).length).toBeGreaterThan(before);
    });
    expect(await screen.findByRole("status")).toHaveTextContent('"Shop" is now active.');
  });

  it("toasts an action failure with the backend's message and its request id", async () => {
    const stub = detailStub().post(`${DETAIL}/generate-tools`, () =>
      fails(422, "UNPROCESSABLE_ENTITY", "The Swagger document is OpenAPI 2.0, which is not supported.")
    );

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await screen.findByRole("heading", { name: "Shop" });

    await userEvent.click(screen.getByRole("button", { name: "Generate tools" }));

    const toast = await screen.findByRole("alert");

    expect(toast).toHaveTextContent("The Swagger document is OpenAPI 2.0, which is not supported.");
    expect(toast).toHaveTextContent(/Request id:/);
  });

  it("disables every action while one is running, so two cannot overlap", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    const stub = detailStub().post(`${DETAIL}/test-connection`, async () => {
      await held;

      return ok({ success: true, message: "Reachable" });
    });

    renderWithProviders(<ApplicationDetail integrationId={ID} />, { stub });
    await screen.findByRole("heading", { name: "Shop" });

    await userEvent.click(screen.getByRole("button", { name: "Test connection" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Testing…" })).toBeDisabled();
    });
    expect(screen.getByRole("button", { name: "Generate tools" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Deactivate" })).toBeDisabled();

    release();
    expect(await screen.findByText(/Connection succeeded/)).toBeInTheDocument();
  });
});
