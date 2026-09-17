"use client";

import { Badge, tokens } from "@copilot/ui";

/**
 * `unreadCount`, shown **inside this page and nowhere else**.
 *
 * There is no header bell and no sidebar badge. The canvas's Dashboard Layout
 * names exactly six parts - Sidebar, Header, Company Context, User Menu, Main
 * Content, Global Toast Notifications - and a bell is not one of them; adding
 * one would put an element on screen that the frozen architecture does not
 * describe. The count belongs to the Notifications section, which the canvas
 * does name.
 *
 * There is also no polling, no timer, no WebSocket and no streaming behind it.
 * The number refreshes when its query refetches: on navigation, on a manual
 * refetch, and after every mutation invalidates the notifications namespace.
 *
 * It counts the reader's whole collection, not the page and not the filter,
 * which is why it can legitimately read "3 unread" over a page showing none.
 */
export interface UnreadSummaryProps {
  unreadCount: number;
}

export const UnreadSummary = ({ unreadCount }: UnreadSummaryProps) => (
  <p
    style={{
      display: "flex",
      alignItems: "center",
      gap: tokens.space(2),
      margin: 0,
      fontFamily: tokens.font.family,
      fontSize: tokens.font.size.md,
      color: tokens.color.textMuted
    }}
  >
    {unreadCount === 0 ? (
      <Badge>All read</Badge>
    ) : (
      <>
        <Badge tone="success">{unreadCount} unread</Badge>
        <span>across all your notifications, not just this page.</span>
      </>
    )}
  </p>
);
