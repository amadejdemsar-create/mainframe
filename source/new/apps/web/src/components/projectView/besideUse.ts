import { useRouter } from "@tanstack/react-router";
import { type KeyboardEvent, useEffect } from "react";

/**
 * How long the right half stays with the user after the last thing done there. A screen of text
 * takes about a minute to read, and nothing is touched meanwhile.
 */
const STAYS_MS = 60_000;

/** Pressed first by a key that leads away, and by themselves they do nothing. */
const MODIFIERS: ReadonlySet<string> = new Set(["Meta", "Control", "Alt", "Shift", "CapsLock"]);

/** Whether the right half shows a session or a file; a list there is nothing to stay with. */
let isOpen = false;
/** When the user last did something with it, in epoch milliseconds. */
let usedAt = 0;

const use = (): void => {
  if (isOpen) usedAt = Date.now();
};

/** For the right half: every click, key and turn of the wheel in it is a use of what is open. */
export const besideUseProps = {
  onPointerDownCapture: use,
  onKeyDownCapture: ({ key }: KeyboardEvent) => {
    if (!MODIFIERS.has(key)) use();
  },
  onWheelCapture: use,
} as const;

/** What the user opens on the right is in use from then on, wherever it was opened from. */
export function useNoticeOpening(openKey: string | null, mainPanelShown: boolean): void {
  const router = useRouter();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the handlers above are the same for every render, and React does not draw this
  useEffect(() => {
    isOpen = openKey !== null || mainPanelShown;
    if (!isOpen) usedAt = 0;
  }, [mainPanelShown, openKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sessions open from rows, links, keys, the palette and history; only the route sees them all
  useEffect(() => {
    // Its own moves, and those of a thread that is settled or handed on, come without a click or key.
    if (
      openKey !== null &&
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
