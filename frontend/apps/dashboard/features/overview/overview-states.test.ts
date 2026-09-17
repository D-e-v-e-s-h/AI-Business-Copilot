import { describe, expect, it } from "vitest";
import { ApiError } from "@copilot/api-client";

import { isForbidden, resolveTileState, type TileQuery } from "./overview-states";

/**
 * Milestone 51 exported `resolveTileState` pure and left it untested. It is the
 * rule the whole overview rests on: six tiles, five permissions, and no default
 * role that holds all of them, so a refused request must replace exactly one
 * tile and nothing else.
 *
 * The asymmetry between the two failure kinds is the part worth pinning. A 403
 * on any query of a tile replaces the tile, because a tile's queries share one
 * permission — if one was refused, none of the others carries a figure the
 * reader could read as complete. Any other failure replaces the tile only when
 * every query failed; while one answer survives, the tile stays and the missing
 * figures render as a dash.
 */

const pending: TileQuery = { isPending: true, error: null };
const ready: TileQuery = { isPending: false, error: null };
const broken: TileQuery = { isPending: false, error: new Error("Network down") };
const refused: TileQuery = {
  isPending: false,
  error: new ApiError({ message: "Forbidden", code: "FORBIDDEN", status: 403, requestId: "req_1" })
};

describe("isForbidden", () => {
  it("is true only for an ApiError carrying 403", () => {
    expect(isForbidden(refused.error)).toBe(true);
    expect(isForbidden(new ApiError({ message: "Nope", code: "NOT_FOUND", status: 404 }))).toBe(false);
    expect(isForbidden(new Error("Forbidden"))).toBe(false);
    expect(isForbidden(null)).toBe(false);
    expect(isForbidden(undefined)).toBe(false);
  });
});

describe("resolveTileState", () => {
  it("is loading while every query is in flight", () => {
    expect(resolveTileState([pending, pending])).toEqual({ kind: "loading" });
  });

  it("is ready once any query has answered", () => {
    expect(resolveTileState([ready, pending])).toEqual({ kind: "ready" });
  });

  it("is ready for a single answered query", () => {
    expect(resolveTileState([ready])).toEqual({ kind: "ready" });
  });

  it("reports a 403 even when every other query succeeded — the tile shares one permission", () => {
    const state = resolveTileState([ready, ready, refused, ready]);

    expect(state.kind).toBe("error");
    expect(isForbidden(state.kind === "error" ? state.error : null)).toBe(true);
  });

  it("reports a 403 that arrives while other queries are still in flight", () => {
    expect(resolveTileState([pending, refused]).kind).toBe("error");
  });

  it("prefers the 403 over an unrelated failure, so the tile names the permission", () => {
    const state = resolveTileState([broken, refused]);

    expect(state.kind).toBe("error");
    expect(isForbidden(state.kind === "error" ? state.error : null)).toBe(true);
  });

  it("stays ready when one query failed for a non-403 reason and another answered", () => {
    // This is the partial state the page exists for: the surviving figures
    // render beside a dash rather than the whole tile disappearing.
    expect(resolveTileState([ready, broken])).toEqual({ kind: "ready" });
  });

  it("reports an error only when every query failed", () => {
    const state = resolveTileState([broken, broken]);

    expect(state.kind).toBe("error");
    expect(state.kind === "error" ? state.error : null).toBe(broken.error);
  });

  it("stays ready when a failed query sits beside one still loading", () => {
    // Not every query failed, so there is still an answer on its way.
    expect(resolveTileState([pending, broken])).toEqual({ kind: "ready" });
  });

  it("resolves an empty query list as loading, never as an error", () => {
    // Unreachable from the page - every tile passes at least one query - and
    // recorded rather than corrected. `[].every(...)` is vacuously true, so the
    // loading branch wins. What matters is that a tile with nothing behind it
    // cannot report a failure it never had.
    expect(resolveTileState([])).toEqual({ kind: "loading" });
  });
});
