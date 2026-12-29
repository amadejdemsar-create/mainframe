import { useAtomValue } from "@effect/atom-react";
import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isPickableProjectMember,
  pickableProjectGroups,
} from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { part, plural, T, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  NetworkIcon,
  PaletteIcon,
  TriangleAlertIcon,
  PlusIcon,
  Undo2Icon,
} from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import { contextMenuSourceOf } from "../../contextMenuSource";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useThreadActionMenu } from "../../hooks/useThreadActionMenu";
import {
  effectiveShortcutsForCommand,
  formatShortcutLabel,
  shortcutLabelForCommand,
} from "../../keybindings";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useQuietThreadShell } from "../../state/entities";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { textDirection } from "../../textDirection";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { JumpHintBadge } from "../sidebar/SidebarThreadRow";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarInset } from "../ui/sidebar";
import { HostRings } from "./HostRings";
import { MachineMark, useMachine } from "./MachineMark";
import { Hero, ProjectLogo } from "./PaneHero";
import { OverviewHours, ProjectOverviewRow } from "./ProjectOverview";
import { keepTypingInMain } from "./ProjectPreview";
import {
  canSettle,
  isInProjectGroup,
  newSessionPlaces,
  sessionStateOf,
  workspaceRootOf,
} from "./projectView.logic";
import { toggleSettledShown, useProjectViewStore, useShownMainKey } from "./projectViewStore";
import { SessionOverviewRow } from "./SessionOverview";
import { SessionLine, SessionNumbers, StatusDot } from "./SessionStatus";
import { PROJECT_LIST_AREA } from "./SplitKeys";
import { useProjectColors } from "./useProjectColors";
import {
  closeMainPanel,
  type Place,
  useListPlace,
  useOpenThread,
  useProjectMainRef,
  useProjectMainThreads,
  useProjectSessions,
  useSessionRows,
  useShowMain,
  useShowProjects,
  useShowSessions,
  useToggleWindowSettings,
} from "./useProjectView";
import { useRowHints, windowKeyLabel, withShortcut } from "./windowKeys";
import { useWindowFit } from "./useWindowFit";
import { AddProject, WindowSettings } from "./WindowSettings";

const ROW =
  "flex min-h-11 w-full cursor-pointer items-start gap-3.5 rounded-(--control-radius) px-3 py-3 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
/** A row's sign, as wide as the ones of the sessions over it, so all names stand in one column. */
const SIGN = "flex h-6 w-8 shrink-0 items-center justify-center";

/** From the top of a project's list to its end. */
const PLACES: ReadonlyArray<Place> = ["open", "shelf", "new"];

/**
 * The right half with no session open: all projects, one with its own main thread and sessions, or
 * the window's own settings.
 */
export function ProjectPane({
  groups,
  group,
  background,
}: {
  readonly groups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly group: SidebarProjectSnapshot | null;
  readonly background: boolean;
}) {
  const colors = useProjectColors(groups);
  const settingsShown = useProjectViewStore((state) => state.settingsShown);
  return (
    <SidebarInset
      data-testid="project-pane"
      className="h-svh min-h-0 overflow-hidden md:h-dvh"
      inert={background}
    >
      <div className="pv-overview flex min-h-0 flex-1 flex-col">
        {group !== null ? (
          <SessionList key={group.projectKey} group={group} color={colors.get(group.projectKey)} />
        ) : settingsShown ? (
          <WindowSettings groups={groups} />
        ) : (
          <ProjectList groups={groups} colors={colors} />
        )}
        <HostRings />
      </div>
    </SidebarInset>
  );
}

/**
 * All projects, in the sidebar's order, and what each did in the last hours. One opens here, beside
 * the main thread they are run from.
 */
