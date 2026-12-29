import { toServerClock } from "@t3tools/client-runtime/clock";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { msg, useGT, useMessages } from "gt-react";
import {
  BotIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleDashedIcon,
  CircleStopIcon,
  ClockIcon,
  FileTextIcon,
  GaugeIcon,
  ImageIcon,
  type LucideIcon,
  MessageCircleQuestionIcon,
  PencilIcon,
  PlugIcon,
  SearchIcon,
  SquareTerminalIcon,
  UnplugIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { useNowSecond } from "../../hooks/useNowSecond";
import { cn } from "../../lib/utils";
import type { WorkKind } from "./commandWork";
import { useClock } from "./GoalPath";
import type { SessionState } from "./projectView.logic";
import { type Doing, LANE_OF } from "./work.logic";

/** Every kind of work and every state in one word; one without an icon is drawn as a light. */
const LOOKS: Readonly<Record<WorkKind | SessionState, readonly [verb: string, LucideIcon | null]>> =
  {
    write: [msg("Writing"), PencilIcon],
    run: [msg("Running"), SquareTerminalIcon],
    use: [msg("Using"), PlugIcon],
    help: [msg("Waiting for"), BotIcon],
    read: [msg("Reading"), FileTextIcon],
    look: [msg("Looking at"), ImageIcon],
    search: [msg("Searching"), SearchIcon],
    think: [msg("Thinking"), null],
    working: [msg("Working"), null],
    needs: [msg("Needs you"), MessageCircleQuestionIcon],
    failed: [msg("Failed"), CircleAlertIcon],
    limited: [msg("Usage limit"), GaugeIcon],
    waiting: [msg("Waiting for"), ClockIcon],
    offline: [msg("Offline"), UnplugIcon],
    unread: [msg("Done"), CheckIcon],
    done: [msg("Done"), CheckIcon],
    stopped: [msg("Stopped"), CircleStopIcon],
    idle: [msg("Not started"), CircleDashedIcon],
  };

/** What it is at reads for at least this long, however short the steps are. */
const READABLE_MS = 620;
const LONG_STEP_MS = 10_000;
/** Lets a text through at most this often; the newest one always comes in the end. */
function usePaced(text: string, everyMs: number): string {
  const [paced, setPaced] = useState({ text, at: 0 });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a text that came too soon waits on the clock
  useEffect(() => {
    if (paced.text === text) return;
    const timer = setTimeout(
      () => setPaced({ text, at: performance.now() }),
      Math.max(0, paced.at + everyMs - performance.now()),
    );
    return () => clearTimeout(timer);
  }, [everyMs, paced, text]);
  return paced.text;
}

/** What a session is at, in two words that each stay long enough to be read. */
export function useNow({
  thread,
  state,
  doing,
  endedAt,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly state: SessionState;
  /** What it does this moment; null while its steps have yet to load, and once it stopped. */
  readonly doing: Doing | null;
  /** When it stopped, if that is to be said here. */
  readonly endedAt: number | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const clock = useClock();
  const objectOf = (): string => {
    if (state === "working") {
      if (doing === null || doing.object === null) return "";
      const { kind, count, object } = doing;
      if (count > 1 && kind === "read") return gt`${{ count }} files`;
      if (count > 1 && kind === "look") return gt`${{ count }} pictures`;
      return "name" in object ? object.name : m(object.words);
    }
    if (state === "waiting") {
      if (thread.blockedOnThreadWait) return gt`another session`;
      const named = thread.pendingBackgroundTasks.find(({ description }) => description);
      return named?.description ?? gt`background work`;
    }
    if (state === "needs")
      return thread.hasPendingApprovals ? gt`to approve a step` : gt`to answer`;
    if (state === "unread" && endedAt === null) return gt`new answer`;
    return endedAt === null || state === "idle" || state === "offline"
      ? ""
      : gt`at ${{ time: clock(endedAt) }}`;
  };
  const what: WorkKind | SessionState = state === "working" ? (doing?.kind ?? state) : state;
  // As one text, so that a step that reads the same does not start over.
  const shown = usePaced(JSON.stringify([what, objectOf()]), READABLE_MS);
  const [shownWhat, object] = JSON.parse(shown) as [WorkKind | SessionState, string];
  const [verb, Icon] = LOOKS[shownWhat];
  return {
    key: shown,
    verb: m(verb),
    object,
    Icon,
    isDone: shownWhat === "done" || shownWhat === "unread",
    lane: shownWhat in LANE_OF ? LANE_OF[shownWhat as WorkKind] : "state",
  };
}

/** The kind of work, or the state, as a sign in its colour. */
export function NowGlyph({
  now: { Icon, isDone, lane },
  className,
}: {
  readonly now: ReturnType<typeof useNow>;
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn("pv-glyph pv-kind", Icon === null && "pv-orb", className)}
      data-lane={lane}
    >
      {Icon === null ? null : <Icon strokeWidth={isDone ? 3 : 2.2} />}
    </span>
  );
}

/** What a session does this moment, and for how long. */
export function SessionNow({
  thread,
  state,
  doing,
  since,
  isOpen,
  endedAt,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly state: SessionState;
  readonly doing: Doing | null;
  /** When the turn began, or its wait. */
  readonly since: number | null;
  /** Whether that goes on, so its time counts. */
  readonly isOpen: boolean;
  readonly endedAt: number | null;
}) {
  const now = useNow({ thread, state, doing, endedAt });
  return (
    <div className="relative mt-3.25 h-8">
      <p key={now.key} className="pv-turn" aria-live="off">
        <NowGlyph now={now} />
        <b className="pv-verb">{now.verb}</b>
        {now.object === "" ? null : <span className="pv-object">{now.object}</span>}
        <StepTime environmentId={thread.environmentId} since={doing?.since ?? null} />
      </p>
      {since === null || !(isOpen || endedAt !== null) ? null : (
        <span className="pv-clock">
          {isOpen ? (
            <Elapsed environmentId={thread.environmentId} since={since} />
          ) : (
            lasting((endedAt ?? since) - since)
          )}
        </span>
      )}
    </div>
  );
}

/** A length of time as a clock counts it, "0:42" or "1:02:09", and past a day "3d 4h". */
function lasting(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const two = (part: number) => String(part % 60).padStart(2, "0");
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  return minutes < 60 ? `${minutes}:${two(seconds)}` : `${hours}:${two(minutes)}:${two(seconds)}`;
}

/** How long one step has gone on, once that is worth a word. */
function StepTime({
  environmentId,
  since,
}: {
  readonly environmentId: EnvironmentId;
  readonly since: number | null;
}) {
  return since === null ? null : (
    <Elapsed key={since} environmentId={environmentId} since={since} from={LONG_STEP_MS} />
  );
}

function Elapsed({
  environmentId,
  since,
  from,
}: {
  readonly environmentId: EnvironmentId;
  readonly since: number;
  /** Shorter than this is not said. */
  readonly from?: number;
}) {
  const ms = toServerClock(environmentId, useNowSecond()) - since;
  if (from === undefined) return lasting(ms);
  return ms < from ? null : <span className="pv-step-time">{lasting(ms)}</span>;
}
