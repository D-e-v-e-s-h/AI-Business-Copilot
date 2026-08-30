import assert from "node:assert/strict";
import test from "node:test";

import { OpenAiReportNarrator } from "../src/infrastructure/llm/openai-report-narrator.js";
import type { ChatCompletionsClient } from "../src/infrastructure/llm/openai-language-model.js";
import type { ReportNarrativeInput } from "../src/modules/reports/domain/ports/report-narrator.js";

type Call = { model: string; messages: Array<{ role: string; content: string }>; response_format?: unknown };

const createClient = (respond: (call: Call) => string | null | Promise<string | null>) => {
  const calls: Call[] = [];

  const client: ChatCompletionsClient = {
    chat: {
      completions: {
        create: async (params) => {
          calls.push(params as Call);
          const content = await respond(params as Call);

          return { choices: [{ message: { content } }] };
        }
      }
    }
  };

  return { client, calls };
};

const narrativeInput: ReportNarrativeInput = {
  date: "2026-08-23",
  salesTrend: [
    { label: "January", value: 1000 },
    { label: "February", value: 1500 }
  ],
  categoryWiseSales: [{ label: "Electronics", value: 5000 }],
  topProducts: [{ name: "Widget", value: 120 }],
  lowStockProducts: [{ name: "Bolt", stock: 2 }]
};

test("generateBusinessSummary - returns the model's prose, trimmed", async () => {
  const { client } = createClient(() => "  Sales increased by 15% yesterday.  ");
  const narrator = new OpenAiReportNarrator(client, "gpt-4o-mini");

  const summary = await narrator.generateBusinessSummary(narrativeInput);

  assert.equal(summary, "Sales increased by 15% yesterday.");
});

test("generateBusinessSummary - sends only normalized report data to OpenAI", async () => {
  const { client, calls } = createClient(() => "ok");
  const narrator = new OpenAiReportNarrator(client, "gpt-4o-mini");

  await narrator.generateBusinessSummary(narrativeInput);

  const userMessage = calls[0]?.messages.find((message) => message.role === "user")?.content ?? "";

  // Milestone 33 adds one machinery field beside the rows: `dataTruncated`,
  // which tells the model whether it is looking at the whole data set. The
  // rows themselves must still arrive exactly as normalized, and the point of
  // this test — that nothing about tools, endpoints or credentials travels with
  // them — is unchanged.
  assert.deepEqual(JSON.parse(userMessage), { ...narrativeInput, dataTruncated: false });
  assert.ok(!userMessage.includes("toolId"));
  assert.ok(!userMessage.includes("endpoint"));
  assert.ok(!userMessage.includes("credentials"));
  assert.ok(!userMessage.includes("baseApiUrl"));
  assert.ok(!userMessage.includes("reason"));
});

test("generateBusinessSummary - falls back rather than failing when OpenAI errors", async () => {
  const { client } = createClient(() => {
    throw new Error("OpenAI is unavailable");
  });
  const narrator = new OpenAiReportNarrator(client, "gpt-4o-mini");

  const summary = await narrator.generateBusinessSummary(narrativeInput);

  assert.equal(summary, "A business summary could not be generated for this report.");
});

test("generateBusinessSummary - falls back on an empty or whitespace-only response", async () => {
  for (const content of [null, "", "   "]) {
    const { client } = createClient(() => content);
    const narrator = new OpenAiReportNarrator(client, "gpt-4o-mini");

    assert.equal(
      await narrator.generateBusinessSummary(narrativeInput),
      "A business summary could not be generated for this report."
    );
  }
});

test("generateRecommendations - parses the JSON list", async () => {
  const { client, calls } = createClient(() =>
    JSON.stringify({ recommendations: ["Restock Bolt.", "  Promote Electronics.  "] })
  );
  const narrator = new OpenAiReportNarrator(client, "gpt-4o-mini");

  const recommendations = await narrator.generateRecommendations(narrativeInput);

  assert.deepEqual(recommendations, ["Restock Bolt.", "Promote Electronics."]);
  assert.deepEqual(calls[0]?.response_format, { type: "json_object" });
});

test("generateRecommendations - drops non-string and empty entries", async () => {
  const { client } = createClient(() =>
    JSON.stringify({ recommendations: ["Keep this.", 42, null, "", "   ", { text: "no" }] })
  );
  const narrator = new OpenAiReportNarrator(client, "gpt-4o-mini");

  assert.deepEqual(await narrator.generateRecommendations(narrativeInput), ["Keep this."]);
});

test("generateRecommendations - returns an empty list for malformed output instead of throwing", async () => {
  for (const content of ["not json", JSON.stringify({}), JSON.stringify({ recommendations: "text" }), null]) {
    const { client } = createClient(() => content);
    const narrator = new OpenAiReportNarrator(client, "gpt-4o-mini");

    assert.deepEqual(await narrator.generateRecommendations(narrativeInput), []);
  }
});

test("generateRecommendations - returns an empty list when OpenAI errors", async () => {
  const { client } = createClient(() => {
    throw new Error("rate limited");
  });
  const narrator = new OpenAiReportNarrator(client, "gpt-4o-mini");

  assert.deepEqual(await narrator.generateRecommendations(narrativeInput), []);
});

test("uses the configured model for both narrative calls", async () => {
  const { client, calls } = createClient(() => JSON.stringify({ recommendations: [] }));
  const narrator = new OpenAiReportNarrator(client, "gpt-4o-mini");

  await narrator.generateBusinessSummary(narrativeInput);
  await narrator.generateRecommendations(narrativeInput);

  assert.deepEqual(
    calls.map((call) => call.model),
    ["gpt-4o-mini", "gpt-4o-mini"]
  );
});

test("an unavailable section reaches OpenAI as an empty list, never as an error message", async () => {
  const { client, calls } = createClient(() => "ok");
  const narrator = new OpenAiReportNarrator(client, "gpt-4o-mini");

  await narrator.generateBusinessSummary({ ...narrativeInput, salesTrend: [], lowStockProducts: [] });

  const payload = JSON.parse(calls[0]?.messages.find((message) => message.role === "user")?.content ?? "{}");

  assert.deepEqual(payload.salesTrend, []);
  assert.deepEqual(payload.lowStockProducts, []);
});
