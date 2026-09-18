import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { createApiStub, fails, paged } from "../../test/api-stub";
import { aMessage } from "../../test/fixtures";
import { renderWithProviders } from "../../test/harness";
import { Transcript } from "./transcript";

/**
 * The transcript's page resolution, which is the most intricate untested logic
 * in this app and the part with no server-side counterpart to fall back on.
 *
 * `GET /conversations/:id/messages` orders **oldest first** and takes no
 * ordering parameter, so page 1 is the beginning of the conversation and the
 * newest turn is on the last page. `useTranscript` therefore fetches page 1
 * only to learn `totalPages`, then fetches that page, and keeps the reader
 * pinned there until they navigate away themselves. Every rule below is
 * invisible in a single settled render and only shows up across a sequence.
 */

const pathFor = (conversationId: string): string => `/api/chat/conversations/${conversationId}/messages`;

const PATH = pathFor("conv_1");

/** Twenty per page, so page N holds messages numbered from (N-1)*20 + 1. */
const pageOf = (page: number, totalPages: number) =>
  paged(
    Array.from({ length: 20 }, (_unused, index) => {
      const ordinal = (page - 1) * 20 + index + 1;

      return aMessage({ messageId: `m${ordinal}`, content: `Message ${ordinal}` });
    }),
    { page, limit: 20, total: totalPages * 20 }
  );

describe("landing on the newest page", () => {
  it("opens on the last page rather than on the beginning of the conversation", async () => {
    const stub = createApiStub().get(PATH, (call) => pageOf(Number(call.query.page ?? "1"), 3));

    renderWithProviders(<Transcript conversationId="conv_1" />, { stub });

    expect(await screen.findByText("Message 41")).toBeInTheDocument();
    expect(screen.getByText(/Page 3 of 3/)).toBeInTheDocument();
    // Message 1 is on page 1, which the reader is deliberately not shown first.
    expect(screen.queryByText("Message 1")).not.toBeInTheDocument();
  });

  it("costs exactly one extra round trip: page 1 to learn the count, then the last page", async () => {
    const stub = createApiStub().get(PATH, (call) => pageOf(Number(call.query.page ?? "1"), 3));

    renderWithProviders(<Transcript conversationId="conv_1" />, { stub });
    await screen.findByText("Message 41");

    expect(stub.callsTo("GET", PATH).map((call) => call.query.page)).toEqual(["1", "3"]);
  });

  it("does not make that second request for a conversation that fits on one page", async () => {
    const stub = createApiStub().get(PATH, () => pageOf(1, 1));

    renderWithProviders(<Transcript conversationId="conv_1" />, { stub });
    await screen.findByText("Message 1");

    expect(stub.callsTo("GET", PATH)).toHaveLength(1);
    // One page is no pager at all.
    expect(screen.queryByText(/Page 1 of 1/)).not.toBeInTheDocument();
  });
});

