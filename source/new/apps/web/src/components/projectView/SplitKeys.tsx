import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeProjectRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { type HistoryState, useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useEffect, useRef } from "react";

import { registerAdvanceBesideMain } from "../../advanceToNextThread";
import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useStableCallback } from "../../hooks/useStableCallback";
import { resolveShortcutCommand } from "../../keybindings";
import { isEditableFocused } from "../../lib/editableFocus";
import { isBrowserSurfaceFocused } from "../../lib/previewFocus";
import { isTerminalFocused } from "../../lib/terminalFocus";
import { requestWorkspaceFocus } from "../../lib/workspaceFocus";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { registerCommands } from "../../shortcuts/dispatcher";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { readDelegatedUnderParent, readThreadShells } from "../../state/entities";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { resolveThreadRouteTarget } from "../../threadRoutes";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "../chat/composerFocusRedirect";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { isAppModalPage, useCloseAppModal, useNavigateToMainApp } from "../sidebar/mainAppLocation";
import { sidebarFolderRowId } from "../sidebar/SidebarProjectFolderHeader";
import { toastManager } from "../ui/toast";
import {
  holdOrder,
  isInProjectGroup,
  newSessionPlaces,
  nextWaiting,
  openSessions,
  threadKeyOf,
  waitsForUser,
} from "./projectView.logic";
import { keepMainWith, leftMainKey, shownMainKey, useProjectViewStore } from "./projectViewStore";
import { steppedShare } from "./SplitHandle";
import { markStepsBack } from "./stepBack";
import {
  closeMainPanel,
  useOpenThread,
  useProjectSessions,
  useShowMain,
  useShowProjects,
  useShowSessions,
  useToggleWindowSettings,
} from "./useProjectView";
import {
  holdsWindowModifier,
  MAIN_ROW_KEY,
  registerNextWaitingRow,
  type WindowKey,
  windowKeyOf,
} from "./windowKeys";

/** The right half's list as one stop of T3's F6, and the place its own keys look for. */
export const PROJECT_LIST_AREA = "project-list";

const BORDER_STEP = 0.05;

/** A key that stays pressed goes on only with these; anything else happens once. */
const REPEATING: ReadonlySet<WindowKey | number> = new Set(["narrowMain", "widenMain"]);

/** Another page has keys of its own, so there only these are heard. */
const ON_PAGE: ReadonlySet<WindowKey | number> = new Set([
  "back",
  "nextWaiting",
  "pullRequests",
  "issues",
]);

const inProjectHalf = (selector: string) => [
  ...document.querySelectorAll<HTMLElement>(`[data-workspace-half="project"] ${selector}`),
];

/** The rows of the list on the right, each marked with what it opens. */
const readRows = () => inProjectHalf("[data-right-row]");

const claim = (event: KeyboardEvent) => {
  event.preventDefault();
  event.stopPropagation();
};

/** The half the keyboard is in; null anywhere else, undefined where nothing has it. */
const halfInUse = (): string | null | undefined => {
  const { activeElement, body } = document;
  if (activeElement === null || activeElement === body) return undefined;
  return (
    activeElement.closest<HTMLElement>("[data-workspace-half]")?.dataset["workspaceHalf"] ?? null
  );
};

/** Whether a dialog, a menu or anything else over the halves has the keyboard. */
const isUnderLayer = (): boolean =>
  [...document.querySelectorAll(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR)].some(
    (layer) =>
      !layer.matches("[data-app-modal]") &&
      // One that only shows something, such as an account's limits, takes no keys.
      (!layer.matches('[data-slot="popover-popup"]') || layer.contains(document.activeElement)),
  );

const isCovered = (): boolean => isCommandPaletteOpen() || isModelPickerOpen() || isUnderLayer();

/** What opened under a resting pointer, such as the words of a button. */
const OPEN_ON_HOVER = ["tooltip", "preview-card", "popover"]
  .map((kind) => `[data-slot="${kind}-popup"][data-open]`)
  .join(",");

/** Whether the button in use has its own words or card open, as a row does under the arrow keys. */
const showsItsOwn = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.closest("[data-popup-open]") !== null &&
  // One that a click opened is closed first, by a press of its own.
  document.querySelector('[data-slot="popover-popup"][data-open]') === null;

/**
 * Runs `then` once the press is over, unless something took it, and keeps the press from the
 * system. What opened on hover would take it at the document, but only closes with it, so then the
 * page below the document has the last word. On the button in use the same closes and stops the
 * press right there. A button can stop a press without using it.
 */
