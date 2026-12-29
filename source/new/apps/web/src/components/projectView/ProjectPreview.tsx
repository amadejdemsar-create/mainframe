import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import { T, useGT } from "gt-react";
import { type ComponentProps, type PointerEvent, useEffect, useRef, useState } from "react";

import { cn } from "../../lib/utils";
import { requestWorkspaceFocus } from "../../lib/workspaceFocus";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useQuietThreadShell } from "../../state/entities";
import { textDirection } from "../../textDirection";
import { ProjectFavicon } from "../ProjectFavicon";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "../ui/preview-card";
import { SmallPath } from "./GoalPath";
import { MachineMark } from "./MachineMark";
import { pointerMovedSince, watchPointer } from "./pointerRest";
import {
  holdOrder,
  isFinished,
  type SessionState,
  sessionStateOf,
  threadKeyOf,
} from "./projectView.logic";
import { keepMainWith, useProjectViewStore, useShownMainKey } from "./projectViewStore";
import { useSessionRoute } from "./sessionHistory";
import { SESSION_PREVIEW_SIZE, SessionPreview } from "./SessionPreview";
import { RowEnd, SessionLine, SessionMarks, StatusDot } from "./SessionStatus";
import {
  useOpenProject,
  useOpenThread,
  useProjectMainRef,
  useProjectSessions,
  useShowMain,
} from "./useProjectView";

const SHOWN_SESSIONS = 6;
const NARROWEST_SESSION_PREVIEW = 300;
/** How long the pointer rests on a session before its card opens and its messages load. */
const REST_MS = 150;
/** Long enough to reach a card across the rows between, and for another row to take over only then. */
export const CARD_DELAYS = { delay: 300, closeDelay: 300 };
const WINDOW_MARGIN = 8;
/** Between a row and its card. */
const CARD_GAP = 10;
const ROW =
  "flex w-full cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

type Side = "left" | "right";

function showCard(cardKey: string, open: boolean): void {
  useProjectViewStore.setState((state) =>
    open ? { cardKey } : state.cardKey === cardKey ? { cardKey: null } : state,
  );
}

/**
 * Whether a row's card is open. One the pointer opens takes over from one the keyboard did; after a
 * click it waits for the pointer to come back. A list that comes up under a resting pointer opens
 * none until that moves.
 */
