let watchers = 0;
let place = "";
let movedAt = 0;

const note = ({ clientX, clientY }: PointerEvent): void => {
  const here = `${clientX} ${clientY}`;
  if (here === place) return;
  place = here;
  movedAt = performance.now();
};

/** Notes when the pointer moves, for as long as someone asks. */
export function watchPointer(): () => void {
  if (watchers++ === 0) window.addEventListener("pointermove", note, { capture: true });
  return () => {
    if (--watchers === 0) window.removeEventListener("pointermove", note, { capture: true });
  };
}

/** Whether it has moved since; the browser also reports what changes under a resting one. */
export const pointerMovedSince = (time: number): boolean => movedAt > time;
