import { useGT } from "gt-react";
import type { KeyboardEvent } from "react";

import { useResizeDrag } from "../../hooks/useResizeDrag";
import { DEFAULT_MAIN_SHARE, useProjectViewStore } from "./projectViewStore";

/** Neither half gets narrower than this, in pixels; two fit in the least T3 leaves its content. */
export const MIN_HALF = 320;
const MAIN_SHARE_PROPERTY = "--main-share";

/** The row sizes both halves from this; a drag moves it without rendering either chat. */
export const mainShareStyle = (share: number) => ({
  [MAIN_SHARE_PROPERTY]: share,
  "--main-width": `clamp(${MIN_HALF}px, var(${MAIN_SHARE_PROPERTY}) * 100%, 100% - ${MIN_HALF}px)`,
});

/** The width `mainShareStyle` gives the main thread in a row this wide. */
export const mainWidthOf = (share: number, row: number): number =>
  Math.max(MIN_HALF, Math.min(row - MIN_HALF, share * row));

/** The share after a step of the border in a row this wide; each half keeps its least width. */
export function steppedShare(share: number, step: number, row: number): number {
  const min = MIN_HALF / row;
  const within = (value: number) => Math.max(min, Math.min(1 - min, value));
  return within(within(share) + step);
}

/** The border between the main thread and the project; the row must be its parent. */
export function SplitHandle() {
  const gt = useGT();
  const share = useProjectViewStore((state) => state.mainShare);
  const { ref, ...drag } = useResizeDrag<HTMLElement>((event) => {
    const row = event.currentTarget.parentElement;
    if (row === null) return null;
    const total = row.clientWidth;
    const bounds = { min: MIN_HALF, max: total - MIN_HALF };
    return {
      width: mainWidthOf(share, total),
      edge: "right",
      bounds,
      resize(width) {
        row.style.setProperty(MAIN_SHARE_PROPERTY, String(width / total));
        return width;
      },
      finish(width, moved) {
        if (moved) useProjectViewStore.setState({ mainShare: width / total });
      },
      cleanup(committed) {
        if (!committed) row.style.setProperty(MAIN_SHARE_PROPERTY, String(share));
      },
    };
  });
  const reset = () => useProjectViewStore.setState({ mainShare: DEFAULT_MAIN_SHARE });
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const total = event.currentTarget.parentElement?.clientWidth ?? 0;
    if (total === 0) return;
    const step = event.shiftKey ? 0.1 : 0.02;
    const next = {
      ArrowLeft: steppedShare(share, -step, total),
      ArrowRight: steppedShare(share, step, total),
      Home: steppedShare(0, 0, total),
      End: steppedShare(1, 0, total),
      Enter: steppedShare(DEFAULT_MAIN_SHARE, 0, total),
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    useProjectViewStore.setState({ mainShare: next });
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={gt`Resize the main thread`}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      onKeyDown={handleKeyDown}
      onDoubleClick={reset}
      ref={ref}
      onPointerDown={drag.onPointerDown}
      onPointerMove={drag.onPointerMove}
      onPointerUp={drag.onPointerUp}
      onPointerCancel={drag.onPointerCancel}
      onLostPointerCapture={drag.onLostPointerCapture}
      className="group absolute inset-y-0 left-(--main-width) z-40 w-[9px] -translate-x-1/2 cursor-col-resize touch-none outline-none select-none [-webkit-app-region:no-drag]"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-1 w-px bg-border group-hover:bg-primary group-focus-visible:bg-primary group-active:bg-primary"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-0.5 h-10 w-[5px] -translate-y-1/2 rounded-full border border-background bg-muted-foreground group-hover:bg-primary group-focus-visible:bg-primary group-active:bg-primary"
      />
    </div>
  );
}