export function useCardOpen(cardKey: string) {
  const open = useProjectViewStore((state) => state.cardKey === cardKey);
  const [clicked, setClicked] = useState(false);
  const [shownAt] = useState(() => performance.now());
  const [rests, setRests] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only the window hears every move of the pointer
  useEffect(watchPointer, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a row that goes away with its card open must not come back with it
  useEffect(() => () => showCard(cardKey, false), [cardKey]);
  return {
    open,
    onOpenChange: (next: boolean, { reason }: { readonly reason: string }) => {
      const isAsked = reason !== "trigger-hover" || pointerMovedSince(shownAt);
      if (next) setRests(!isAsked);
      showCard(cardKey, next && !clicked && isAsked);
    },
    onPointerMove: ({ currentTarget }: PointerEvent<HTMLElement>) => {
      if (!rests || !pointerMovedSince(shownAt)) return;
      setRests(false);
      // Base UI counts how long it rests only from when it comes in.
      currentTarget.dispatchEvent(new MouseEvent("mouseenter"));
    },
    onPointerEnter: () => setClicked(false),
    close: () => {
      showCard(cardKey, false);
      setClicked(true);
    },
  };
}

/**
 * A project's row in the sidebar. Resting on it shows what its sessions are doing, and resting on
 * one of those shows that one beside them.
 */
export function ProjectFolderButton({
  group,
  jumpLabel,
  className,
  children,
  onClick,
  ...props
}: ComponentProps<"button"> & {
  readonly group: SidebarProjectSnapshot;
  readonly jumpLabel: string | null;
}) {
  const card = useCardOpen(`menu:${group.projectKey}`);
  const sessionsShown = useProjectViewStore(
    ({ projectKey, projectShown }) => projectShown && projectKey === group.projectKey,
  );
  const ownMainKey = useProjectViewStore((state) => state.projectMains[group.projectKey]);
  const mainShown = useShownMainKey() === ownMainKey && ownMainKey !== undefined;
  const shown = mainShown || sessionsShown;
  return (
    <PreviewCard open={card.open} onOpenChange={card.onOpenChange}>
      <PreviewCardTrigger
        {...CARD_DELAYS}
        render={
          <button
            type="button"
            {...props}
            aria-current={shown || undefined}
            className={cn(className, shown && "bg-sidebar-row-active hover:bg-sidebar-row-active")}
            onPointerEnter={card.onPointerEnter}
            onPointerMove={card.onPointerMove}
            onClick={(event) => {
              card.close();
              onClick?.(event);
              keepTypingInMain(event.nativeEvent);
            }}
          >
            {children}
            <ProjectMarks group={group} />
            <RowEnd jumpLabel={jumpLabel} />
          </button>
        }
      />
      <ProjectCard group={group} side="right" pointedKey={null} onLeave={card.close} />
    </PreviewCard>
  );
}

/** T3 drops what is typed while a button has the focus, so a click in the menu gives it back. */
export function keepTypingInMain(event: MouseEvent): void {
  if (useProjectViewStore.getState().mainKey === null) return;
  // The keyboard and scripts click without a pointer, and a touch would raise the screen keyboard.
  if (event instanceof window.PointerEvent && event.pointerType === "mouse")
    requestWorkspaceFocus({ area: "composer", half: "main" });
}

function ProjectMarks({ group }: { readonly group: SidebarProjectSnapshot }) {
  const main = useQuietThreadShell(useProjectMainRef(group));
  const sessions = useProjectSessions(group);
  return <SessionMarks threads={main === null ? sessions : [main, ...sessions]} />;
}

interface ProjectCardProps {
  readonly group: SidebarProjectSnapshot;
  /** Where it opens, and where a session's card opens beside it. */
  readonly side: Side;
  /** The session the pointer is on outside of the card, by thread key. */
  readonly pointedKey: string | null;
  readonly onLeave: () => void;
}

/** What a project's row opens: its sessions, and one of them up close. */
export function ProjectCard(props: ProjectCardProps) {
  return (
    <PreviewCardPopup side={props.side} sideOffset={CARD_GAP} className="w-80">
      <div className="pv">
        <ProjectPreview {...props} />
      </div>
    </PreviewCardPopup>
  );
}

/** How wide a session's card can be left of its row; null where it has no room. */
export function roomLeftOf(row: Element): number | null {
  const room = row.getBoundingClientRect().left - CARD_GAP - WINDOW_MARGIN;
  return room < NARROWEST_SESSION_PREVIEW ? null : Math.min(room, SESSION_PREVIEW_SIZE.width);
}

/** What a session's own row opens: that session up close. */
export function SessionCard({
  thread,
  group,
  width,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly group: SidebarProjectSnapshot;
  readonly width: number;
}) {
  return (
    <PreviewCardPopup side="left" sideOffset={CARD_GAP}>
      <SessionPreview
        thread={thread}
        group={group}
        width={width}
        height={Math.min(window.innerHeight - 2 * WINDOW_MARGIN, SESSION_PREVIEW_SIZE.height)}
        isFramed
      />
    </PreviewCardPopup>
  );
}

/** Where a session's card has room beside the project's, at one height for all its sessions. */
function roomBeside(card: Element | null, side: Side) {
  // The card itself still grows into place as it opens; what holds it has its size at once.
  const popup = card?.closest('[data-slot="preview-card-positioner"]')?.getBoundingClientRect();
  if (!popup) return null;
  const room =
    (side === "right" ? window.innerWidth - popup.right : popup.left) - 2 * WINDOW_MARGIN;
  if (room < NARROWEST_SESSION_PREVIEW) return null;
  const height = Math.min(window.innerHeight - 2 * WINDOW_MARGIN, SESSION_PREVIEW_SIZE.height);
  const lowest = window.innerHeight - WINDOW_MARGIN - height;
  return {
    top: Math.min(0, lowest - popup.top),
    width: Math.min(room, SESSION_PREVIEW_SIZE.width),
    height,
  };
}

/** Which session a card opens on. One that failed stays so until it is settled, so work comes first. */
const WORTH_A_LOOK: ReadonlyArray<SessionState> = [
  "needs",
  "working",
  "limited",
  "failed",
  "waiting",
  "offline",
  "unread",
];

const firstWorthALook = (threads: ReadonlyArray<EnvironmentThreadShell>) =>
  WORTH_A_LOOK.flatMap((state) => threads.filter((thread) => sessionStateOf(thread) === state))[0];

function ProjectPreview({ group, side, pointedKey, onLeave }: ProjectCardProps) {
  const gt = useGT();
  const main = useQuietThreadShell(useProjectMainRef(group));
  const sessions = useProjectSessions(group);
  // Rows keep their places for as long as the card is open.
  const [order] = useState(() => sessions.map(threadKeyOf));
  const [restedKey, setRestedKey] = useState(pointedKey);
  const [beside, setBeside] = useState<
    ({ key: string } & NonNullable<ReturnType<typeof roomBeside>>) | null
  >(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const threads = main === null ? sessions : [main, ...sessions];
  // Without a move of the hand, the one at work shows itself.
  const [startKey] = useState(() => {
    const first = firstWorthALook(threads);
    return first === undefined ? null : threadKeyOf(first);
  });
  // On its way into the card the pointer leaves the row, and the session it came from stays.
  const [lastPointed, setLastPointed] = useState(pointedKey);
  if (lastPointed !== pointedKey) {
    setLastPointed(pointedKey);
    if (pointedKey !== null) setRestedKey(pointedKey);
  }
  const wantedKey = restedKey ?? startKey;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a session's card waits until the pointer rests, and where it has room is measured then
  useEffect(() => {
    const timer = setTimeout(() => {
      const room = wantedKey === null ? null : roomBeside(cardRef.current, side);
      setBeside(room && wantedKey !== null ? { key: wantedKey, ...room } : null);
    }, REST_MS);
    return () => clearTimeout(timer);
  }, [side, wantedKey]);
  const shown = threads.find((thread) => threadKeyOf(thread) === beside?.key);
  const openThread = useOpenThread();
  const openProject = useOpenProject();
  const showMain = useShowMain();
  const total = threads.length;
  const states = threads.map(sessionStateOf).toReversed();
  const finished = states.filter(isFinished);
  // Finished ones side by side, so the bar fills from its start.
  const segments = [...finished, ...states.filter((state) => !isFinished(state))];
  // One more takes no more room than the button for it.
  const more = sessions.length > SHOWN_SESSIONS + 1;
  const listed = holdOrder(sessions, order, threadKeyOf).slice(
    0,
    more ? SHOWN_SESSIONS : undefined,
  );
  const rowProps = (thread: EnvironmentThreadShell) => ({
    thread,
    shown: thread === shown,
    onPointerEnter: () => setRestedKey(threadKeyOf(thread)),
    onFocus: () => setRestedKey(threadKeyOf(thread)),
  });
  return (
    <>
      <div
        ref={cardRef}
        data-testid="project-preview"
        className="max-h-(--available-height) overflow-y-auto rounded-lg bg-popover p-2"
      >
        <div className="flex items-center gap-2.5 px-2 pt-1">
          <ProjectFavicon
            project={group}
            fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
            className="size-5"
          />
          <span
            className="min-w-0 flex-1 truncate text-base font-semibold"
            dir={textDirection(group.displayName)}
          >
            {group.displayName}
          </span>
          <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
            {total === 0
              ? gt`No open sessions`
              : gt`${{ finished: finished.length }} of ${{ total }} done`}
          </span>
        </div>
        {total === 0 ? null : (
          <div aria-hidden className="flex gap-0.75 px-2 pt-2.5 pb-2">
            {segments.map((state, index) => (
              <span
                // oxlint-disable-next-line react/no-array-index-key -- a segment is only its place and colour
                key={index}
                className="pv-segment pv-state"
                data-state={state}
              />
            ))}
          </div>
        )}
        <ul>
          {main === null ? null : (
            <PreviewRow
              {...rowProps(main)}
              onClick={() => {
                onLeave();
                showMain(group);
              }}
            />
          )}
          {listed.map((thread) => (
            <PreviewRow
              key={threadKeyOf(thread)}
              {...rowProps(thread)}
              onClick={() => {
                onLeave();
                keepMainWith(group.projectKey);
                openThread(scopeThreadRef(thread.environmentId, thread.id));
              }}
            />
          ))}
        </ul>
        {more ? (
          <button
            type="button"
            className={cn(ROW, "pl-7 text-sm text-muted-foreground")}
            onClick={() => {
              onLeave();
              openProject(group);
            }}
          >
            <T>Show all sessions</T>
          </button>
        ) : null}
      </div>
      {shown === undefined || beside === null ? null : (
        <div
          className={cn("absolute", side === "right" ? "left-full pl-2" : "right-full pr-2")}
          style={{ top: beside.top }}
        >
          <SessionPreview
            key={threadKeyOf(shown)}
            thread={shown}
            group={group}
            width={beside.width}
            height={beside.height}
          />
        </div>
      )}
    </>
  );
}

function PreviewRow({
  thread,
  shown,
  ...props
}: Pick<ComponentProps<"button">, "onPointerEnter" | "onFocus" | "onClick"> & {
  readonly thread: EnvironmentThreadShell;
  readonly shown: boolean;
}) {
  const route = useSessionRoute(thread);
  return (
    <li>
      <button type="button" className={cn(ROW, shown && "bg-accent")} {...props}>
        <span className="flex h-5 shrink-0 items-center">
          <StatusDot state={sessionStateOf(thread)} />
        </span>
        <span className="min-w-0 flex-1">
          <span
            className="line-clamp-4 text-sm font-medium wrap-break-word"
            dir={textDirection(thread.title)}
          >
            {thread.title}
          </span>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 truncate">
              <SessionLine thread={thread} />
            </span>
            {route === null ? null : <SmallPath route={route} />}
            <MachineMark environmentId={thread.environmentId} iconOnly />
          </span>
        </span>
      </button>
    </li>
  );
}