function unlessTaken(event: KeyboardEvent, then: () => void): void {
  const last: EventTarget =
    document.querySelector(OPEN_ON_HOVER) === null ? window : document.documentElement;
  const closesHere = showsItsOwn(event.target);
  let taken: boolean | undefined;
  const use = (arrived: Event) => {
    // What the press sets off can press a key of its own, and that one gets here first.
    if (arrived !== event) return;
    taken = event.defaultPrevented;
    event.preventDefault();
  };
  last.addEventListener("keydown", use);
  setTimeout(() => {
    last.removeEventListener("keydown", use);
    if (!(taken ?? (event.defaultPrevented && !closesHere))) then();
  });
}

const isHeard = (event: KeyboardEvent): boolean =>
  holdsWindowModifier(event) && !event.isComposing && event.keyCode !== 229 && !isCovered();

const isMessageField = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('[data-testid="composer-editor"]') !== null;

/** One with nothing in it for Escape to clear, such as the search a page opens with. */
const isEmptyField = (target: EventTarget | null): boolean =>
  (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
  target.value === "";

/** Escape alone, unless it belongs to what has the keyboard or lies over the halves. */
const isFreeEscape = (event: KeyboardEvent): boolean =>
  event.key === "Escape" &&
  windowKeyOf(event) === "back" &&
  !(event.isComposing || event.keyCode === 229) &&
  !(isTerminalFocused() || isBrowserSurfaceFocused()) &&
  !isCovered() &&
  document.querySelector("[data-mcp-app-fullscreen]") === null;

/** Opens the settled sessions of the project's list, or closes them. */
function toggleSettled(): void {
  const [toggle] = inProjectHalf("[data-settled-toggle]");
  toggle?.click();
  // Under a long list they would open out of sight.
  requestAnimationFrame(() => {
    const list = toggle?.closest("ul");
    if (toggle?.ariaExpanded !== "true" || !list) return;
    list.scrollTop += toggle.getBoundingClientRect().top - list.getBoundingClientRect().top;
  });
}

/** Moves through both halves by key, ahead of whatever has the focus, so it draws nothing. */
export function SplitKeys({
  groups,
  project,
  panelShown,
  width,
}: {
  readonly groups: ReadonlyArray<SidebarProjectSnapshot>;
  /** The project on the right, or the one of the session there. */
  readonly project: SidebarProjectSnapshot | null;
  /** A file of the main thread stands on the right. */
  readonly panelShown: boolean;
  /** Both halves together, in pixels; null while there is no border to move. */
  readonly width: number | null;
}) {
  const gt = useGT();
  const router = useRouter();
  const closeModal = useCloseAppModal();
  const leavePage = useNavigateToMainApp();
  const showMain = useShowMain();
  const showProjects = useShowProjects();
  const showSessions = useShowSessions();
  const toggleWindowSettings = useToggleWindowSettings();
  const openThread = useOpenThread();
  const startSession = useNewThreadHandler();
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const sessions = useProjectSessions(project);
  const passedRef = useRef<ReadonlyMap<string, string>>(new Map());

  /** Where the window is going: a key can come before the last one's place is drawn. */
  const readPlace = () => {
    const { pathname } = router.latestLocation;
    const target = resolveThreadRouteTarget(router.getMatchedRoutes(pathname).routeParams);
    const threadKey = target?.kind === "server" ? scopedThreadKey(target.threadRef) : null;
    const onMain =
      threadKey !== null &&
      (threadKey === leftMainKey() || threadKey === useProjectViewStore.getState().mainKey);
    return {
      pathname,
      /** Settings or Usage, over the window. */
      inModal: isAppModalPage(pathname),
      /** Another page, such as Issues, in place of both halves. */
      onPage: target === null && pathname !== "/" && !isAppModalPage(pathname),
      /** The session on the right, or a draft of one. */
      session: onMain ? null : target,
    };
  };

  const readRightKey = (): string | null => {
    const { session } = readPlace();
    return session?.kind === "server" ? scopedThreadKey(session.threadRef) : null;
  };

  /** What one step back does from here; null with nothing further back. */
  const readStepBack = (): (() => unknown) | null => {
    const { inModal, onPage, session } = readPlace();
    if (inModal) return closeModal;
    if (onPage) return leavePage;
    if (panelShown) return closeMainPanel;
    if (session !== null && project !== null) return () => showSessions(project);
    const { settingsShown } = useProjectViewStore.getState();
    return session !== null || project !== null || settingsShown ? showProjects : null;
  };

  const writeInMain = () => requestWorkspaceFocus({ area: "composer", half: "main" });

  const goBack = useStableCallback(() => {
    (readStepBack() ?? writeInMain)();
  });

  /** The project's sessions as its list shows them, or last did; one that came since goes last. */
  const readSessionKeys = (): ReadonlyArray<string> => {
    if (project === null) return [];
    const rows = readRows();
    if (rows.length > 0) return rows.map((row) => row.dataset["rightRow"]!);
    const { projectKey } = project;
    const { listPlace } = useProjectViewStore.getState();
    const left = listPlace?.projectKey === projectKey ? listPlace : null;
    const keys = holdOrder(sessions.map(threadKeyOf), left?.keys ?? null, (key) => key);
    // Looking at a session changes its state, and with it the place it would have now.
    useProjectViewStore.setState({ listPlace: { projectKey, top: left?.top ?? 0, keys } });
    return keys;
  };

  const openSession = (key: string | null | undefined, state?: HistoryState) => {
    const ref = key ? parseScopedThreadKey(key) : null;
    if (ref !== null) openThread(ref, state);
  };

  const openRow = (row: number) => {
    const rows = readRows();
    if (rows.length > 0) rows[row - 1]?.click();
    else openSession(readSessionKeys()[row - 1]);
  };

  const openAdjacent = (direction: "previous" | "next") => {
    const keys = readSessionKeys();
    const openKey = readRightKey();
    const at = openKey === null ? -1 : keys.indexOf(openKey);
    const step = direction === "previous" ? -1 : 1;
    // It ends at either end of the list; from outside of it, it starts there.
    openSession(at < 0 ? keys.at(step === 1 ? 0 : -1) : keys[at + step]);
  };

  /** The next thread that waits for the user, whichever project has it. Only opening it passes it. */
  const readNextWaiting = (hereKey: string | null) => {
    const groupOf = (thread: EnvironmentThreadShell) =>
      groups.find((group) => isInProjectGroup(group, thread));
    const { next, passed } = nextWaiting({
      waiting: openSessions({
        threads: readThreadShells().filter(waitsForUser),
        now: new Date().toISOString(),
        delegatedUnderParent: readDelegatedUnderParent(),
        mainKeys: new Set(),
      }).filter(groupOf),
      hereKey,
      passed: passedRef.current,
    });
    return { next, passed, group: next && groupOf(next) };
  };

  /** Goes on to that thread; false without one. */
  const openNextWaiting = (hereKey: string | null): boolean => {
    const rightKey = readRightKey();
    const { next, passed, group } = readNextWaiting(hereKey);
    passedRef.current = passed;
    if (!next || !group) return false;
    const key = threadKeyOf(next);
    const { mainKey, projectMains } = useProjectViewStore.getState();
    if (key === mainKey) showMain(null);
    else if (key === projectMains[group.projectKey]) showMain(group);
    else {
      keepMainWith(group.projectKey);
      openSession(key, { openedInTurn: true });
      if (key === rightKey) requestWorkspaceFocus({ area: "composer", half: "project" });
    }
    return true;
  };

  const readHereKey = () => (halfInUse() === "main" ? leftMainKey() : readRightKey());

  const goToNextWaiting = () => {
    if (openNextWaiting(readHereKey())) return;
    toastManager.add({
      id: "nothing-waits",
      type: "info",
      title: gt`Nothing else is waiting for you`,
    });
  };

  const readNextWaitingRow = useStableCallback((): string | null => {
    if (isCovered() || readPlace().inModal) return null;
    const { next, group } = readNextWaiting(readHereKey());
    if (!next || !group) return null;
    return threadKeyOf(next) === useProjectViewStore.getState().mainKey
      ? MAIN_ROW_KEY
      : sidebarFolderRowId(group.projectKey);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this window's next stop in the module-level windowKeys registry
  useEffect(() => registerNextWaitingRow(readNextWaitingRow), [readNextWaitingRow]);

  const readWhere = (): string =>
    [readPlace().pathname, leftMainKey(), useProjectViewStore.getState().projectKey].join(" ");

  /** Goes on from a thread just written to, unless the user went somewhere else meanwhile. */
  const planGoOn = useStableCallback((threadRef: ScopedThreadRef) => {
    const key = scopedThreadKey(threadRef);
    const onRight = key === readRightKey();
    if (!onRight && key !== shownMainKey()) return () => {};
    const where = readWhere();
    return () => {
      const half = halfInUse();
      if (readWhere() !== where || (half !== undefined && half !== (onRight ? "project" : "main")))
        return;
      if (!openNextWaiting(key) && onRight) void router.navigate({ to: "/" });
    };
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this window's way on in the module-level advanceToNextThread registry
  useEffect(() => registerAdvanceBesideMain(planGoOn), [planGoOn]);

  const startOn = (place: ReturnType<typeof newSessionPlaces>[number] | undefined) => {
    if (place) void startSession(scopeProjectRef(place.environmentId, place.id));
  };

  const togglePage = (page: "/pull-requests" | "/issues") => {
    if (readPlace().pathname === page) goBack();
    else if (page === "/issues") {
      if (issuesSupported) void router.navigate({ to: page, search: readIssueListPreferences() });
    } else if (pullRequestsSupported)
      void router.navigate({ to: page, search: readPullRequestListPreferences() });
  };

  const moveBorder = (step: number) => {
    if (width === null) return;
    useProjectViewStore.setState(({ mainShare }) => ({
      mainShare: steppedShare(mainShare, step, width),
    }));
  };

  /** The project's own main thread on the left, or the one of all projects. The right half stays. */
  const swapMain = () => {
    const { projectMains, scopeKey } = useProjectViewStore.getState();
    if (project === null || !(project.projectKey in projectMains)) return;
    showMain(scopeKey === project.projectKey ? null : project, project);
  };

  const actions: Record<WindowKey, () => void> = {
    back: goBack,
    nextWaiting: goToNextWaiting,
    toMain: writeInMain,
    toProject: () =>
      requestWorkspaceFocus(
        panelShown
          ? { area: "panel", half: "main" }
          : {
              area: readPlace().session === null ? PROJECT_LIST_AREA : "composer",
              half: "project",
            },
      ),
    previousSession: () => openAdjacent("previous"),
    nextSession: () => openAdjacent("next"),
    projectMain: swapMain,
    newOnOther: () => startOn(project === null ? undefined : newSessionPlaces(project)[1]),
    settled: toggleSettled,
    pullRequests: () => togglePage("/pull-requests"),
    issues: () => togglePage("/issues"),
    windowSettings: toggleWindowSettings,
    narrowMain: () => moveBorder(-BORDER_STEP),
    widenMain: () => moveBorder(BORDER_STEP),
  };

  const press = useStableCallback((event: KeyboardEvent) => {
    const key = windowKeyOf(event);
    if (key === null) return false;
    const { inModal, onPage } = readPlace();
    if ((inModal && key !== "back") || (onPage && !ON_PAGE.has(key))) return false;
    // The user's own shortcut on the same keys goes first. T3 goes on by the sidebar's order.
    const taken = resolveShortcutCommand(event, appAtomRegistry.get(primaryServerKeybindingsAtom));
    if (taken !== null && !(key === "nextWaiting" && taken === "thread.next")) return false;
    claim(event);
    if (event.repeat && !REPEATING.has(key)) return;
    if (typeof key === "number") openRow(key);
    else actions[key]();
  });

  const stepBackUnlessTaken = useStableCallback((event: KeyboardEvent) => {
    const { pathname, inModal, onPage } = readPlace();
    // These leave on Escape by themselves.
    if (inModal || pathname === "/pull-requests") return false;
    // One that stays pressed goes one step, and does nothing where that led.
    if (event.repeat) return claim(event);
    const { target } = event;
    const keeps = isMessageField(target)
      ? readStepBack() === null
      : isEditableFocused(target) && !(onPage && isEmptyField(target));
    if (keeps) return false;
    markStepsBack(event);
    unlessTaken(event, goBack);
    return false;
  });

  const isAway = () => {
    const { inModal, onPage } = readPlace();
    return inModal || onPage;
  };

  const startHere = useStableCallback((event: KeyboardEvent) => {
    if (project === null || isAway()) return false;
    claim(event);
    if (!event.repeat) startOn(newSessionPlaces(project)[0]);
  });

  const goTo = useStableCallback((event: KeyboardEvent, direction: "previous" | "next") => {
    if (project === null || isAway()) return false;
    claim(event);
    if (!event.repeat) openAdjacent(direction);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the window's keys come from outside React
  useEffect(
    () =>
      registerCommands(
        {
          "chat.new": startHere,
          "thread.previous": (event) => goTo(event, "previous"),
          "thread.next": (event) => goTo(event, "next"),
          // On a row of the list it means that row's session, else the one that is open.
          "thread.settle": (event) => {
            const at = event.target instanceof Element ? event.target : null;
            if (!at?.closest(`[data-workspace-area="${PROJECT_LIST_AREA}"]`)) return false;
            claim(event);
            if (event.repeat) return;
            at.closest("li")?.querySelector<HTMLElement>(":scope > [data-settle] button")?.click();
          },
        },
        { capture: true, when: isHeard, onKeyDown: press },
      ),
    [goTo, press, startHere],
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the window's keys come from outside React
  useEffect(
    () =>
      registerCommands({}, { capture: true, when: isFreeEscape, onKeyDown: stepBackUnlessTaken }),
    [stepBackUnlessTaken],
  );
  return null;
}