function ProjectList({
  groups,
  colors,
}: {
  readonly groups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly colors: ReadonlyMap<string, ProjectIconColor>;
}) {
  const gt = useGT();
  const sessions = useProjectSessions(null);
  const mains = useProjectMainThreads();
  const showSessions = useShowSessions();
  const hintOf = useRowHints();
  const rows = [...pickableProjectGroups(groups), ...groups.filter(({ archived }) => archived)]
    .map((group) => ({
      group,
      sessions: sessions.filter((thread) => isInProjectGroup(group, thread)),
      mains: mains.filter((thread) => isInProjectGroup(group, thread)),
    }))
    .filter((row) => row.sessions.length > 0 || !(row.group.isScratch || row.group.archived));
  return (
    <>
      <Hero
        title={gt`All projects`}
        action={<SettingsButton />}
        counts={<SessionNumbers threads={[...mains, ...sessions]} />}
      />
      <WindowFitNotice />
      <ListArea label={gt`All projects`}>
        {rows.length === 0 ? null : <OverviewHours />}
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {rows.length === 0 ? (
            <li>
              <AddProject />
              <p className="px-3 ps-14 text-sm text-pretty text-muted-foreground">
                <T>A project is a folder your agents work in. What they do in it shows up here.</T>
              </p>
            </li>
          ) : null}
          {rows.map(({ group, sessions, mains }, index) => (
            <li key={group.projectKey}>
              <ProjectOverviewRow
                group={group}
                color={colors.get(group.projectKey)}
                threads={[...mains, ...sessions]}
                logo={<ProjectLogo group={group} className="mt-1.75 size-8" />}
                end={
                  <span className="mt-5 ml-auto">
                    <ProjectRowEnd hint={hintOf(index + 1)} />
                  </span>
                }
                onOpen={(event) => {
                  showSessions(group);
                  keepTypingInMain(event);
                }}
              />
            </li>
          ))}
        </ul>
      </ListArea>
    </>
  );
}

/** Stands there from the start, so nothing in the list moves. */
function WindowFitNotice() {
  const fit = useWindowFit();
  const openSettings = useToggleWindowSettings();
  const gt = useGT();
  if (fit === null) return null;
  const { madeFor, runsIn, isBehind } = fit;
  return (
    <button type="button" data-testid="window-fit" className="pv-notice" onClick={openSettings}>
      <TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">
        {isBehind
          ? gt`Your T3 Code is now ${{ runsIn }}, this window was made for ${{ madeFor }}. Get the newest window.`
          : gt`This window was made for T3 Code ${{ madeFor }}, yours is ${{ runsIn }}. Update T3 Code.`}
      </span>
      <ChevronRightIcon aria-hidden className="size-4 shrink-0" />
    </button>
  );
}

/** The way to the window's own settings; back leads the same key, or the one for back. */
function SettingsButton() {
  const gt = useGT();
  const toggleSettings = useToggleWindowSettings();
  const label = gt`Names, logos and colours`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-sm"
          variant="media-navigation"
          aria-label={label}
          className="relative top-auto translate-y-0"
          onClick={toggleSettings}
        />
      }
      label={withShortcut(label, windowKeyLabel("windowSettings"))}
      side="bottom"
    >
      <PaletteIcon aria-hidden />
    </SharedTooltipTrigger>
  );
}

/** The key of a row stands over its arrow and the gap before it, so nothing in the row moves. */
function ProjectRowEnd({ hint }: { readonly hint: string | null }) {
  return (
    <span aria-hidden className="flex size-4 shrink-0 items-center justify-end *:shrink-0">
      {hint === null ? (
        <ChevronRightIcon className="size-4 text-icon-muted" />
      ) : (
        <JumpHintBadge label={hint} />
      )}
    </span>
  );
}

/** A list the arrow keys go through. */
function ListArea({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("li > button")];
    const item = event.target instanceof Element ? event.target.closest("li") : null;
    const at = rows.findIndex((row) => row.parentElement === item);
    const next = {
      ArrowDown: at + 1,
      ArrowUp: at - 1,
      Home: 0,
      End: rows.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus();
  };
  return (
    <div
      {...workspaceAreaProps(PROJECT_LIST_AREA, 1, label)}
      className="flex min-h-0 flex-1 flex-col outline-none"
      onKeyDown={handleKeyDown}
    >
      {children}
    </div>
  );
}

