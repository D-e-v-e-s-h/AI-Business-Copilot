import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * The widget's render-error boundary (Milestone 58).
 *
 * WHY THIS EXISTS. Milestone 56 made the widget's *asynchronous* failures safe:
 * every sentence the user reads is written in `describe-error.ts`, the original
 * error goes to the host's `onError`, and a throwing callback is swallowed —
 * all on the stated principle that the widget must not damage the page it does
 * not own. Render failures were never covered. Without a boundary React unmounts
 * the whole root, rethrows into the customer's application, and leaves the host
 * element behind as an empty shell: the widget vanishes with no message and the
 * page gets an error it did not cause and cannot act on.
 *
 * A class is not a style choice. `getDerivedStateFromError` has no hook
 * equivalent, and no dependency was added for one: the whole component is under
 * forty lines and the widget ships as a single IIFE into a customer's page,
 * where a dependency is bytes on every page view.
 *
 * **IT REPORTS NOTHING, DELIBERATELY.** `componentDidCatch` and the root's
 * `onCaughtError` both fire for the same error, so reporting from here as well
 * would tell the host twice about one failure. `bootstrap/mount.tsx` owns
 * reporting through the React root's callbacks; this component only decides what
 * the user sees. Keeping the two apart is also what lets the outer and inner
 * boundaries differ in what they render while reporting identically.
 *
 * **NOTHING ABOUT THE ERROR REACHES THE FALLBACK.** The caught error is not
 * stored, not passed to `fallback`, and not rendered. A render crash is a
 * JavaScript internal — `Cannot read properties of undefined`, a stack, a
 * component path — and unlike a `VALIDATION_ERROR` it was never written for a
 * person. There is no sanctioned passthrough here, so the fallback is a fixed
 * element the caller supplies and the boundary has nothing to leak.
 *
 * **RESETTING IS THE CALLER'S STRUCTURE, NOT AN API.** There is no `reset`
 * prop and no key juggling. Both call sites mount this only while the thing it
 * guards is on screen — the inner one inside `open ? … : null` — so closing
 * unmounts the boundary and reopening constructs a clean one. That is the same
 * property Milestone 56's `DialogSurface` relies on: *mounted* and *shown* are
 * the same event.
 *
 * WHAT IT DOES NOT CATCH. React boundaries see render, lifecycle and
 * constructor errors. A throw inside a DOM event handler is not a React error
 * and reaches the page regardless — `onUncaughtError` does not see it either.
 * The send path is already covered for that: `composer.tsx` catches its own
 * rejection.
 */

export interface WidgetErrorBoundaryProps {
  /**
   * Rendered in place of the children after a caught error. It receives nothing:
   * see the note above on why no detail of the error is available here.
   *
   * `null` is a legitimate value and is what the outer boundary passes — a
   * broken widget should disappear from a stranger's page rather than leave an
   * error box nobody asked for hovering over their content.
   */
  fallback: ReactNode;
  children: ReactNode;
}

interface WidgetErrorBoundaryState {
  failed: boolean;
}

export class WidgetErrorBoundary extends Component<WidgetErrorBoundaryProps, WidgetErrorBoundaryState> {
  public override state: WidgetErrorBoundaryState = { failed: false };

  /**
   * The error is intentionally not captured into state. Only the fact of the
   * failure changes what renders.
   */
  public static getDerivedStateFromError(): WidgetErrorBoundaryState {
    return { failed: true };
  }

  /**
   * Present and empty on purpose.
   *
   * React treats a boundary as having *handled* an error when it implements
   * either `getDerivedStateFromError` or `componentDidCatch`, and routes it to
   * the root's `onCaughtError` rather than `onUncaughtError`. Declaring this
   * makes that classification explicit at the cost of nothing, and the empty
   * body is the point: reporting belongs to `mount.tsx`, and writing to the
   * console here would break the rule that `apps/widget/src` contains no
   * `console.*` at all.
   */
  public override componentDidCatch(_error: Error, _errorInfo: ErrorInfo): void {
    /* reporting is the React root's job — see bootstrap/mount.tsx */
  }

  public override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
