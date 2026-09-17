import { Profiler, type ReactNode } from "react";

/**
 * Records what the DOM looked like at each commit, before the browser paints.
 *
 * Several sections seed state *during render* rather than in an effect, and
 * every one of them does it because review caught the effect version showing a
 * wrong frame first: a permission matrix with every box unchecked under an
 * "Unsaved changes" marker, a pager reading "Page 3 of 2". By the time an
 * ordinary assertion runs, both versions have settled on the same final DOM, so
 * a test that only looks at the end cannot tell them apart - and would pass
 * just as happily if somebody moved the seed back into a `useEffect`.
 *
 * `Profiler`'s `onRender` fires once per commit of its subtree - including the
 * commits a component causes by setting its own state - and it fires in the
 * **commit phase**: after React has mutated the DOM, before the paint, and
 * before any passive effect for that commit. A snapshot taken there is exactly
 * what the reader would have seen. State seeded during render is already in it;
 * state seeded in a `useEffect` is not, and shows up as an extra frame carrying
 * the wrong contents.
 *
 * A sibling component with a layout effect cannot do this job: a sibling only
 * re-renders when its parent does, so the component's own state updates never
 * reach it.
 */
export interface CommitRecorderProps {
  onCommit: () => void;
  children: ReactNode;
}

export const CommitRecorder = ({ onCommit, children }: CommitRecorderProps) => (
  <Profiler id="commit-recorder" onRender={onCommit}>
    {children}
  </Profiler>
);

/**
 * Collects a snapshot per commit. `frames` holds only the ones the caller cared
 * about - `capture` returns `null` to skip a commit with nothing to say, such
 * as one taken before the data arrived.
 */
export const recordCommits = <TFrame,>(
  capture: () => TFrame | null
): { frames: TFrame[]; onCommit: () => void } => {
  const frames: TFrame[] = [];

  return {
    frames,
    onCommit: () => {
      const frame = capture();

      if (frame !== null) {
        frames.push(frame);
      }
    }
  };
};
