import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { T } from "gt-react";
import { type CSSProperties, type PointerEvent, type ReactNode, useRef, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { textDirection } from "../../textDirection";
import { PreviewCard, PreviewCardTrigger } from "../ui/preview-card";
import { GoalFlag, SmallPath, useClock } from "./GoalPath";
import { ProjectCard, useCardOpen } from "./ProjectPreview";
import {
  isQuiet,
  SESSION_STATES,
  type SessionState,
  sessionStateOf,
  sessionTimeOf,
  threadKeyOf,
} from "./projectView.logic";
import { HISTORY_MS, useSessionRoute, useSessionStretches } from "./sessionHistory";
import { SessionCounts } from "./SessionStatus";
import type { Route, Stretch } from "./work.logic";

const HOUR_MS = 60 * 60_000;
const SHOWN_LANES = 5;
/** Of the part of a row that holds the lanes; a row is 68 high. */
const LANES_MIDDLE = 34;
const LANES_HEIGHT = 60;
/** An hour's name this near to now would run into it; in a narrow half already one twice as far. */
const NEAR_NOW_MS = 24 * 60_000;

/** Now, as the picture has it: it moves on once a minute. */
export function useOverviewNow(): number {
  return Date.parse(`${useNowMinute()}:00.000Z`) + 60_000;
}

const partOf = (at: number, now: number) =>
  Math.min(100, Math.max(0, ((at - (now - HISTORY_MS)) / HISTORY_MS) * 100));

/** The full hours in the picture. */
function hoursUntil(now: number): ReadonlyArray<number> {
  const first = Math.ceil((now - HISTORY_MS) / HOUR_MS) * HOUR_MS;
  return Array.from({ length: 3 }, (_, index) => first + index * HOUR_MS).filter(
    (hour) => hour <= now,
  );
}

/** The hours over the rows, and where the goals are. */
export function OverviewHours() {
  const clock = useClock();
  const now = useOverviewNow();
  return (
    <div aria-hidden className="pv pv-hours">
      <div className="pv-runs">
        {hoursUntil(now).map((hour) =>
          now - hour < NEAR_NOW_MS ? null : (
            <span
              key={hour}
              data-near={now - hour < 2 * NEAR_NOW_MS || undefined}
              style={{ left: `${partOf(hour, now)}%` }}
            >
              {clock(hour)}
            </span>
          ),
        )}
        <span className="pv-hours-now">
          <T>Now</T>
        </span>
        <span className="pv-hours-goal">
          <GoalFlag className="size-2.75" />
          <T context="what a session works towards">Goal</T>
        </span>
      </div>
    </div>
  );
}

const byUrgency = (left: EnvironmentThreadShell, right: EnvironmentThreadShell) =>
  SESSION_STATES.indexOf(sessionStateOf(left)) - SESSION_STATES.indexOf(sessionStateOf(right)) ||
  (sessionTimeOf(right) ?? "").localeCompare(sessionTimeOf(left) ?? "");

/** Something goes on in it, or went wrong. */
const isNamed = (state: SessionState): boolean =>
  state === "offline" || (!isQuiet(state) && state !== "unread");

/** Whether it worked in the last hours. */
const workedLately = ({ latestRun }: EnvironmentThreadShell, now: number): boolean =>
  latestRun !== null &&
  (latestRun.completedAt === null || Date.parse(latestRun.completedAt) > now - HISTORY_MS);

/** The sessions that worked in the last hours, one line each, what waits on the user first. */
const lanesOf = (threads: ReadonlyArray<EnvironmentThreadShell>, now: number) =>
  threads
    .filter((thread) => workedLately(thread, now))
    .toSorted(byUrgency)
    .slice(0, SHOWN_LANES);

/** The full hours and now, over the whole height of a row. */
function HourLines({ now }: { readonly now: number }) {
  return (
    <>
      {hoursUntil(now).map((hour) => (
        <i key={hour} className="pv-hour" style={{ left: `${partOf(hour, now)}%` }} />
      ))}
      <i className="pv-hour" data-now />
    </>
  );
}

/** One session over the last hours, in a row of its own. */
export function SessionHours({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const now = useOverviewNow();
  return (
    <span aria-hidden className="pv-runs">
      <HourLines now={now} />
      {workedLately(thread, now) ? (
        <SessionLane thread={thread} now={now} middle="50%" height={12} head={12} />
      ) : null}
    </span>
  );
}

/**
 * One project over the last hours. Its sessions' work runs up to now, and beyond it the way each
 * still has to its goal. Resting on a line shows that session beside the row.
 */
export function ProjectOverviewRow({
  group,
  color,
  threads,
  logo,
  end,
  onOpen,
}: {
  readonly group: SidebarProjectSnapshot;
  readonly color: ProjectIconColor | undefined;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly logo: ReactNode;
  readonly end: ReactNode;
  readonly onOpen: (event: MouseEvent) => void;
}) {
  const card = useCardOpen(`overview:${group.projectKey}`);
  const now = useOverviewNow();
  const lanes = lanesOf(threads, now);
  const pitch = Math.min(17, LANES_HEIGHT / Math.max(1, lanes.length));
  const height = Math.min(10, pitch - 4);
  const first = LANES_MIDDLE - (lanes.length * pitch - (pitch - height)) / 2;
  const runsRef = useRef<HTMLSpanElement>(null);
  const [pointedKey, setPointedKey] = useState<string | null>(null);
  // The line nearest to the pointer, so that a thin one needs no aim.
  const point = ({ clientX, clientY }: PointerEvent) => {
    const area = runsRef.current?.getBoundingClientRect();
    const lane = Math.floor((clientY - (area?.top ?? 0) - first + (pitch - height) / 2) / pitch);
    const thread = lanes[Math.max(0, Math.min(lanes.length - 1, lane))];
    const isOver = area !== undefined && area.width > 0 && clientX >= area.left - 12;
    setPointedKey(isOver && thread ? threadKeyOf(thread) : null);
  };
  const busy = threads.filter((thread) => isNamed(sessionStateOf(thread))).toSorted(byUrgency);
  return (
    <PreviewCard open={card.open} onOpenChange={card.onOpenChange}>
      <PreviewCardTrigger
        delay={300}
        closeDelay={300}
        render={
          <button
            type="button"
            data-right-row={group.projectKey}
            data-project-art={color}
            className="pv pv-project pv-row"
            onPointerEnter={card.onPointerEnter}
            onPointerMove={(event) => {
              card.onPointerMove(event);
              point(event);
            }}
            onPointerLeave={() => setPointedKey(null)}
            onClick={(event) => {
              card.close();
              onOpen(event.nativeEvent);
            }}
          >
            {logo}
            <span className="pv-who">
              <span
                className="block truncate text-base leading-5.5 font-semibold"
                dir={textDirection(group.displayName)}
              >
                {group.displayName}
              </span>
              {/* One line, whatever goes on: in a narrow half the last counts wrap out of sight. */}
              <span className="block h-4.25 overflow-hidden text-xs leading-4.25 text-muted-foreground">
                <SessionCounts threads={threads} />
              </span>
              {busy.length === 0 ? null : (
                <span className="block truncate text-xs leading-4.25">
                  {busy.map(({ title }) => title).join("  ·  ")}
                </span>
              )}
            </span>
            <span
              ref={runsRef}
              aria-hidden
              className="pv-runs"
              data-pointed={pointedKey !== null || undefined}
            >
              <HourLines now={now} />
              {lanes.map((thread, index) => (
                <SessionLane
                  key={threadKeyOf(thread)}
                  thread={thread}
                  now={now}
                  middle={first + index * pitch + height / 2}
                  height={height}
                  head={Math.min(11, pitch - 1.5)}
                  isPointed={pointedKey === threadKeyOf(thread)}
                />
              ))}
            </span>
            {busy[0] === undefined ? null : <SessionWay thread={busy[0]} />}
            {end}
          </button>
        }
      />
      <ProjectCard group={group} side="left" pointedKey={pointedKey} onLeave={card.close} />
    </PreviewCard>
  );
}

/** Where its last work ends: at now while it is at work, else when it stopped or asked. */
function closed(
  stretches: ReadonlyArray<Stretch>,
  thread: EnvironmentThreadShell,
  state: SessionState,
): ReadonlyArray<Stretch> {
  if (state === "working") return stretches;
  const stoppedAt = Date.parse(sessionTimeOf(thread) ?? thread.updatedAt);
  return stretches.map(({ from, to }) => ({ from, to: to ?? Math.max(from, stoppedAt) }));
}

function SessionLane({
  thread,
  now,
  middle,
  height,
  head,
  isPointed = false,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly now: number;
  /** Where the line runs, from the top of the picture. */
  readonly middle: number | string;
  readonly height: number;
  readonly head: number;
  readonly isPointed?: boolean;
}) {
  const state = sessionStateOf(thread);
  const stretches = closed(
    useSessionStretches(scopeThreadRef(thread.environmentId, thread.id)),
    thread,
    state,
  ).filter(({ to }) => to === null || to > now - HISTORY_MS);
  const route = useSessionRoute(thread);
  const isWaiting = state === "waiting" || state === "needs" || state === "offline";
  const end = partOf(stretches.at(-1)?.to ?? now, now);
  return (
    <span
      className="pv-lane pv-state"
      data-state={state}
      data-pointed={isPointed || undefined}
      style={{ top: middle }}
    >
      {stretches.map(({ from, to }) => {
        const left = partOf(from, now);
        const width = (to === null ? 100 : partOf(to, now)) - left;
        return (
          <i
            key={from}
            className="pv-run"
            data-now={to === null || undefined}
            style={{
              left: `${left}%`,
              width: `max(3px, ${width}%)`,
              top: -height / 2,
              height,
            }}
          />
        );
      })}
      {state === "working" ? (
        // Once a minute the picture moves on, and with it everyone at work beats once.
        <i
          key={now}
          className="pv-head pv-beat"
          style={{ "--pv-s": `${head}px` } as CSSProperties}
        />
      ) : null}
      {isWaiting ? (
        <>
          <i className="pv-tail" style={{ left: `${end}%` }} />
          <i
            className="pv-tip"
            data-hollow={state !== "needs" || undefined}
            style={{ left: "100%" }}
          />
        </>
      ) : null}
      {state === "unread" || state === "failed" || state === "limited" ? (
        <i className="pv-tip" style={{ left: `${end}%` }} />
      ) : null}
      {route !== null && route.here !== null && (state === "working" || isWaiting) ? (
        <WayLeft route={route} />
      ) : null}
    </span>
  );
}

function SessionWay({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const route = useSessionRoute(thread);
  return route === null ? null : <SmallPath route={route} />;
}

/** What is left of the way to the goal: the nearer the flag, the nearer the goal. */
function WayLeft({ route }: { readonly route: Route }) {
  const { place, stages } = route;
  const left = 1 - place;
  return (
    <i className="pv-left" style={{ width: `calc(var(--pv-zone) * ${left.toFixed(3)})` }}>
      {stages
        .slice(0, -1)
        .map((_, index) => (index + 1) / stages.length)
        .filter((at) => at > place)
        .map((at) => (
          <b key={at} style={{ left: `${(((at - place) / left) * 100).toFixed(1)}%` }} />
        ))}
      <GoalFlag />
    </i>
  );
}
