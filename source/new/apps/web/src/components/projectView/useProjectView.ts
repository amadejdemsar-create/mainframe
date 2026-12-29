import { useAtomValue } from "@effect/atom-react";
import {
  parseScopedThreadKey,
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  deriveThreadListShelves,
  partitionThreadList,
  resolveOlderSettledScopes,
  THREAD_LIST_SETTLED_PAGE_COUNT,
} from "@t3tools/client-runtime/state/thread-list";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { type AnyRouter, type HistoryState, useRouter } from "@tanstack/react-router";
import { type RefObject, useEffect, useLayoutEffect, useState } from "react";

import { useComposerDraftStore } from "../../composerDraftStore";
import { environmentCatalog } from "../../connection/catalog";
import {
  LAST_USED_PROJECT_STORAGE_KEY,
  lastUsedProjectKeySchema,
} from "../../hooks/useHandleNewThread";
import { setLocalStorageItem } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useStableCallback } from "../../hooks/useStableCallback";
import { requestWorkspaceFocus } from "../../lib/workspaceFocus";
import { useRightPanelStore } from "../../rightPanelStore";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import {
  useAllEnvironmentShellsBootstrapped,
  useDelegatedUnderParent,
  useQuietThreadShell,
  useQuietThreadShells,
} from "../../state/entities";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "../../state/olderSettledShelf";
import { environmentUnreachableAtom } from "../../state/presentation";
import { liveShellEnvironmentIdsAtom, useEnvironmentShellStatus } from "../../state/shell";
import { buildThreadRouteParams, type ThreadRouteTarget } from "../../threadRoutes";
import {
  holdOrder,
  isInProjectGroup,
  openSessions,
  pickMainThread,
  pickProjectMains,
  threadKeyOf,
} from "./projectView.logic";
import {
  leftMainKey,
  putMainOnLeft,
  showMoreSettled,
  useMainKeys,
  useProjectViewStore,
} from "./projectViewStore";
import { useHeld } from "./useHeldOrder";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** Opened while the user goes on writing in the main thread, which keeps the keyboard. */
    openedQuietly?: boolean;
    /** The next one that waited for the user, who went to it; the main thread does not replace it. */
    openedInTurn?: boolean;
  }
}

/** The main thread of all projects; null without one, undefined until the environments could have listed it. */
export function useMainThread(): ScopedThreadRef | null | undefined {
  const storedKey = useProjectViewStore((state) => state.mainKey);
  const storedRef = storedKey === null ? null : parseScopedThreadKey(storedKey);
  const environmentId = storedRef?.environmentId ?? null;
  const environmentStatus = useEnvironmentShellStatus(environmentId);
  const environmentOff = useAtomValue(environmentUnreachableAtom(environmentId));
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const threads = useQuietThreadShells();
  // Another environment may list its threads first; the one last chosen waits for its own.
  const waiting = storedRef !== null && !environmentOff && environmentStatus !== "live";
  const picked = waiting ? null : pickMainThread(threads, storedKey);
  const pickedKey = picked === null ? null : threadKeyOf(picked);
  const settled = !waiting && (pickedKey !== null || bootstrapped);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the choice in browser storage, so the next start shows it before its environment has loaded
  useEffect(() => {
    if (settled) useProjectViewStore.setState({ mainKey: pickedKey });
  }, [pickedKey, settled]);
  if (waiting) return storedRef;
  if (pickedKey !== null) return parseScopedThreadKey(pickedKey);
  return bootstrapped ? null : undefined;
}

