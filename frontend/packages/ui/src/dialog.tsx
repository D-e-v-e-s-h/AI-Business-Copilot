"use client";

import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";

import { tokens } from "./tokens";

export interface DialogProps {
  open: boolean;
  title?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}

/**
 * Every element a keyboard can reach by tabbing, as a selector. Deliberately
 * hand-rolled rather than pulled from `tabbable`/`focus-trap`: the widget ships
 * as a single IIFE into someone else's page, so a dependency here is bytes on
 * every customer site, and the set of controls these six components render is
 * small and known.
 */
const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button",
  "input",
  "select",
  "textarea",
  "iframe",
  "audio[controls]",
  "video[controls]",
  "[contenteditable]",
  "[tabindex]"
].join(",");

const isFocusable = (element: HTMLElement): boolean => {
  // `tabIndex` already resolves the default per tag, so a plain `<div>` is -1
  // and an explicit `tabindex="-1"` — the dialog's own fallback — stays out of
  // the tab ring while remaining focusable programmatically.
  if (element.tabIndex < 0) {
    return false;
  }

  if (element.hasAttribute("disabled") || element.getAttribute("aria-hidden") === "true" || element.hidden) {
    return false;
  }

  return !(element.tagName === "INPUT" && (element as HTMLInputElement).type === "hidden");
};

const focusableWithin = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isFocusable);

/**
 * The focused element *of the tree this dialog lives in*, not of the document.
 *
 * Inside the widget's Shadow DOM `document.activeElement` is the host element —
 * the whole subtree collapses to the one node the page can see — so reading it
 * would identify the wrong opener and hand focus back to the wrong place. A
 * detached node's root is the node itself and has no `activeElement`, hence the
 * guard rather than a cast.
 */
const activeElementFor = (node: Node): HTMLElement | null => {
  const root = node.getRootNode();

  if (!("activeElement" in root)) {
    return null;
  }

  const active = (root as Document | ShadowRoot).activeElement;

  return active instanceof HTMLElement ? active : null;
};

const focusSafely = (element: HTMLElement | null): void => {
  // The opener can be gone by the time the dialog closes: deleting a row closes
  // the confirmation *and* unmounts the button that opened it. A dialog must not
  // throw on its way out.
  if (element === null || !element.isConnected || typeof element.focus !== "function") {
    return;
  }

  try {
    element.focus();
  } catch {
    /* a host that overrides focus() is not this component's problem to solve */
  }
};

interface DialogSurfaceProps {
  titleId: string;
  title?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}

/**
 * The open dialog, split out so that "mounted" and "open" are the same event.
 *
 * Initial focus and opener capture belong to the moment the dialog opens, not to
 * every render — `SnapshotDetailDrawer` rerenders while its fetch is in flight,
 * and a per-render focus call would drag focus back to the first control each
 * time, under a user who had already moved on. A mount-scoped effect inside a
 * component that only exists while open says that without tracking the previous
 * `open` value, and it holds for the consumers that early-return `null` so that
 * `open` never transitions within `Dialog` at all.
 */
const DialogSurface = ({ titleId, title, onClose, children }: DialogSurfaceProps) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;

    if (container === null) {
      return;
    }

    // Read before moving focus: this is still whatever the user was on when the
    // dialog opened, which is the thing to hand focus back to on close.
    const opener = activeElementFor(container);

    // The container itself when there is nothing inside to focus, which is why
    // it carries `tabIndex={-1}`. Focus has to land inside either way, or the
    // `aria-modal="true"` promise is one this component does not keep.
    focusSafely(focusableWithin(container)[0] ?? container);

    return () => {
      focusSafely(opener);
    };
    // Mount only. `onClose` and the children may change freely; focus is
    // established once, when the dialog appears.
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const container = containerRef.current;

    if (container === null) {
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }

    if (event.key !== "Tab") {
      return;
    }

    const focusable = focusableWithin(container);

    // Nothing to cycle through, so the only correct destination is the dialog
    // itself — letting Tab out would leave focus behind a modal backdrop.
    if (focusable.length === 0) {
      event.preventDefault();
      focusSafely(container);
      return;
    }

    const first = focusable[0] as HTMLElement;
    const last = focusable[focusable.length - 1] as HTMLElement;
    const active = activeElementFor(container);

    // Only the two boundaries are intercepted; in between, the platform's own
    // tab order beats anything reimplemented here. The handler is a React prop
    // on this instance, so two open dialogs each trap their own focus with no
    // shared registry deciding which one is "the" active trap.
    if (event.shiftKey) {
      if (active === first || active === container || active === null || !container.contains(active)) {
        event.preventDefault();
        focusSafely(last);
      }

      return;
    }

    if (active === last || active === container || active === null || !container.contains(active)) {
      event.preventDefault();
      focusSafely(first);
    }
  };

  return (
    <div
      role="presentation"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(20, 22, 26, 0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        // Focusable as a fallback destination, never as a tab stop.
        tabIndex={-1}
        // Only when there is a heading to point at; an empty `aria-labelledby`
        // would name the dialog "" rather than leave it unnamed.
        {...(title === undefined ? {} : { "aria-labelledby": titleId })}
        onKeyDown={handleKeyDown}
        onClick={(event) => {
          event.stopPropagation();
        }}
        style={{
          fontFamily: tokens.font.family,
          color: tokens.color.text,
          background: tokens.color.background,
          border: `1px solid ${tokens.color.border}`,
          borderRadius: tokens.radius.lg,
          padding: tokens.space(5),
          minWidth: "320px",
          maxWidth: "min(560px, 90vw)",
          // Only keyboard users with no control to land on ever see focus on the
          // panel itself; a default ring around the whole surface is noise, and
          // the backdrop already marks the dialog out.
          outline: "none"
        }}
      >
        {title !== undefined ? (
          <h2
            id={titleId}
            style={{ margin: `0 0 ${tokens.space(3)}`, fontSize: tokens.font.size.lg, fontWeight: 600 }}
          >
            {title}
          </h2>
        ) : null}
        {children}
      </div>
    </div>
  );
};

/**
 * Renders in place rather than through a portal: a portal targets
 * `document.body`, which is outside the widget's Shadow DOM and would leak the
 * dialog into the customer's page. Keeping it inline lets the same component
 * serve both the dashboard and the widget.
 *
 * The heading is wired to the dialog through `aria-labelledby`, so the dialog
 * has an accessible name. Without it `role="dialog"` plus `aria-modal="true"` is
 * announced as an unnamed dialog, and the reader is told one has opened but not
 * which. `useId` rather than a fixed id, because two dialogs can be mounted at
 * once — every conversation row in the dashboard renders its own pair — and a
 * duplicated id would point every one of them at the first heading in the
 * document.
 *
 * Milestone 56 made the keyboard half of `aria-modal` true: Escape closes, focus
 * moves in when the dialog opens, Tab cycles within it, and focus returns to the
 * opener on close. What it deliberately still does not do is manage anything
 * behind the dialog — no `inert`, no scroll lock, no portal — because all three
 * reach outside this subtree, and in the widget that subtree belongs to somebody
 * else's page.
 */
export const Dialog = ({ open, title, onClose, children }: DialogProps) => {
  // Before the early return: a hook cannot run conditionally, and this one is
  // cheap enough that a closed dialog paying for it does not matter.
  const titleId = useId();

  if (!open) {
    return null;
  }

  return (
    <DialogSurface titleId={titleId} title={title} onClose={onClose}>
      {children}
    </DialogSurface>
  );
};
