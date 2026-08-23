import type {
  ReportNarrativeInput,
  ReportNarratorPort
} from "../../modules/reports/domain/ports/report-narrator.js";
import type { ChatCompletionsClient } from "./openai-language-model.js";

const BUSINESS_SUMMARY_SYSTEM_PROMPT =
  "You write the Business Summary of a daily business analytics report. You receive already-normalized report data as JSON. Write 2-4 short sentences in plain business language describing what the data shows: overall sales movement, which categories or products stand out, and anything needing attention such as low stock. State only facts present in the data — never invent figures, trends, or comparisons it does not contain. If a section's array is empty, say nothing about it. Never mention JSON, fields, tools, APIs, or any system detail.";

const RECOMMENDATIONS_SYSTEM_PROMPT =
  'You write the Recommendations section of a daily business analytics report. You receive already-normalized report data as JSON. Respond with a single JSON object: {"recommendations": ["...", "..."]} containing 2-4 short, specific, actionable recommendations grounded only in the data provided. Never invent figures or trends the data does not contain. If a section\'s array is empty, do not make recommendations about it. Never mention JSON, fields, tools, APIs, or any system detail.';

/**
 * Fallbacks used when OpenAI is unavailable or returns something unusable. The
 * report must still be produced — the Excalidraw flow has no "abort" branch —
 * so the narrative degrades to a neutral statement rather than failing, and
 * never fabricates business facts.
 */
const SUMMARY_FALLBACK = "A business summary could not be generated for this report.";

/**
 * Generates the two narrative sections through the same `openai` SDK surface as
 * the Milestone 11 workflow, via the narrow structural `ChatCompletionsClient`
 * so tests inject a fake without importing `openai` or config/env.ts.
 *
 * Only `ReportNarrativeInput` is ever sent — normalized business rows. Tool
 * identifiers, endpoints, credentials, Integration details, and tool-execution
 * error text never reach OpenAI.
 */
export class OpenAiReportNarrator implements ReportNarratorPort {
  public constructor(
    private readonly client: ChatCompletionsClient,
    private readonly model: string
  ) {}

  public async generateBusinessSummary(input: ReportNarrativeInput): Promise<string> {
    try {
      const completion = await this.client.chat.completions.create({
        model: this.model,
        temperature: 0.3,
        messages: [
          { role: "system", content: BUSINESS_SUMMARY_SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify(input) }
        ]
      });

      const content = completion.choices[0]?.message.content;

      return content && content.trim() ? content.trim() : SUMMARY_FALLBACK;
    } catch {
      return SUMMARY_FALLBACK;
    }
  }

  public async generateRecommendations(input: ReportNarrativeInput): Promise<string[]> {
    try {
      const completion = await this.client.chat.completions.create({
        model: this.model,
        temperature: 0.3,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: RECOMMENDATIONS_SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify(input) }
        ]
      });

      const content = completion.choices[0]?.message.content;

      if (!content) {
        return [];
      }

      const parsed: unknown = JSON.parse(content);

      if (!parsed || typeof parsed !== "object" || !("recommendations" in parsed)) {
        return [];
      }

      const { recommendations } = parsed as { recommendations: unknown };

      if (!Array.isArray(recommendations)) {
        return [];
      }

      return recommendations
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
    } catch {
      return [];
    }
  }
}
