import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { binary, createApiStub, fails, paged, type StubResponse } from "../../test/api-stub";
import { aReport, anApplication } from "../../test/fixtures";
import { renderWithProviders } from "../../test/harness";
import { objectUrls } from "../../test/setup";
import { ReportsList } from "./reports-list";

/**
 * The generated-report listing, and the download that is the only reason the
 * section has a mutation at all.
 *
 * Downloading cannot be a plain `<a href>`: the endpoint is authenticated by a
 * Bearer header, which an anchor does not send, so the bytes are fetched through
 * the API client and handed to the browser through an object URL and a synthetic
 * anchor click. Everything below is about that sequence being right - the right
 * bytes, the right filename, and the URL released afterwards rather than leaked.
 */

const REPORTS = "/api/reports";
const APPLICATIONS = "/api/integrations";
const PDF_BYTES = "%PDF-1.7 pretend report";

const applications = () =>
  paged([anApplication({ integrationId: "app_1", applicationName: "Shop" })], { total: 1 });

const listStub = (reports = [aReport()]) =>
  createApiStub()
    .get(APPLICATIONS, applications)
    .get(REPORTS, () => paged(reports, { total: reports.length }));

/**
 * The anchor the download builds is appended, clicked and removed inside one
 * mutation, so it is gone before any assertion could find it. Spying on the
 * prototype's `click` catches it mid-flight, which is the only moment its
 * `download` and `href` exist.
 */
const captureAnchorClick = (): { clicked: Array<{ download: string; href: string }> } => {
  const clicked: Array<{ download: string; href: string }> = [];

  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ download: this.download, href: this.href });
  });

  return { clicked };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the listing", () => {
  it("omits every empty filter, because the list DTO is strict", async () => {
    const stub = listStub();

    renderWithProviders(<ReportsList />, { stub });
    await screen.findByText("shop-2026-02-01.pdf");

    expect(stub.callsTo("GET", REPORTS)[0]?.query).toEqual({ page: "1", limit: "20" });
  });

  it("sends the application filter and re-pages from the start", async () => {
    const stub = listStub();

    renderWithProviders(<ReportsList />, { stub });
    await screen.findByText("shop-2026-02-01.pdf");

    await userEvent.selectOptions(screen.getByLabelText("Application"), "app_1");

    await waitFor(() => {
      expect(stub.callsTo("GET", REPORTS).at(-1)?.query).toMatchObject({ applicationId: "app_1", page: "1" });
    });
  });

  it("resolves the application id to its name, reusing the listing the picker already loaded", async () => {
    const stub = listStub();

    renderWithProviders(<ReportsList />, { stub });
    await screen.findByText("shop-2026-02-01.pdf");

    // A report row carries only the id; the name comes from the shared
    // applications query rather than from a second lookup per row.
    expect(screen.getByRole("cell", { name: "Shop" })).toBeInTheDocument();
    expect(stub.callsTo("GET", APPLICATIONS)).toHaveLength(1);
  });

  it("falls back to the raw id when the application is not in the listing", async () => {
    const stub = createApiStub()
      .get(APPLICATIONS, () => paged([], { total: 0 }))
      .get(REPORTS, () => paged([aReport({ applicationId: "app_gone" })], { total: 1 }));

    renderWithProviders(<ReportsList />, { stub });
    await screen.findByText("shop-2026-02-01.pdf");

    expect(screen.getByRole("cell", { name: "app_gone" })).toBeInTheDocument();
  });

  it("blames the filters for an empty filtered page, and the schedule for an unfiltered one", async () => {
    const stub = createApiStub()
      .get(APPLICATIONS, applications)
      .get(REPORTS, () => paged([], { total: 0 }));

    renderWithProviders(<ReportsList />, { stub });

    expect(
      await screen.findByText(/No reports have been generated yet\. Reports are produced on the schedule/)
    ).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Application"), "app_1");

    expect(await screen.findByText("No reports match these filters.")).toBeInTheDocument();
  });

  it("shows the page the reader asked for while that page is still loading", async () => {
    // As in Applications: the pager used to render `pagination.page`, which
    // during this fetch is still the response for the page just left.
    let releasePageTwo: (response: StubResponse) => void = () => undefined;
    const pageTwo = new Promise<StubResponse>((resolve) => {
      releasePageTwo = resolve;
    });

    const many = Array.from({ length: 20 }, (_unused, index) =>
      aReport({ reportId: `rep_${index + 1}`, fileName: `report-${index + 1}.pdf` })
    );

    const stub = createApiStub()
      .get(APPLICATIONS, applications)
      .get(REPORTS, (call) => (call.query.page === "2" ? pageTwo : paged(many, { total: 60, limit: 20 })));

    renderWithProviders(<ReportsList />, { stub });
    await screen.findByText("report-1.pdf");
    expect(screen.getByText(/Page 1 of 3/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByText(/Page 2 of 3/)).toBeInTheDocument();
    expect(screen.getByText("report-1.pdf")).toBeInTheDocument();

    releasePageTwo(paged(many, { page: 2, total: 60, limit: 20 }));

    await waitFor(() => {
      expect(screen.getByText(/Page 2 of 3/)).toBeInTheDocument();
    });
  });

  it("clears every filter at once and re-pages", async () => {
    const stub = listStub();

    renderWithProviders(<ReportsList />, { stub });
    await screen.findByText("shop-2026-02-01.pdf");

    await userEvent.selectOptions(screen.getByLabelText("Application"), "app_1");
    await screen.findByRole("button", { name: "Clear filters" });

    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));

    await waitFor(() => {
      expect(stub.callsTo("GET", REPORTS).at(-1)?.query).toEqual({ page: "1", limit: "20" });
    });
  });
});

