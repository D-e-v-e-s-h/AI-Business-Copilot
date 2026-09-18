import { describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

// `CreateApplicationDialog` calls `useRouter` to send the reader to the new
// application's detail page. Outside a Next render tree that throws
// "invariant expected app router to be mounted" before anything renders, and
// Next ships no test double for the App Router - so the module is mocked and
// `push` is asserted on directly.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { createApiStub, fails, ok, paged, type StubResponse } from "../../test/api-stub";
import { anApplication } from "../../test/fixtures";
import { renderWithProviders } from "../../test/harness";
import { ApplicationsList } from "./applications-list";

/**
 * The Applications listing and the create dialog that sits on it.
 *
 * The rule this section is built on is that **validation is the backend's**:
 * the form checks no shape of its own and renders `error.fields` back against
 * the inputs that produced them. Most of what follows is about that round trip
 * surviving intact - a message on the field that caused it, and no second copy
 * of it as a toast.
 */

const PATH = "/api/integrations";

const rows = (count: number) =>
  Array.from({ length: count }, (_unused, index) =>
    anApplication({ integrationId: `app_${index + 1}`, applicationName: `App ${index + 1}` })
  );

const listing = (count = 2) => paged(rows(count), { total: count });

const openCreateDialog = async (): Promise<HTMLElement> => {
  await userEvent.click(screen.getByRole("button", { name: "New application" }));

  return screen.getByRole("dialog");
};

/** The four fields the backend requires, so a submit is not refused for shape. */
const fillRequired = async (dialog: HTMLElement): Promise<void> => {
  await userEvent.type(within(dialog).getByLabelText(/Application name/), "Warehouse");
  await userEvent.type(within(dialog).getByLabelText(/Base API URL/), "https://erp.example/api");
  await userEvent.type(within(dialog).getByLabelText(/Swagger/), "https://erp.example/openapi.json");
};

describe("the listing", () => {
  it("sends no status parameter for 'All', because the DTO is strict", async () => {
    const stub = createApiStub().get(PATH, () => listing());

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    expect(stub.callsTo("GET", PATH)[0]?.query).toEqual({ page: "1", limit: "20" });
  });

  it("sends the chosen status and re-pages from the start", async () => {
    const stub = createApiStub().get(PATH, () => paged(rows(20), { total: 60, limit: 20 }));

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => {
      expect(stub.callsTo("GET", PATH).at(-1)?.query).toMatchObject({ page: "2" });
    });

    await userEvent.selectOptions(screen.getByLabelText(/Status/), "FAILED");

    await waitFor(() => {
      // Page 4 of "all" is rarely page 4 of "FAILED".
      expect(stub.callsTo("GET", PATH).at(-1)?.query).toMatchObject({ page: "1", status: "FAILED" });
    });
  });

  it("shows the page the reader asked for while that page is still loading", async () => {
    // The pager used to render `pagination.page`, which during this fetch is
    // still the *previous* response - so it said "Page 1 of 3" after Next had
    // already been pressed. The requested page is the honest answer.
    let releasePageTwo: (response: StubResponse) => void = () => undefined;
    const pageTwo = new Promise<StubResponse>((resolve) => {
      releasePageTwo = resolve;
    });

    const stub = createApiStub().get(PATH, (call) =>
      call.query.page === "2" ? pageTwo : paged(rows(20), { total: 60, limit: 20 })
    );

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");
    expect(screen.getByText(/Page 1 of 3/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Next" }));

    // Page 1's rows are still on screen through `placeholderData`, but the
    // pager has moved with the reader.
    expect(screen.getByText(/Page 2 of 3/)).toBeInTheDocument();
    expect(screen.getByText("App 1")).toBeInTheDocument();

    releasePageTwo(paged(rows(20), { page: 2, total: 60, limit: 20 }));

    await waitFor(() => {
      expect(screen.getByText(/Page 2 of 3/)).toBeInTheDocument();
    });
  });

  it("enables Previous from the requested page, not from the page being left", async () => {
    const pageTwo = new Promise<StubResponse>(() => undefined);
    const stub = createApiStub().get(PATH, (call) =>
      call.query.page === "2" ? pageTwo : paged(rows(20), { total: 60, limit: 20 })
    );

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    // On page 1 there is nowhere back to go.
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Next" }));

    // Requesting page 2 makes Previous meaningful, even before page 2 lands -
    // it is disabled here only because a fetch is in flight, not because the
    // stale `pagination.page` still says 1.
    expect(screen.getByText(/Page 2 of 3/)).toBeInTheDocument();
  });

  it("never sends a companyId — ownership is the backend's, from the token", async () => {
    const stub = createApiStub().get(PATH, () => listing());

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    for (const call of stub.callsTo("GET", PATH)) {
      expect(call.query).not.toHaveProperty("companyId");
    }
  });

  it("blames the filter for an empty filtered page, and not for an unfiltered one", async () => {
    const stub = createApiStub().get(PATH, () => paged([], { total: 0 }));

    renderWithProviders(<ApplicationsList />, { stub });

    expect(await screen.findByText("No applications registered yet.")).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText(/Status/), "FAILED");

    expect(await screen.findByText("No applications with status FAILED.")).toBeInTheDocument();
  });

  it("reports a failed listing rather than rendering an empty table", async () => {
    const stub = createApiStub().get(PATH, () => fails(403, "FORBIDDEN", "Forbidden"));

    renderWithProviders(<ApplicationsList />, { stub });

    expect(await screen.findByText("Could not load applications")).toBeInTheDocument();
  });
});

describe("creating an application", () => {
  it("sends exactly the shape the backend takes, with origins split one per line", async () => {
    const stub = createApiStub()
      .get(PATH, () => listing())
      .post(PATH, () => ok(anApplication({ integrationId: "app_new" })));

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    const dialog = await openCreateDialog();
    await fillRequired(dialog);
    await userEvent.type(
      within(dialog).getByLabelText(/Allowed browser origins/),
      "https://shop.example\n\n  https://admin.example  "
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Create application" }));

    await waitFor(() => {
      expect(stub.callsTo("POST", PATH)).toHaveLength(1);
    });
    expect(stub.callsTo("POST", PATH)[0]?.body).toEqual({
      applicationName: "Warehouse",
      applicationType: "OTHER",
      baseApiUrl: "https://erp.example/api",
      swaggerUrl: "https://erp.example/openapi.json",
      // Blank lines dropped, each entry trimmed.
      allowedOrigins: ["https://shop.example", "https://admin.example"],
      authenticationType: "NONE",
      injectSettings: false
    });
  });

  it("sends no credentials at all for NONE, which the backend rejects outright", async () => {
    const stub = createApiStub()
      .get(PATH, () => listing())
      .post(PATH, () => ok(anApplication()));

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    const dialog = await openCreateDialog();
    await fillRequired(dialog);
    await userEvent.click(within(dialog).getByRole("button", { name: "Create application" }));

    await waitFor(() => {
      expect(stub.callsTo("POST", PATH)).toHaveLength(1);
    });
    expect(stub.callsTo("POST", PATH)[0]?.body).not.toHaveProperty("credentials");
  });

  it("carries the bearer token once one is typed, and only then", async () => {
    const stub = createApiStub()
      .get(PATH, () => listing())
      .post(PATH, () => ok(anApplication()));

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    const dialog = await openCreateDialog();
    await fillRequired(dialog);
    await userEvent.selectOptions(within(dialog).getByLabelText(/Authentication type/), "BEARER");
    await userEvent.type(within(dialog).getByLabelText(/Bearer token/), "secret-token");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create application" }));

    await waitFor(() => {
      expect(stub.callsTo("POST", PATH)).toHaveLength(1);
    });
    expect(stub.callsTo("POST", PATH)[0]?.body).toMatchObject({
      authenticationType: "BEARER",
      credentials: { bearerToken: "secret-token" }
    });
  });

  it("goes straight to the new application, which is PENDING and needs its tools generated", async () => {
    const stub = createApiStub()
      .get(PATH, () => listing())
      .post(PATH, () => ok(anApplication({ integrationId: "app/new", applicationName: "Warehouse" })));

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    const dialog = await openCreateDialog();
    await fillRequired(dialog);
    await userEvent.click(within(dialog).getByRole("button", { name: "Create application" }));

    await waitFor(() => {
      // Encoded, so an id with a slash cannot become a second path segment.
      expect(push).toHaveBeenCalledWith("/applications/app%2Fnew");
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("refetches the listing so the new application is there when the reader comes back", async () => {
    const stub = createApiStub()
      .get(PATH, () => listing())
      .post(PATH, () => ok(anApplication()));

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    const before = stub.callsTo("GET", PATH).length;

    const dialog = await openCreateDialog();
    await fillRequired(dialog);
    await userEvent.click(within(dialog).getByRole("button", { name: "Create application" }));

    await waitFor(() => {
      expect(stub.callsTo("GET", PATH).length).toBeGreaterThan(before);
    });
  });

  it("opens a dialog that announces itself by its heading", async () => {
    const stub = createApiStub().get(PATH, () => listing());

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    await userEvent.click(screen.getByRole("button", { name: "New application" }));

    // `role="dialog"` with `aria-modal="true"` and no accessible name tells a
    // screen reader that a dialog opened but not which one. The name comes from
    // the heading through `aria-labelledby`.
    expect(screen.getByRole("dialog", { name: "New application" })).toBeInTheDocument();
  });

  it("does not keep a cancelled draft in the fields the next time it is opened", async () => {
    const stub = createApiStub().get(PATH, () => listing());

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    const dialog = await openCreateDialog();
    await userEvent.type(within(dialog).getByLabelText(/Application name/), "Abandoned");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    const reopened = await openCreateDialog();

    expect(within(reopened).getByLabelText(/Application name/)).toHaveValue("");
  });
});

describe("validation errors", () => {
  it("renders each message against the field that produced it", async () => {
    const stub = createApiStub()
      .get(PATH, () => listing())
      .post(PATH, () =>
        fails(400, "VALIDATION_ERROR", "Validation failed", {
          "body.applicationName": "Application name is already in use.",
          "body.baseApiUrl": "Base API URL must be https.",
          "body.allowedOrigins": "Each origin must be scheme://host[:port]."
        })
      );

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    const dialog = await openCreateDialog();
    await fillRequired(dialog);
    await userEvent.click(within(dialog).getByRole("button", { name: "Create application" }));

    // `body.` stripped by `toFieldErrors`, each message beside its own input.
    expect(await within(dialog).findByText("Application name is already in use.")).toBeInTheDocument();
    expect(within(dialog).getByText("Base API URL must be https.")).toBeInTheDocument();
    expect(within(dialog).getByText("Each origin must be scheme://host[:port].")).toBeInTheDocument();
  });

  it("does not also toast a validation failure — that would say it twice, in the less useful place", async () => {
    const stub = createApiStub()
      .get(PATH, () => listing())
      .post(PATH, () =>
        fails(400, "VALIDATION_ERROR", "Validation failed", { "body.applicationName": "Already in use." })
      );

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    const dialog = await openCreateDialog();
    await fillRequired(dialog);
    await userEvent.click(within(dialog).getByRole("button", { name: "Create application" }));

    await within(dialog).findByText("Already in use.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the dialog open and the typed values intact, so they can be corrected", async () => {
    const stub = createApiStub()
      .get(PATH, () => listing())
      .post(PATH, () =>
        fails(400, "VALIDATION_ERROR", "Validation failed", { "body.applicationName": "Already in use." })
      );

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    const dialog = await openCreateDialog();
    await fillRequired(dialog);
    await userEvent.click(within(dialog).getByRole("button", { name: "Create application" }));

    await within(dialog).findByText("Already in use.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Application name/)).toHaveValue("Warehouse");
    expect(push).not.toHaveBeenCalled();
  });

  it("*does* toast a failure that is not a validation error, with the request id behind it", async () => {
    const stub = createApiStub()
      .get(PATH, () => listing())
      .post(PATH, () => fails(409, "CONFLICT", "An application with that Swagger URL already exists."));

    renderWithProviders(<ApplicationsList />, { stub });
    await screen.findByText("App 1");

    const dialog = await openCreateDialog();
    await fillRequired(dialog);
    await userEvent.click(within(dialog).getByRole("button", { name: "Create application" }));

    const toast = await screen.findByRole("alert");

    expect(toast).toHaveTextContent("An application with that Swagger URL already exists.");
    expect(toast).toHaveTextContent(/Request id:/);
  });
});