function SessionList({
  group,
  color,
}: {
  readonly group: SidebarProjectSnapshot;
  readonly color: ProjectIconColor | undefined;
}) {
  const showProjects = useShowProjects();
  const mainRef = useProjectMainRef(group);
  const main = useQuietThreadShell(mainRef);
  const { open, settled, rows, isHeld, hold, releaseLeft } = useSessionRows(group);
  const shown = PLACES.flatMap((place) => rows.filter((row) => row.place === place));
  const listRef = useRef<HTMLUListElement>(null);
  useListPlace(
    listRef,
    group.projectKey,
    settled.incomplete,
    shown.filter((row) => row.place !== "shelf").map(({ key }) => key),
  );
  const isCardOpen = useProjectViewStore(({ cardKey }) => cardKey !== null);
  const letGo = useEffectEvent(() => releaseLeft(listRef.current));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a card is outside of the list, which cannot hear the pointer leave it
  useEffect(() => {
    if (!isCardOpen) letGo();
  }, [isCardOpen]);
  const hintOf = useRowHints();
  const rowsIn = (place: Place) =>
    shown.map(({ key, thread, place: at }, index) =>
      at === place ? (
        <SessionRow
          key={key}
          thread={thread}
          group={group}
          color={color}
          projectCwd={workspaceRootOf(group, thread)}
          place={place}
          isFirst={index === 0}
          hint={hintOf(index + 1)}
        />
      ) : null,
    );
  const shelfUsed = shown.some((row) => row.place === "shelf");
  return (
    <>
      <Hero
        color={color}
        onBack={showProjects}
        logo={<ProjectLogo group={group} className="size-8" />}
        title={group.displayName}
        counts={<SessionNumbers threads={main === null ? open : [main, ...open]} />}
      />
      <ListArea label={group.displayName}>
        <ul className="@container/sessions px-2 pt-2">
          <NewSessionRow group={group} />
        </ul>
        <div className="pv-sessions flex min-h-0 flex-1 flex-col">
          <OverviewHours />
          <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" {...hold}>
            {mainRef === null ? null : (
              <ProjectMainRow group={group} color={color} threadRef={mainRef} />
            )}
            {rowsIn("open")}
            {settled.count === 0 && !shelfUsed ? null : (
              <SettledShelf
                count={settled.count}
                shown={settled.listed}
                isHeld={isHeld}
                keyShown={hintOf(1) !== null}
                onToggle={() => toggleSettledShown(group.projectKey)}
              >
                {rowsIn("shelf")}
                {settled.listed && settled.more > 0 ? <MoreSettledRow {...settled} /> : null}
              </SettledShelf>
            )}
            {rowsIn("new")}
          </ul>
        </div>
      </ListArea>
    </>
  );
}

