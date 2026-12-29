import type { ClientSettings } from "@t3tools/contracts/settings";

/** False only where T3's own tests run: they look at T3's own window, which stays in its files. */
export const HAS_SPLIT = import.meta.env.VITE_T3_OWN_WINDOW !== "1";

/**
 * What this window is drawn with, whatever T3's own is set to. It is read over the stored settings
 * and never stored, so that T3's own window looks as before when it comes back.
 */
const WINDOW_LOOK = {
  boringSidebarEnabled: true,
  boringSidebarMultilineRows: true,
  sidebarProjectGroupingMode: "repository_path",
  sidebarProjectSortOrder: "manual",
  // A file of the main thread has the right half; T3's own window has no such place.
  fileLinkOpenTarget: "panel",
} as const satisfies Partial<ClientSettings>;

export const inWindowLook = (settings: ClientSettings): ClientSettings =>
  HAS_SPLIT ? { ...settings, ...WINDOW_LOOK } : settings;
