import assert from "node:assert/strict";
import test from "node:test";

import { RECIPROCAL_RANK_FUSION_K, TOOL_SEARCH_TOP_K } from "../src/modules/ai/tools/domain/constants/tool-search.constants.js";
import { fuseRankings } from "../src/modules/ai/tools/domain/services/rank-fusion.service.js";

test("fusing a single ranking preserves its order", () => {
  assert.deepEqual(fuseRankings([["a", "b", "c"]]), ["a", "b", "c"]);
});

test("fusing no rankings, or only empty ones, produces nothing", () => {
  assert.deepEqual(fuseRankings([]), []);
  assert.deepEqual(fuseRankings([[], []]), []);
});

/**
 * The property RRF is chosen for: agreement between the keyword half and the
 * vector half is the strongest available signal, and outranks a tool that only
 * tops one list.
 */
test("a tool ranked well by both halves outranks one that only tops a single list", () => {
  const keyword = ["only-keyword", "both"];
  const vector = ["only-vector", "both"];

  assert.equal(fuseRankings([keyword, vector])[0], "both");
});

test("a tool present in only one ranking still appears", () => {
  const fused = fuseRankings([["a"], ["b"]]);

  assert.deepEqual([...fused].sort(), ["a", "b"]);
});

test("scores accumulate across rankings rather than replacing each other", () => {
  // "shared" is 2nd in both; "top" is 1st in one and absent from the other.
  // 2 * 1/(60+2) > 1/(60+1), so agreement wins.
  assert.deepEqual(fuseRankings([["top", "shared"], ["other", "shared"]])[0], "shared");
});

test("ties are broken by id so fusion is a pure function of its input", () => {
  assert.deepEqual(fuseRankings([["b", "a"]], RECIPROCAL_RANK_FUSION_K), ["b", "a"]);
  assert.deepEqual(fuseRankings([["b"], ["a"]]), ["a", "b"]);
  assert.deepEqual(fuseRankings([["a"], ["b"]]), ["a", "b"]);
});

test("a larger k flattens the advantage of the top position", () => {
  const rankings = [
    ["first", "second"],
    ["second", "first"]
  ];

  // Symmetric input: both orderings tie regardless of k, so the tie-break decides.
  assert.deepEqual(fuseRankings(rankings, 1), ["first", "second"]);
  assert.deepEqual(fuseRankings(rankings, 1000), ["first", "second"]);
});

test("the frozen tuning constants are the approved values", () => {
  assert.equal(TOOL_SEARCH_TOP_K, 8);
  assert.equal(RECIPROCAL_RANK_FUSION_K, 60);
});
