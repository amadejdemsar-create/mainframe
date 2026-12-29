import type { KeybindingShortcut } from "@t3tools/contracts/keybindings";
import {
  compileResolvedKeybindingRule,
  createKeybindingShortcutMatcher,
  isMacPlatform,
  parseKeybindingShortcut,
} from "@t3tools/shared/keybindings";
import * as Atom from "effect/reactivity/Atom";
import { useSyncExternalStore } from "react";

import { formatShortcutLabel } from "../../keybindings";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import { shortcutModifierStore } from "../../shortcutModifierState";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { subscribeToThreadJumpHintInputs, threadJumpModifierHold } from "../Sidebar.logic";

const isMac = isMacPlatform(navigator.platform);

/**
 * The keys of the split. T3's own come from the server, whose version may not know these. ⌘ with a
 * number opens what the sidebar lists, so ⌃ with a number opens what the right half does. Off a Mac
 * both are Ctrl, and Ctrl+Alt writes brackets on many keyboards, so there it is Alt+Shift.
 */
const WINDOW_KEYS = {
  back: "escape",
  nextWaiting: "ctrl+tab",
  ...(isMac
    ? {
        toMain: "mod+alt+arrowleft",
        toProject: "mod+alt+arrowright",
        previousSession: "mod+alt+arrowup",
        nextSession: "mod+alt+arrowdown",
        projectMain: "cmd+ctrl+m",
        newOnOther: "cmd+ctrl+n",
        settled: "cmd+ctrl+s",
        pullRequests: "cmd+ctrl+p",
        issues: "cmd+ctrl+i",
        windowSettings: "cmd+ctrl+,",
        narrowMain: "cmd+ctrl+arrowleft",
        widenMain: "cmd+ctrl+arrowright",
      }
    : {
        toMain: "alt+shift+arrowleft",
        toProject: "alt+shift+arrowright",
        previousSession: "alt+shift+arrowup",
        nextSession: "alt+shift+arrowdown",
        projectMain: "alt+shift+m",
        newOnOther: "alt+shift+n",
        settled: "alt+shift+s",
        pullRequests: "alt+shift+p",
        issues: "alt+shift+i",
        windowSettings: "alt+shift+o",
        narrowMain: "alt+shift+pageup",
        widenMain: "alt+shift+pagedown",
      }),
} as const;

export type WindowKey = keyof typeof WINDOW_KEYS;

/** Held with a number for the rows on the right. */
const ROW_MODIFIER = isMac ? "ctrl" : "alt+shift";

/** Whether the event holds what one of these keys needs beside the key itself. */
export const holdsWindowModifier = (event: KeyboardEvent): boolean =>
  event.ctrlKey || event.metaKey || (!isMac && event.altKey && event.shiftKey);

/** Goes back also from a terminal or a search field, which keep Escape for themselves. */
const BACK_FROM_ANYWHERE = `${ROW_MODIFIER}+0`;

const shortcutOf = (keys: string) => parseKeybindingShortcut(keys)!;

export const keyLabel = (keys: string): string => formatShortcutLabel(shortcutOf(keys));

export const windowKeyLabel = (key: WindowKey): string => keyLabel(WINDOW_KEYS[key]);

/** The words of a tooltip with the key that does the same. */
export const withShortcut = (label: string, shortcut: string | null): string =>
  shortcut === null ? label : `${label} (${shortcut})`;

const rowKeys = Array.from({ length: 9 }, (_, index) => ({
  key: index + 1,
  keys: `${ROW_MODIFIER}+${index + 1}`,
}));

const SHORTCUTS = [
  ...Object.entries(WINDOW_KEYS).map(([key, keys]) => ({ key: key as WindowKey, keys })),
  { key: "back" as const, keys: BACK_FROM_ANYWHERE },
  ...rowKeys,
].map(({ key, keys }) => ({ key, shortcut: shortcutOf(keys) }));

/** Which of these keys the event presses; a number names a row of the right half. */
export function windowKeyOf(event: KeyboardEvent): WindowKey | number | null {
  const { matches } = createKeybindingShortcutMatcher(event, navigator.platform);
  return SHORTCUTS.find(({ shortcut }) => matches(shortcut))?.key ?? null;
}

const STOP_THREAD = compileResolvedKeybindingRule({
  key: "mod+.",
  command: "thread.stop",
  when: "!terminalFocus && !previewFocus && (!editableFocus || composerFocus)",
})!;

const isEscapeAlone = (shortcut: KeybindingShortcut): boolean =>
  shortcut.key === "escape" &&
  !(
    shortcut.modKey ||
    shortcut.metaKey ||
    shortcut.ctrlKey ||
    shortcut.altKey ||
    shortcut.shiftKey
  );

/**
 * T3's keys for a chat beside the main thread or in it. Escape goes back there and must never stop
 * a run, so that has a key of its own; first in the list, it yields to any other use of the key.
 */
export const keybindingsBesideMainAtom = Atom.make((get) => [
  STOP_THREAD,
  ...get(primaryServerKeybindingsAtom).filter(
    ({ command, shortcut }) => command !== "thread.stop" || !isEscapeAlone(shortcut),
  ),
]).pipe(Atom.withLabel("web-keybindings-beside-main"));

const rowHintsShown = (): boolean => {
  const { ctrlKey, altKey, metaKey, shiftKey } = shortcutModifierStore.getSnapshot();
  return (
    threadJumpModifierHold.getSnapshot() &&
    !metaKey &&
    (isMac ? ctrlKey && !(altKey || shiftKey) : altKey && shiftKey && !ctrlKey) &&
    !isModelPickerOpen()
  );
};

/** The sidebar's row of all projects' main thread, beside those of the projects. */
export const MAIN_ROW_KEY = "main";

let readNextWaitingRow: (() => string | null) | null = null;

/** Only the split knows what the key for the next waiting thread opens, so it names the row. */
export function registerNextWaitingRow(read: () => string | null): () => void {
  readNextWaitingRow = read;
  return () => {
    if (readNextWaitingRow === read) readNextWaitingRow = null;
  };
}

/** Off a Mac, Ctrl held shows the numbers of the menu in the same place. */
const nextWaitingRowShown = (): string | null =>
  isMac && rowHintsShown() ? (readNextWaitingRow?.() ?? null) : null;

/** The sidebar's row that key leads to from here, once ⌃ is held for a moment. */
export const useNextWaitingRow = (): string | null =>
  useSyncExternalStore(subscribeToThreadJumpHintInputs, nextWaitingRowShown);

/** Names the key of each row in the right half that has one, once its modifier is held for a moment. */
export function useRowHints(): (row: number) => string | null {
  const shown = useSyncExternalStore(subscribeToThreadJumpHintInputs, rowHintsShown);
  return (row) => {
    const entry = shown ? rowKeys[row - 1] : undefined;
    if (entry === undefined) return null;
    // With Alt and Shift already down, the number is enough and has room.
    return isMac ? keyLabel(entry.keys) : String(entry.key);
  };
}