describe("downloading", () => {
  it("fetches the bytes through the API client and hands exactly those bytes to the browser", async () => {
    const { clicked } = captureAnchorClick();
    const stub = listStub().get(`${REPORTS}/rep_1`, () => binary(PDF_BYTES));

    renderWithProviders(<ReportsList />, { stub });
    await screen.findByText("shop-2026-02-01.pdf");

    await userEvent.click(screen.getByRole("button", { name: "Download PDF" }));

    await waitFor(() => {
      expect(objectUrls).toHaveLength(1);
    });

    const [entry] = objectUrls;

    // A plain `<a href>` would send no Authorization header and be answered 401,
    // which is why the bytes come back through the client instead.
    expect(stub.callsTo("GET", `${REPORTS}/rep_1`)).toHaveLength(1);
    expect(entry?.blob.type).toBe("application/pdf");
    expect(await entry?.blob.text()).toBe(PDF_BYTES);
    expect(clicked).toHaveLength(1);
    expect(clicked[0]?.href).toBe(entry?.url);
  });

  it("names the file from the report record, not from a header it cannot read", async () => {
    const { clicked } = captureAnchorClick();
    const stub = listStub([aReport({ fileName: "february-summary.pdf" })]).get(`${REPORTS}/rep_1`, () =>
      binary(PDF_BYTES)
    );

    renderWithProviders(<ReportsList />, { stub });
    await screen.findByText("february-summary.pdf");

    await userEvent.click(screen.getByRole("button", { name: "Download PDF" }));

    // `Content-Disposition` is not in the backend's exposed CORS headers, so a
    // cross-origin dashboard could not read it even if it were sent.
    await waitFor(() => {
      expect(clicked[0]?.download).toBe("february-summary.pdf");
    });
  });

  it("releases the object URL afterwards rather than leaking it", async () => {
    captureAnchorClick();
    const stub = listStub().get(`${REPORTS}/rep_1`, () => binary(PDF_BYTES));

    renderWithProviders(<ReportsList />, { stub });
    await screen.findByText("shop-2026-02-01.pdf");

    await userEvent.click(screen.getByRole("button", { name: "Download PDF" }));

    // Revoked on the next frame, not immediately: revoking before the browser
    // has started the download cancels it in some engines.
    await waitFor(() => {
      expect(objectUrls[0]?.revoked).toBe(true);
    });
  });

  it("disables only the row being fetched, since one mutation serves the whole table", async () => {
    captureAnchorClick();

    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    const stub = listStub([
      aReport({ reportId: "rep_1", fileName: "first.pdf" }),
      aReport({ reportId: "rep_2", fileName: "second.pdf" })
    ]).get(`${REPORTS}/rep_1`, async () => {
      await held;

      return binary(PDF_BYTES);
    });

    renderWithProviders(<ReportsList />, { stub });
    await screen.findByText("first.pdf");

    const firstRow = screen.getByRole("cell", { name: "first.pdf" }).closest("tr");
    const secondRow = screen.getByRole("cell", { name: "second.pdf" }).closest("tr");

    await userEvent.click(within(firstRow as HTMLElement).getByRole("button", { name: "Download PDF" }));

    await waitFor(() => {
      expect(within(firstRow as HTMLElement).getByRole("button", { name: "Downloading…" })).toBeDisabled();
    });
    expect(within(secondRow as HTMLElement).getByRole("button", { name: "Download PDF" })).not.toBeDisabled();

    release();
  });

  it("toasts a failed download and creates no object URL", async () => {
    captureAnchorClick();
    const stub = listStub().get(`${REPORTS}/rep_1`, () => fails(404, "NOT_FOUND", "The report has expired."));

    renderWithProviders(<ReportsList />, { stub });
    await screen.findByText("shop-2026-02-01.pdf");

    await userEvent.click(screen.getByRole("button", { name: "Download PDF" }));

    const toast = await screen.findByRole("alert");

    // Errors are ordinary envelopes even on the one binary route.
    expect(toast).toHaveTextContent("The report has expired.");
    expect(toast).toHaveTextContent(/Request id:/);
    expect(objectUrls).toHaveLength(0);
  });
});
