import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

/**
 * How long the right half stays with the user after the last thing done there. A screen of text
 * takes about a minute to read, and nothing is touched meanwhile.
 */
const STAYS_MS = 60_000;

/** When the user last did something in the right half, in epoch milliseconds. */
let usedAt = 0;

const use = (): void => {
  usedAt = Date.now();
};

/** For the right half: every click, key and turn of the wheel in it is a use of it. */
export const besideUseProps = {
  onPointerDownCapture: use,
  onKeyDownCapture: use,
  onWheelCapture: use,
} as const;

/**
 * What the user opens on the right is in use from then on, wherever it was opened from. Back on a
 * list, nothing open is left to keep.
 */
export function useNoticeOpening(openKey: string | null, mainPanelShown: boolean): void {
  const router = useRouter();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sessions open from rows, links, keys, the palette and history; only the route sees them all
  useEffect(() => {
    if (openKey === null) usedAt = 0;
    // Its own moves, and those of a thread that is settled or handed on, come without a click or key.
    else if (
      router.latestLocation.state.openedQuietly !== true &&
      navigator.userActivation.isActive
    )
      use();
  }, [openKey, router]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only a user opens the main thread's own panel, from many places
  useEffect(() => {
    if (mainPanelShown) use();
  }, [mainPanelShown]);
}

/** Whether the user is at something on the right, and has not written to the main thread since. */
export const isBesideInUse = (askedAt: number): boolean =>
  usedAt > askedAt && Date.now() - usedAt < STAYS_MS;