/** The settled sessions stay behind this row until it is clicked. */
function SettledShelf({
  count,
  shown,
  isHeld,
  keyShown,
  onToggle,
  children,
}: {
  readonly count: number;
  readonly shown: boolean;
  /** The pointer or the keyboard is in the list. */
  readonly isHeld: boolean;
  /** Names its key while the rows name theirs, not only under the pointer. */
  readonly keyShown: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const rowsRef = useRef<HTMLUListElement>(null);
  // Without the closed rows' height, a list scrolled to its end would move this row off the pointer;
  // so would opened ones that have yet to load.
  const [keptHeight, setKeptHeight] = useState(0);
  if (!isHeld && keptHeight !== 0) setKeptHeight(0);
  return (
    <li>
      <button
        type="button"
        aria-expanded={shown}
        data-settled-toggle
        className={cn(ROW, "group/settled text-muted-foreground")}
        onClick={(event) => {
          if (shown) setKeptHeight(rowsRef.current?.offsetHeight ?? 0);
          onToggle();
          keepTypingInMain(event.nativeEvent);
        }}
      >
        <span aria-hidden className={SIGN}>
          <ChevronRightIcon className={cn("size-4 transition-transform", shown && "rotate-90")} />
        </span>
        <span className="flex items-baseline gap-2.5 text-base font-medium">
          {gt({ context: "sidebar section" })`Settled`}
          <span className="text-sm font-normal tabular-nums">{count}</span>
        </span>
        <span
          className={cn(
            "ml-auto",
            !keyShown &&
              "opacity-0 group-focus-visible/settled:opacity-100 group-any-hover/settled:opacity-100",
          )}
        >
          <RowKey label={windowKeyLabel("settled")} />
        </span>
      </button>
      <ul ref={rowsRef} style={{ minHeight: keptHeight }}>
        {children}
      </ul>
    </li>
  );
}

function MoreSettledRow({
  more,
  loading,
  failed,
  showMore,
}: Pick<ReturnType<typeof useSessionRows>["settled"], "more" | "loading" | "failed" | "showMore">) {
  const gt = useGT();
  return (
    <li>
      <button
        type="button"
        aria-disabled={loading}
        className={cn(ROW, "text-sm text-muted-foreground")}
        onClick={(event) => {
          showMore();
          keepTypingInMain(event.nativeEvent);
        }}
      >
        <span aria-hidden className={SIGN}>
          <ChevronDownIcon className="size-4" />
        </span>
        {loading
          ? gt`Loading`
          : failed
            ? gt`Could not load older threads. Retry`
            : gt`${plural(
                { count: more },
                {
                  one: part`Show ${{ count: more }} more`,
                  other: part`Show ${{ count: more }} more`,
                },
              )}`}
      </button>
    </li>
  );
}

/** The project's own main thread. It opens on the left, where the user goes on writing. */
function ProjectMainRow({
  group,
  color,
  threadRef,
}: {
  readonly group: SidebarProjectSnapshot;
  readonly color: ProjectIconColor | undefined;
  readonly threadRef: ScopedThreadRef;
}) {
  const thread = useQuietThreadShell(threadRef);
  const shown = useShownMainKey() === scopedThreadKey(threadRef);
  const showMain = useShowMain();
  const row = {
    "data-testid": "project-main-row",
    "aria-current": shown || undefined,
    onClick: () => showMain(group),
  };
  const mark = <NetworkIcon aria-hidden className="mt-0.75 size-4 shrink-0" />;
  return (
    <li className="relative">
      {thread === null ? (
        // As high as with the thread, until its machine lists it.
        <button type="button" {...row} className="pv pv-row pv-session">
          <span className="pv-glyph pv-tile" />
          <span className="flex gap-2.5 text-base leading-5.5 font-semibold">
            {mark}
            <T>Main</T>
          </span>
        </button>
      ) : (
        <SessionOverviewRow {...row} thread={thread} group={group} color={color} mark={mark} />
      )}
      <span className="pointer-events-none absolute top-1.5 right-3">
        <RowKey label={windowKeyLabel("projectMain")} />
      </span>
    </li>
  );
}

/** Starts a session in this project: on the machine picked beside it, else where T3 would. */
function NewSessionRow({ group }: { readonly group: SidebarProjectSnapshot }) {
  const handleNewThread = useNewThreadHandler();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  // The first one set is the short one; T3 itself names the last.
  const shortcut = effectiveShortcutsForCommand(keybindings, "chat.new").at(-1);
  const newKey = shortcut === undefined ? null : formatShortcutLabel(shortcut);
  const startIn = (project: Pick<SidebarProjectSnapshot, "environmentId" | "id"> | undefined) => {
    if (project) void handleNewThread(scopeProjectRef(project.environmentId, project.id));
  };
  const places = group.memberProjects.filter(isPickableProjectMember);
  const [first, second] = newSessionPlaces(group);
  return (
    <li className="relative">
      <button
        type="button"
        className={cn(
          ROW,
          places.length > 1 ? "pr-32 @sm/sessions:pr-56 @md/sessions:pr-72" : "pr-13",
        )}
        onClick={() => startIn(first)}
      >
        <span aria-hidden className={SIGN}>
          <PlusIcon className="size-4 text-muted-foreground" />
        </span>
        <span className="min-w-0 flex-1 truncate text-base font-medium">
          <T>New session</T>
        </span>
        {places.length === 1 ? (
          <MachineMark environmentId={places[0]!.environmentId} className="h-6 w-18 text-sm" />
        ) : null}
      </button>
      {places.length > 1 ? (
        // Server stands over the machine marks of the sessions below.
        <span className="pointer-events-none absolute inset-y-0 right-12 flex items-center gap-2 *:pointer-events-auto">
          {places.map((place) => (
            <NewSessionOnButton
              key={`${place.environmentId}:${place.id}`}
              environmentId={place.environmentId}
              shortcut={
                place === first ? newKey : place === second ? windowKeyLabel("newOnOther") : null
              }
              onClick={() => startIn(place)}
            />
          ))}
        </span>
      ) : (
        <span className="pointer-events-none absolute top-3 right-3">
          <RowKey label={newKey} />
        </span>
      )}
    </li>
  );
}

/** A key printed at the end of a row, on the row's first line. */
function RowKey({ label }: { readonly label: string | null }) {
  return (
    <kbd aria-hidden className="flex h-6 items-center font-sans text-xs text-muted-foreground">
      {label}
    </kbd>
  );
}

function NewSessionOnButton({
  environmentId,
  shortcut,
  onClick,
}: {
  readonly environmentId: EnvironmentId;
  readonly shortcut: string | null;
  readonly onClick: () => void;
}) {
  const gt = useGT();
  const machine = useMachine(environmentId);
  const label = gt`New session on ${{ machine: machine.name }}`;
  return (
    <SharedTooltipTrigger
      render={<Button size="sm" variant="outline" aria-label={label} onClick={onClick} />}
      label={withShortcut(label, shortcut)}
      side="bottom"
    >
      <EnvironmentMachineIcon aria-hidden kind={machine.kind} />
      <span className="hidden @sm/sessions:block">{machine.name}</span>
      {shortcut === null ? null : (
        <kbd className="hidden font-sans text-xs text-muted-foreground @md/sessions:block">
          {shortcut}
        </kbd>
      )}
    </SharedTooltipTrigger>
  );
}

function SessionRow({
  thread,
  group,
  color,
  projectCwd,
  place,
  isFirst,
  hint,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly group: SidebarProjectSnapshot;
  readonly color: ProjectIconColor | undefined;
  readonly projectCwd: string;
  readonly place: Place;
  readonly isFirst: boolean;
  readonly hint: string | null;
}) {
  const gt = useGT();
  const openThread = useOpenThread();
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const { openMenu, readMenu } = useThreadActionMenu({
    threadRef,
    projectCwd,
    canShareWithGuest: false,
  });
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const settled = thread.settledOverride === "settled";
  const state = sessionStateOf(thread);
  const action = settled ? gt`Un-settle thread` : gt`Settle thread`;
  const row = {
    "data-right-row": scopedThreadKey(threadRef),
    "data-workspace-focus-default": isFirst || undefined,
    onClick: () => openThread(threadRef),
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      event.preventDefault();
      openMenu({ x: event.clientX, y: event.clientY }, contextMenuSourceOf(event));
    },
  };
  // One that was settled, or taken back, keeps its place while the list is in use, and says so.
  const note =
    settled === (place === "shelf")
      ? null
      : settled
        ? gt({ context: "session state" })`Settled`
        : gt({ context: "session state" })`Un-settled`;
  return (
    <li className="group relative">
      {place === "shelf" ? (
        <button type="button" {...row} className={cn(ROW, "peer pr-13")}>
          <span className={SIGN}>
            <StatusDot state={state} />
          </span>
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                "line-clamp-4 text-base font-medium wrap-break-word",
                settled && "text-muted-foreground",
              )}
              dir={textDirection(thread.title)}
            >
              {thread.title}
            </span>
            {/* One line, so that no state's name moves the rows below. */}
            <span className="mt-0.5 block truncate text-sm text-muted-foreground">
              {note ?? <SessionLine thread={thread} />}
            </span>
          </span>
          <MachineMark environmentId={thread.environmentId} className="h-6 w-18 text-sm" />
        </button>
      ) : (
        <SessionOverviewRow
          {...row}
          className="peer"
          thread={thread}
          group={group}
          color={color}
          note={note}
        />
      )}
      {settled || canSettle(state) ? (
        <div
          data-settle
          className={cn(
            "absolute right-3 opacity-0",
            place === "shelf" ? "top-2.5" : "top-1",
            hint === null &&
              "peer-focus-visible:opacity-100 focus-within:opacity-100 group-any-hover:opacity-100",
          )}
        >
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={action}
                onClick={(event) => {
                  // The second half of a double click would undo the first.
                  if (event.detail > 1) return;
                  void readMenu()?.run(settled ? "unsettle" : "settle");
                }}
              />
            }
            label={withShortcut(action, shortcutLabelForCommand(keybindings, "thread.settle"))}
            side="left"
          >
            {settled ? <Undo2Icon aria-hidden /> : <CheckIcon aria-hidden />}
          </SharedTooltipTrigger>
        </div>
      ) : null}
      {hint === null ? null : (
        <span
          className={cn(
            "pointer-events-none absolute right-3 flex h-6 items-center",
            place === "shelf" ? "top-3" : "top-1.5",
          )}
        >
          <JumpHintBadge label={hint} />
        </span>
      )}
    </li>
  );
}