/** Keeps which threads are the projects' own main ones, as their titles say. */
export function useKeepProjectMains(
  groups: ReadonlyArray<SidebarProjectSnapshot>,
  mainKey: string | null,
): void {
  const threads = useQuietThreadShells();
  const live = useAtomValue(liveShellEnvironmentIdsAtom);
  const { entries } = useAtomValue(environmentCatalog.catalogValueAtom);
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const chosen = useProjectViewStore((state) => state.projectMains);
  const onEnvironment =
    (test: (environmentId: EnvironmentId) => boolean) =>
    (key: string): boolean => {
      const ref = parseScopedThreadKey(key);
      return ref === null || test(ref.environmentId);
    };
  const picked = pickProjectMains({
    groups,
    threads,
    mainKey,
    chosen,
    isLive: onEnvironment((id) => live.has(id)),
    isGone: onEnvironment((id) => bootstrapped && !entries.get(id)?.enabled),
  });
  const projectKeys = Object.keys(picked);
  const changed =
    projectKeys.length !== Object.keys(chosen).length ||
    projectKeys.some((key) => picked[key] !== chosen[key]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the choice in browser storage, and the sidebar reads it from outside this tree
  useEffect(() => {
    if (changed) useProjectViewStore.setState({ projectMains: picked });
  }, [changed, picked]);
}

/** The main thread a project has of its own. */
export function useProjectMainRef({
  projectKey,
}: Pick<SidebarProjectSnapshot, "projectKey">): ScopedThreadRef | null {
  const key = useProjectViewStore(({ mainKey, projectMains }) =>
    mainKey === null ? null : (projectMains[projectKey] ?? null),
  );
  return key === null ? null : parseScopedThreadKey(key);
}

/** The main threads projects have of their own. */
export function useProjectMainThreads(): ReadonlyArray<EnvironmentThreadShell> {
  const keys = new Set(Object.values(useProjectViewStore((state) => state.projectMains)));
  return useQuietThreadShells().filter((thread) => keys.has(threadKeyOf(thread)));
}

function closePanelOf(threadKey: string | null): void {
  const ref = threadKey === null ? null : parseScopedThreadKey(threadKey);
  if (ref) useRightPanelStore.getState().close(ref);
}

/**
 * Gives the right half back to the project; the main thread's own panel may stand there. On the way
 * to another page, close it after the navigation, or what it covered shows for a moment.
 */
export const closeMainPanel = (): void => closePanelOf(leftMainKey());

/**
 * Whether the main thread's own panel has the right half: something was opened in it, and nothing
 * beside it since. One left open by the last run, or by a move on the right, closes.
 */
export function useMainPanelShown(
  mainKey: string | null,
  beside: ThreadRouteTarget | null,
): boolean {
  const projectKey = useProjectViewStore((state) => state.projectKey);
  const open = useRightPanelStore(
    (state) => mainKey !== null && state.byThreadKey[mainKey]?.isOpen === true,
  );
  const revision = useRightPanelStore((state) =>
    mainKey === null ? 0 : (state.userActionRevisionByThreadKey[mainKey] ?? 0),
  );
  const place = `${mainKey}|${
    beside === null
      ? projectKey
      : beside.kind === "draft"
        ? beside.draftId
        : scopedThreadKey(beside.threadRef)
  }`;
  const [since, setSince] = useState({ place, revision });
  if (since.place !== place) setSince({ place, revision });
  const shown = open && since.place === place && revision > since.revision;
  const stale = open && !shown;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the panel's own store keeps it open across restarts and moves on the right
  useEffect(() => {
    if (stale) closePanelOf(mainKey);
  }, [mainKey, stale]);
  return shown;
}

/**
 * The project on the right: the open session's, else the one picked; null while all are listed.
 * Only the split asks, once for as long as it is open: asked again by a session about to close,
 * this would take the place back from the project just chosen.
 */
export function useShownProject(
  groups: ReadonlyArray<SidebarProjectSnapshot>,
  target: ThreadRouteTarget | null,
): SidebarProjectSnapshot | null {
  const thread = useQuietThreadShell(target?.kind === "server" ? target.threadRef : null);
  const draft = useComposerDraftStore((store) =>
    target?.kind === "draft" ? store.getDraftSession(target.draftId) : null,
  );
  const pickedKey = useProjectViewStore((state) => state.projectKey);
  const open = thread ?? draft;
  const openGroup =
    open === null ? undefined : groups.find((group) => isInProjectGroup(group, open));
  const openKey = openGroup?.projectKey;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sessions open from history, links and the palette too; their project stays on the right after they close
  useEffect(() => {
    if (openKey !== undefined) useProjectViewStore.setState({ projectKey: openKey });
  }, [openKey]);
  return openGroup ?? groups.find((group) => group.projectKey === pickedKey) ?? null;
}

/** A project's open sessions, or all projects', without the main threads; what waits on the user first. */
export function useProjectSessions(
  group: Pick<SidebarProjectSnapshot, "memberProjectRefs"> | null,
): ReadonlyArray<EnvironmentThreadShell> {
  return openSessions({
    threads: useQuietThreadShells().filter(
      (thread) => group === null || isInProjectGroup(group, thread),
    ),
    now: useNowMinute(),
    delegatedUnderParent: useDelegatedUnderParent(),
    mainKeys: useMainKeys(),
  });
}

/**
 * A project's settled sessions, the newest first, without the main threads. T3 holds the recent
 * ones; older ones load in pages, and only while they are listed.
 */
function useSettledSessions(
  group: Pick<SidebarProjectSnapshot, "memberProjectRefs" | "projectKey">,
  /** Settled ones still shown among the open ones; they take no place on a page. */
  isKeptOpen: (thread: EnvironmentThreadShell) => boolean,
) {
  const listed = useProjectViewStore(
    ({ settledShown }) => settledShown?.projectKey === group.projectKey,
  );
  const limit = useProjectViewStore(
    ({ settledShown }) => settledShown?.limit ?? THREAD_LIST_SETTLED_PAGE_COUNT,
  );
  const mainKeys = useMainKeys();
  const { visibleThreads, settledThreads } = partitionThreadList({
    threads: useQuietThreadShells().filter((thread) => isInProjectGroup(group, thread)),
    now: useNowMinute(),
    delegatedUnderParent: useDelegatedUnderParent(),
  });
  const older = useOlderSettledShelf({
    scopes: resolveOlderSettledScopes({
      environmentIds: [...new Set(group.memberProjectRefs.map((ref) => ref.environmentId))],
      projectRefs: group.memberProjectRefs,
    }),
    expanded: listed,
    visibleCount: limit,
  });
  const known = settledThreads.filter((thread) => !mainKeys.has(threadKeyOf(thread)));
  const keptOpen = known.filter(isKeptOpen);
  const shelf = deriveThreadListShelves({
    workingThreads: [],
    snoozedThreads: [],
    settledThreads: known.filter((thread) => !isKeptOpen(thread)),
    workingShelfExpanded: false,
    snoozedShelfExpanded: false,
    settledShelfExpanded: listed,
    workingRouteThreadKey: null,
    parkedRouteThreadKey: null,
    settledLimit: limit,
    isListedSettled: older.isListed,
    unloadedSettledCount: older.unloadedCount(visibleThreads),
  });
  useOlderSettledShelfGrowth(older, shelf.listedSettledThreads);
  const rows = shelf.renderedSettledThreads;
  return {
    keptOpen,
    sessions: rows,
    count: shelf.settledCount + keptOpen.length,
    listed,
    /** Whether rows it is about to list have yet to come from the server. */
    incomplete: listed && !older.failed && rows.length < Math.min(limit, shelf.settledCount),
    /** How many the next step adds; 0 once all are listed. */
    more: Math.min(shelf.hiddenSettledCount, THREAD_LIST_SETTLED_PAGE_COUNT),
    loading: older.loading,
    failed: older.failed,
    showMore: () => {
      if (older.loading) return;
      older.retry();
      // A page that failed was already counted when it was first asked for.
      if (!older.failed) showMoreSettled();
    },
  };
}

/**
 * Where a project's list shows a session: among the open ones, behind the row for settled ones, or
 * below both while the list is held.
 */
export type Place = "open" | "shelf" | "new";

/**
 * A project's sessions in their places. While the pointer or the keyboard is in the list, each
 * stays where it is, whoever settles it or takes it back, and one that comes goes below them all.
 */
export function useSessionRows(group: SidebarProjectSnapshot) {
  const { held, setHeld, holding, releaseLeft } = useHeld<ReadonlyMap<string, Place>>();
  const open = useProjectSessions(group);
  const settled = useSettledSessions(
    group,
    (thread) => (held?.get(threadKeyOf(thread)) ?? "shelf") !== "shelf",
  );
  const placed = (place: Place, threads: ReadonlyArray<EnvironmentThreadShell>) =>
    threads.map((thread) => {
      const key = threadKeyOf(thread);
      return { key, thread, place: held?.get(key) ?? place };
    });
  const rows = holdOrder(
    [
      ...placed(held === null ? "open" : "new", [...open, ...settled.keptOpen]),
      ...placed("shelf", settled.sessions),
    ],
    held && [...held.keys()],
    ({ key }) => key,
  );
  const places = (): ReadonlyMap<string, Place> =>
    new Map([...(held ?? []), ...rows.map(({ key, place }) => [key, place] as const)]);
  // One that came since the hold began stays where it came.
  if (held !== null && rows.some(({ key }) => !held.has(key))) setHeld(places());
  return { open, settled, rows, isHeld: held !== null, hold: holding(places), releaseLeft };
}

/** Leaves a project's list where it was, for the way back from a session opened out of it. */
export function useListPlace(
  listRef: RefObject<HTMLElement | null>,
  projectKey: string,
  incomplete: boolean,
  sessionKeys: ReadonlyArray<string>,
): void {
  const readSessionKeys = useStableCallback(() => sessionKeys);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the browser holds the scroll position; it can only be set once the rows above it are there
  useLayoutEffect(() => {
    const { listPlace } = useProjectViewStore.getState();
    if (listRef.current === null || listPlace?.projectKey !== projectKey) return;
    listRef.current.scrollTop = listPlace.top;
    if (!incomplete) useProjectViewStore.setState({ listPlace: null });
  }, [incomplete, listRef, projectKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the scroll position from the browser before the list goes away
  useLayoutEffect(() => {
    const list = listRef.current;
    return () => {
      if (list === null) return;
      const { scrollTop: top } = list;
      useProjectViewStore.setState({ listPlace: { projectKey, top, keys: readSessionKeys() } });
    };
  }, [listRef, projectKey, readSessionKeys]);
}

/** Opens a thread on the right. */
export function useOpenThread() {
  const router = useRouter();
  return useStableCallback((ref: ScopedThreadRef, state: HistoryState = {}) => {
    const destination = {
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(ref),
    } as const;
    void router
      .navigate({
        ...destination,
        replace: router.buildLocation(destination).href === router.state.location.href,
        state,
      })
      .then(closeMainPanel);
  });
}

/** Lists a project's sessions on the right, or all projects. */
function listOnRight(group: SidebarProjectSnapshot | null): void {
  useProjectViewStore.setState({
    projectKey: group?.projectKey ?? null,
    settingsShown: false,
    startShown: false,
  });
  if (group === null) return;
  // A new thread started without naming a project belongs to the one on screen.
  setLocalStorageItem(
    LAST_USED_PROJECT_STORAGE_KEY,
    scopedProjectKey(scopeProjectRef(group.environmentId, group.id)),
    lastUsedProjectKeySchema,
  );
}

/** Shows a project's sessions on the right, or all projects. The left half stays as it is. */
export function useShowSessions() {
  const router = useRouter();
  return useStableCallback((group: SidebarProjectSnapshot | null) => {
    listOnRight(group);
    void router.navigate({ to: "/" }).then(closeMainPanel);
  });
}

/** Back to all projects: their main thread on the left, ready to be written in, and all of them on the right. */
export function useShowProjects() {
  const showSessions = useShowSessions();
  return useStableCallback(() => {
    putMainOnLeft(null);
    showSessions(null);
    requestWorkspaceFocus({ area: "composer", half: "main" });
  });
}

/** The window's own settings in the right half, and from there back to all projects. */
export function useToggleWindowSettings() {
  const showSessions = useShowSessions();
  return useStableCallback(() => {
    const { projectKey, settingsShown } = useProjectViewStore.getState();
    showSessions(null);
    useProjectViewStore.setState({ settingsShown: projectKey !== null || !settingsShown });
  });
}

/** Opens a project: its own main thread on the left, if it has one, and its sessions on the right. */
export function useOpenProject() {
  const showSessions = useShowSessions();
  return useStableCallback((group: SidebarProjectSnapshot) => {
    putMainOnLeft(group.projectKey);
    showSessions(group);
  });
}

/**
 * Puts a project's own main thread on the left, or the one of all projects, ready to be written in.
 * A list on the right goes along with it, unless another one is named. An open session stays,
 * unless it is another project's.
 */
export function useShowMain() {
  const router = useRouter();
  const openThread = useOpenThread();
  const showSessions = useShowSessions();
  return useStableCallback(
    (group: SidebarProjectSnapshot | null, list: SidebarProjectSnapshot | null = group) => {
      const leaving = leftMainKey();
      putMainOnLeft(group?.projectKey ?? null);
      const key = leftMainKey();
      const main = key === null ? null : parseScopedThreadKey(key);
      if (main === null) {
        showSessions(list);
        useProjectViewStore.setState({ startShown: true });
        requestWorkspaceFocus({ area: "composer", half: "main" });
        return;
      }
      const { mainShown, projectKey } = useProjectViewStore.getState();
      const listKey = list?.projectKey ?? null;
      if (!mainShown) {
        listOnRight(list);
        openThread(main);
      } else if (
        showsList(router, leaving)
          ? projectKey !== listKey || leaving !== key
          : group !== null && projectKey !== listKey
      ) {
        showSessions(list);
      }
      requestWorkspaceFocus({ area: "composer", half: "main" });
    },
  );
}

/** Closes what is open on the right: a session first, then its project. */
export function useStepBack() {
  const router = useRouter();
  const showProjects = useShowProjects();
  return useStableCallback(() => {
    if (showsList(router, leftMainKey())) showProjects();
    else void router.navigate({ to: "/" }).then(closeMainPanel);
  });
}

/** Whether the right half lists projects or sessions: the route names no thread, or only the left one. */
function showsList(router: AnyRouter, mainKey: string | null): boolean {
  if (router.state.location.pathname === "/") return true;
  const ref = mainKey === null ? null : parseScopedThreadKey(mainKey);
  if (ref === null) return false;
  const { href } = router.buildLocation({
    to: "/$environmentId/$threadId",
    params: buildThreadRouteParams(ref),
  });
  return href === router.state.location.href;
}
