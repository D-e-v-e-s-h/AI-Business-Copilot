"use client";

import { useId, type ReactNode } from "react";
import Link from "next/link";
import { Card, tokens } from "@copilot/ui";

import { TileError, TileNote, type TileState } from "./overview-states";

/**
 * The shell every tile shares: a heading, one body, and a link to the section
 * the tile summarises.
 *
 * The link is always rendered, including when the body reports a refused
 * permission. Navigation is not gated here - the section page runs its own
 * request and reports its own answer - and hiding the link would be the
 * client-side permission gating this dashboard deliberately does not do.
 */
export interface OverviewTileProps {
  title: string;
  description: string;
  /** The exact permission the tile's routes require, named in the 403 copy. */
  permission: string;
  href: string;
  linkLabel: string;
  state: TileState;
  /** Rendered only in the ready state; a tile with data draws its own body. */
  children: ReactNode;
}

export const OverviewTile = ({
  title,
  description,
  permission,
  href,
  linkLabel,
  state,
  children
}: OverviewTileProps) => {
  /**
   * Three tiles on this page render a table, and `Table` emits no caption. An
   * unnamed table is one a screen-reader user has to read into to identify, so
   * each tile's body is a region named by the heading above it.
   */
  const headingId = useId();

  return (
    <Card style={{ display: "flex", flexDirection: "column", gap: tokens.space(3) }}>
      <div>
        <h2 id={headingId} style={{ margin: 0, fontSize: tokens.font.size.lg, fontWeight: 600 }}>
          {title}
        </h2>
        <p style={{ margin: `${tokens.space(1)} 0 0`, fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
          {description}
        </p>
      </div>

      <section aria-labelledby={headingId} style={{ flexGrow: 1 }}>
        {state.kind === "loading" ? (
          <TileNote>Loading…</TileNote>
        ) : state.kind === "error" ? (
          <TileError error={state.error} permission={permission} />
        ) : (
          children
        )}
      </section>

      <Link href={href} style={{ fontSize: tokens.font.size.md, color: tokens.color.primary, textDecoration: "none" }}>
        {linkLabel} <span aria-hidden="true">&rarr;</span>
      </Link>
    </Card>
  );
};