/** The way from an open session to its project's sessions; the session's header shows it first. */
export function BackToSessions({ group }: { readonly group: SidebarProjectSnapshot | null }) {
  const gt = useGT();
  const showSessions = useShowSessions();
  const showProjects = useShowProjects();
  return (
    <BackButton
      group={group}
      label={
        group === null
          ? gt`Back to all projects`
          : gt`Back to sessions in ${{ project: group.displayName }}`
      }
      className="-mx-2"
      onClick={() => (group === null ? showProjects() : showSessions(group))}
    />
  );
}

/** The way from a file of the main thread to what it covers; its tab row shows it first. */
export function BackToProject({ group }: { readonly group: SidebarProjectSnapshot | null }) {
  const gt = useGT();
  return (
    <BackButton
      group={group}
      label={
        group === null ? gt`Back to all projects` : gt`Back to ${{ project: group.displayName }}`
      }
      className="ml-1"
      onClick={closeMainPanel}
    />
  );
}

/** Stands at the same place over a session and over a file; only a wide header adds the name. */
function BackButton({
  group,
  label,
  className,
  onClick,
}: {
  /** What it goes back to; null for all projects. */
  readonly group: SidebarProjectSnapshot | null;
  readonly label: string;
  /** Sets the arrow where the one over the project's own sessions stands. */
  readonly className: string;
  readonly onClick: () => void;
}) {
  const gt = useGT();
  const name = group === null ? gt`All projects` : group.displayName;
  return (
    <>
      <SharedTooltipTrigger
        render={
          <Button
            size="sm"
            variant="ghost-muted"
            aria-label={label}
            className={className}
            onClick={onClick}
          />
        }
        label={withShortcut(label, windowKeyLabel("back"))}
        side="bottom"
      >
        <ArrowLeftIcon aria-hidden />
        {group === null ? null : <ProjectLogo group={group} className="size-4" />}
        <span className="hidden max-w-44 truncate @sm/chat-header:block" dir={textDirection(name)}>
          {name}
        </span>
        <kbd className="hidden font-sans text-xs opacity-70 @xl/chat-header:block">
          {windowKeyLabel("back")}
        </kbd>
      </SharedTooltipTrigger>
      <span aria-hidden className="hidden text-sm text-icon-muted @sm/chat-header:block">
        /
      </span>
    </>
  );
}
