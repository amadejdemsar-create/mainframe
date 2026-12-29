import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { THREAD_LIST_SETTLED_PAGE_COUNT } from "@t3tools/client-runtime/state/thread-list";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../../lib/storage";

interface ProjectViewState {
  /** The main thread of all projects, by thread key; it holds its place while its environment loads. */
  readonly mainKey: string | null;
  /** The main threads projects have of their own, by project group key. */
  readonly projectMains: Readonly<Record<string, string>>;
  /** The project whose own main thread is on the left; null for the one of all projects. */
  readonly scopeKey: string | null;
  /** The project on the right, by project group key; null while all of them are listed there. */
  readonly projectKey: string | null;
  /** The window's own settings stand where all projects are listed. */
  readonly settingsShown: boolean;
  /** The button that makes the first main thread, in a window with room for one half only. */
  readonly startShown: boolean;
  /** The project that lists its settled sessions too, by project group key, and how many of them. */
  readonly settledShown: { readonly projectKey: string; readonly limit: number } | null;
  /**
   * Where a project's list was left, so the way back from a session leads to the same place, and
   * the open sessions in the order it showed, by thread key, for the keys that go through them.
   */
  readonly listPlace: {
    readonly projectKey: string;
    readonly top: number;
    readonly keys: ReadonlyArray<string>;
  } | null;
  /** The main thread's part of the width, from 0 to 1. */
  readonly mainShare: number;
  /** When the main thread wrote the message the right half last followed, in epoch milliseconds. */
  readonly followedAt: number;
  /** Whether the main thread is on screen, with nothing over it. */
  readonly mainShown: boolean;
  /** Whether the project is on screen; a narrow window or another page may cover it. */
  readonly projectShown: boolean;
  /** The row whose card is open; there is never more than one, however the rows open them. */
  readonly cardKey: string | null;
  /** Projects that list their sessions in the sidebar, by project group key. */
  readonly unfolded: Readonly<Record<string, boolean>>;
}

export const DEFAULT_MAIN_SHARE = 0.5;

export const useProjectViewStore = create<ProjectViewState>()(
  persist(
    (): ProjectViewState => ({
      mainKey: null,
      projectMains: {},
      scopeKey: null,
      projectKey: null,
      settingsShown: false,
      startShown: false,
      settledShown: null,
      listPlace: null,
      mainShare: DEFAULT_MAIN_SHARE,
      followedAt: 0,
      mainShown: false,
      projectShown: false,
      cardKey: null,
      unfolded: {},
    }),
    {
      name: "t3code:project-view:v2",
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: ({ mainKey, projectMains, mainShare, followedAt, unfolded }) => ({
        mainKey,
        projectMains,
        mainShare,
        followedAt,
        unfolded,
      }),
      // An earlier version stored the project on the right as well.
      merge: (stored, state) => ({
        ...state,
        ...(stored as Partial<ProjectViewState>),
        projectKey: null,
      }),
    },
  ),
);

const NO_KEYS: ReadonlySet<string> = new Set();

/** The main thread of all projects and those projects have of their own; none of them is a session. */
export function useMainKeys(): ReadonlySet<string> {
  const mainKey = useProjectViewStore((state) => state.mainKey);
  const projectMains = useProjectViewStore((state) => state.projectMains);
  return mainKey === null ? NO_KEYS : new Set([mainKey, ...Object.values(projectMains)]);
}

/** The main thread that has the left half: one project's own, or the one of all projects. */
const leftMainKeyOf = ({ mainKey, projectMains, scopeKey }: ProjectViewState): string | null =>
  mainKey === null || scopeKey === null ? mainKey : (projectMains[scopeKey] ?? mainKey);

export const leftMainKey = (): string | null => leftMainKeyOf(useProjectViewStore.getState());

const shownMainKeyOf = (state: ProjectViewState): string | null =>
  state.mainShown ? leftMainKeyOf(state) : null;

/** The left main thread's key while it is on screen, whichever thread the route names. */
export const shownMainKey = (): string | null => shownMainKeyOf(useProjectViewStore.getState());

export const useShownMainKey = (): string | null => useProjectViewStore(shownMainKeyOf);

export function useShownMainRef(): ScopedThreadRef | null {
  const key = useShownMainKey();
  return key === null ? null : parseScopedThreadKey(key);
}

/** Gives the left half to a project's own main thread, or to the one of all projects without one. */
export function putMainOnLeft(projectKey: string | null): void {
  useProjectViewStore.setState((state) => {
    const scopeKey = projectKey !== null && projectKey in state.projectMains ? projectKey : null;
    // What it pointed to while it was away is no longer news, so the right half stays as it is.
    return scopeKey === state.scopeKey ? state : { scopeKey, followedAt: Date.now() };
  });
}

/** Once a project's own main thread is on the left, it goes along to the project picked next. */
export function keepMainWith(projectKey: string): void {
  if (useProjectViewStore.getState().scopeKey !== null) putMainOnLeft(projectKey);
}

export function toggleSettledShown(projectKey: string): void {
  useProjectViewStore.setState(({ settledShown }) => ({
    settledShown:
      settledShown?.projectKey === projectKey
        ? null
        : { projectKey, limit: THREAD_LIST_SETTLED_PAGE_COUNT },
  }));
}

export function showMoreSettled(): void {
  useProjectViewStore.setState(({ settledShown }) => ({
    settledShown: settledShown && {
      ...settledShown,
      limit: settledShown.limit + THREAD_LIST_SETTLED_PAGE_COUNT,
    },
  }));
}

export function toggleProjectUnfolded(projectKey: string): void {
  useProjectViewStore.setState(({ unfolded }) => ({
    unfolded: { ...unfolded, [projectKey]: unfolded[projectKey] !== true },
  }));
}