describe("the pin", () => {
  it("follows a conversation that grew, which is how a new turn appears", async () => {
    // The turn lands between renders: sending invalidates the transcript,
    // `totalPages` comes back larger, and the pin has to follow it. Nothing
    // pokes the hook - this is the whole update mechanism for a new answer.
    let totalPages = 3;
    const stub = createApiStub().get(PATH, (call) => pageOf(Number(call.query.page ?? "1"), totalPages));

    const { queryClient } = renderWithProviders(<Transcript conversationId="conv_1" />, { stub });
    await screen.findByText("Message 41");

    totalPages = 4;
    await queryClient.invalidateQueries();

    expect(await screen.findByText("Message 61")).toBeInTheDocument();
    expect(screen.getByText(/Page 4 of 4/)).toBeInTheDocument();
  });

  it("is released once the reader pages back, so an arriving answer does not yank them forward", async () => {
    let totalPages = 3;
    const stub = createApiStub().get(PATH, (call) => pageOf(Number(call.query.page ?? "1"), totalPages));

    const { queryClient } = renderWithProviders(<Transcript conversationId="conv_1" />, { stub });
    await screen.findByText("Message 41");

    await userEvent.click(screen.getByRole("button", { name: "Earlier" }));
    expect(await screen.findByText("Message 21")).toBeInTheDocument();

    // A new turn arrives while they are reading history.
    totalPages = 4;
    await queryClient.invalidateQueries();

    await waitFor(() => {
      expect(screen.getByText(/Page 2 of 4/)).toBeInTheDocument();
    });
    // Still on page 2 mid-sentence, not dragged to the new newest page.
    expect(screen.getByText("Message 21")).toBeInTheDocument();
    expect(screen.queryByText("Message 61")).not.toBeInTheDocument();
  });

  it("is re-taken by 'Jump to latest'", async () => {
    const stub = createApiStub().get(PATH, (call) => pageOf(Number(call.query.page ?? "1"), 3));

    renderWithProviders(<Transcript conversationId="conv_1" />, { stub });
    await screen.findByText("Message 41");

    await userEvent.click(screen.getByRole("button", { name: "Earlier" }));
    await screen.findByText("Message 21");

    await userEvent.click(screen.getByRole("button", { name: "Jump to latest" }));

    expect(await screen.findByText("Message 41")).toBeInTheDocument();
    expect(screen.getByText(/Page 3 of 3/)).toBeInTheDocument();
  });

  it("offers 'Jump to latest' only when the reader is actually behind", async () => {
    const stub = createApiStub().get(PATH, (call) => pageOf(Number(call.query.page ?? "1"), 3));

    renderWithProviders(<Transcript conversationId="conv_1" />, { stub });
    await screen.findByText("Message 41");

    expect(screen.queryByRole("button", { name: "Jump to latest" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Earlier" }));
    await screen.findByText("Message 21");

    expect(screen.getByRole("button", { name: "Jump to latest" })).toBeInTheDocument();
  });
});

describe("switching conversations", () => {
  it("asks only for page 1 of the new conversation, never for the page the reader left", async () => {
    // conv_1 has three pages and the reader is on page 3. conv_2 has one, so a
    // page number carried across addresses a page conv_2 does not have.
    //
    // The reset used to be a `useEffect`, which runs *after* the render that
    // changed the conversation - long enough to fire a request for page 3 of
    // conv_2 and only then correct itself, giving the sequence ["3", "1"].
    const stub = createApiStub()
      .get(pathFor("conv_1"), (call) => pageOf(Number(call.query.page ?? "1"), 3))
      .get(pathFor("conv_2"), () => paged([aMessage({ messageId: "other", content: "Only message" })], { total: 1 }));

    const { rerender } = renderWithProviders(<Transcript conversationId="conv_1" />, { stub });
    await screen.findByText("Message 41");

    rerender(<Transcript conversationId="conv_2" />);

    expect(await screen.findByText("Only message")).toBeInTheDocument();
    expect(stub.callsTo("GET", pathFor("conv_2")).map((call) => call.query.page)).toEqual(["1"]);
    // One page, so no pager — the reader is not left stranded on a page 3 that
    // this conversation never had.
    expect(screen.queryByText(/Page \d+ of \d+/)).not.toBeInTheDocument();
  });

  it("does not carry a page the reader chose by hand into the next conversation either", async () => {
    // The reader pages back to 2 in conv_1 - an explicit choice rather than a
    // resolved newest page - and then switches. conv_2 has one page.
    const stub = createApiStub()
      .get(pathFor("conv_1"), (call) => pageOf(Number(call.query.page ?? "1"), 3))
      .get(pathFor("conv_2"), () => paged([aMessage({ messageId: "other", content: "Only message" })], { total: 1 }));

    const { rerender } = renderWithProviders(<Transcript conversationId="conv_1" />, { stub });
    await screen.findByText("Message 41");

    await userEvent.click(screen.getByRole("button", { name: "Earlier" }));
    await screen.findByText("Message 21");

    rerender(<Transcript conversationId="conv_2" />);

    expect(await screen.findByText("Only message")).toBeInTheDocument();
    expect(stub.callsTo("GET", pathFor("conv_2")).map((call) => call.query.page)).toEqual(["1"]);
  });

  it("resolves the newest page again when the reader comes back", async () => {
    // Returning to conv_1 must re-resolve rather than reuse conv_2's position.
    const stub = createApiStub()
      .get(pathFor("conv_1"), (call) => pageOf(Number(call.query.page ?? "1"), 3))
      .get(pathFor("conv_2"), () => paged([aMessage({ messageId: "other", content: "Only message" })], { total: 1 }));

    const { rerender } = renderWithProviders(<Transcript conversationId="conv_1" />, { stub });
    await screen.findByText("Message 41");

    rerender(<Transcript conversationId="conv_2" />);
    await screen.findByText("Only message");

    rerender(<Transcript conversationId="conv_1" />);

    expect(await screen.findByText("Message 41")).toBeInTheDocument();
    expect(screen.getByText(/Page 3 of 3/)).toBeInTheDocument();
  });

  it("never shows one conversation's messages under another's header — there is no placeholderData here", async () => {
    let releaseSecond: () => void = () => undefined;
    const second = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });

    const stub = createApiStub()
      .get(pathFor("conv_1"), () => paged([aMessage({ messageId: "first", content: "First conversation" })], { total: 1 }))
      .get(pathFor("conv_2"), async () => {
        await second;

        return paged([aMessage({ messageId: "second", content: "Second conversation" })], { total: 1 });
      });

    const { rerender } = renderWithProviders(<Transcript conversationId="conv_1" />, { stub });
    await screen.findByText("First conversation");

    rerender(<Transcript conversationId="conv_2" />);

    // The frame that matters: conv_2 is still in flight. Keeping the previous
    // query's data would put conv_1's transcript under conv_2's header.
    await waitFor(() => {
      expect(screen.getByText("Loading messages…")).toBeInTheDocument();
    });
    expect(screen.queryByText("First conversation")).not.toBeInTheDocument();

    releaseSecond();
    expect(await screen.findByText("Second conversation")).toBeInTheDocument();
  });
});

describe("failures", () => {
  it("renders a transcript failure in place, in the section's own vocabulary", async () => {
    const stub = createApiStub().get(PATH, () => fails(403, "FORBIDDEN", "Forbidden"));

    renderWithProviders(<Transcript conversationId="conv_1" />, { stub });

    expect(await screen.findByText("Your role does not permit sending messages in this application.")).toBeInTheDocument();
  });

  it("says a conversation with no messages is empty rather than still loading", async () => {
    const stub = createApiStub().get(PATH, () => paged([], { total: 0 }));

    renderWithProviders(<Transcript conversationId="conv_1" />, { stub });

    expect(await screen.findByText("No messages yet.")).toBeInTheDocument();
  });
});
