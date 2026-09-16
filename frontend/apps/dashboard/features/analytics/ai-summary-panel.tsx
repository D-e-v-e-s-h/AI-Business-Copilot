"use client";

import { tokens } from "@copilot/ui";

/**
 * The snapshot's `aiSummary` — the same text the PDF report opens with, written
 * by the report pipeline's OpenAI step.
 *
 * Rendered as plain text, never as Markdown or HTML, for the reason Milestone 45
 * gave for the widget transcript: this is model output, and turning it into
 * markup is an injection surface the architecture names no renderer for.
 * `white-space: pre-wrap` keeps the line breaks the model wrote.
 */
export const AiSummaryPanel = ({ summary }: { summary: string }) => {
  const text = summary.trim();

  if (text === "") {
    return (
      <p style={{ margin: 0, fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>
        This snapshot carries no summary.
      </p>
    );
  }

  return (
    <p
      style={{
        margin: 0,
        fontSize: tokens.font.size.md,
        color: tokens.color.text,
        lineHeight: 1.6,
        whiteSpace: "pre-wrap"
      }}
    >
      {text}
    </p>
  );
};
