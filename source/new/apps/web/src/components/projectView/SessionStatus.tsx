import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { ActivityIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { JumpHintBadge, WorkingDuration } from "../sidebar/SidebarThreadRow";
import {
  isQuiet,
  SESSION_STATES,
  type SessionState,
  sessionStateOf,
  sessionTimeOf,
} from "./projectView.logic";

const SESSION_FILL: Readonly<Record<SessionState, string>> = {
  needs: "bg-(--pv-needs)",
  failed: "bg-(--pv-failed)",
  limited: "bg-(--pv-failed)",
  working: "bg-(--pv-working)",
  waiting: "border border-(--pv-working)",
  offline: "border border-dashed border-muted-foreground",
  unread: "bg-(--pv-done)",
  stopped: "bg-muted-foreground",
  idle: "border border-muted-foreground/50",
  done: "border border-muted-foreground/50",
};

const LABEL = {
  needs: msg`Needs you`,
  failed: msg`Failed`,
  limited: msg`Usage limit`,
  working: msg`Working`,
  waiting: msg`Waiting`,
  offline: msg`Offline`,
  unread: msg`New answer`,
  stopped: msg`Stopped`,
  idle: msg`Idle`,
  done: msg`Done`,
};

/** The same for several sessions, after their number. */
const LABEL_OF_MANY = {
  ...LABEL,
  needs: msg`Need you`,
  limited: msg`Usage limits`,
  unread: msg`New answers`,
};

const countIn = (states: ReadonlyArray<SessionState>) =>
  SESSION_STATES.map((state) => {
    const count = states.filter((entry) => entry === state).length;
    return { state, count, label: (count === 1 ? LABEL : LABEL_OF_MANY)[state] };
  }).filter(({ count }) => count > 0);

export function StatusDot({ state }: { readonly state: SessionState }) {
  return <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", SESSION_FILL[state])} />;
}

/** A dot in the sidebar with the number of sessions it stands for. */
export function StatusMark({
  state,
  children,
}: {
  readonly state: SessionState;
  readonly children: ReactNode;
}) {
  return (
    <span
      data-session-state={state}
      className="flex shrink-0 items-center gap-1 text-xs text-sidebar-muted-foreground tabular-nums"
    >
      <span aria-hidden className={cn("size-2 rounded-full", SESSION_FILL[state])} />
      {children}
    </span>
  );
}

/** How long ago something was, told anew as the minutes go by. */
function Ago({ iso }: { readonly iso: string }) {
  return <TimeAgo key={useNowMinute()} iso={iso} />;
}

function TimeAgo({ iso }: { readonly iso: string }) {
  return formatRelativeTimeLabel(iso, useMessages());
}

/** For how long it has worked, or how long ago it stopped. */
export function SessionTime({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const gt = useGT();
  const since = sessionTimeOf(thread);
  if (sessionStateOf(thread) !== "working") return since === null ? null : <Ago iso={since} />;
  const agents = thread.runningSubagentCount ?? 0;
  return (
    <>
      {agents === 0 ? null : `${agents === 1 ? gt`1 subagent` : gt`${{ agents }} subagents`} · `}
      <WorkingDuration environmentId={thread.environmentId} startedAt={since} />
    </>
  );
}

/** What a session is doing and since when, in one line. */
export function SessionLine({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const gt = useGT();
  const m = useMessages();
  const state = sessionStateOf(thread);
  const since = sessionTimeOf(thread);
  if (state !== "working") {
    let label = m(LABEL[state]);
    // Counted among the done ones, so it says so.
    if (state === "unread") label = gt`Done, new answer`;
    // The bare word reads as if it waited on the user.
    if (state === "waiting")
      label = thread.blockedOnThreadWait
        ? gt`Waiting on another session`
        : gt`Waiting on background work`;
    return (
      <>
        {label}
        {since === null ? null : (
          <>
            {" · "}
            <Ago iso={since} />
          </>
        )}
      </>
    );
  }
  const agents = thread.runningSubagentCount ?? 0;
  return (
    <>
      {since === null ? (
        m(LABEL.working)
      ) : (
        <T>
          Working for{" "}
          <Var>
            <WorkingDuration environmentId={thread.environmentId} startedAt={since} />
          </Var>
        </T>
      )}
      {agents === 0 ? null : ` · ${agents === 1 ? gt`1 subagent` : gt`${{ agents }} subagents`}`}
    </>
  );
}

/** The sessions still open to the user, counted by what they are doing, in one short line. */
export function SessionCounts({
  threads,
}: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const gt = useGT();
  const m = useMessages();
  const counts = countIn(threads.map(sessionStateOf)).filter(({ state }) => state !== "done");
  return (
    <span className="flex flex-wrap items-center gap-x-4">
      {counts.map(({ state, count, label }, index) => {
        const name = m(label).toLowerCase();
        return (
          <span
            key={state}
            data-state={state}
            className={cn(
              "flex items-center gap-1.5",
              state === "needs" && "pv-state pv-state-text font-medium",
            )}
          >
            <StatusDot state={state} />
            {index === 0 ? (
              `${count} ${name}`
            ) : (
              // Without room only the most urgent is named; the colour names each of the others.
              <span>
                {count}
                <span className={counts.length < 3 ? "pv-later" : "sr-only"}> {name}</span>
              </span>
            )}
          </span>
        );
      })}
      <span>
        {threads.length === 0
          ? gt`No open sessions`
          : threads.length === 1
            ? gt`1 session`
            : gt`${{ count: threads.length }} sessions`}
      </span>
    </span>
  );
}

/** The same counts large, over the picture of all projects; quiet ones only as part of the whole. */
export function SessionNumbers({
  threads,
}: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const gt = useGT();
  const m = useMessages();
  const total = threads.length;
  const states = countIn(threads.map(sessionStateOf)).filter(({ state }) => !isQuiet(state));
  return (
    // In a narrow half the last ones wrap out of sight whole, so the most urgent stays.
    <p className="flex h-10 flex-wrap items-baseline gap-x-7.5 overflow-hidden">
      {states.map(({ state, count, label }, index) => (
        <span
          key={state}
          data-state={state}
          className="pv-state pv-state-text flex items-baseline gap-2.25"
        >
          {index === 0 ? <ActivityIcon aria-hidden className="mr-1 size-7 self-center" /> : null}
          <b className="pv-number">{count}</b>
          <span>{m(label).toLowerCase()}</span>
        </span>
      ))}
      <span className="flex items-baseline gap-2.25 text-muted-foreground">
        <b className="pv-number">{total}</b>
        <span>{total === 1 ? gt`session` : gt`sessions`}</span>
      </span>
    </p>
  );
}

/** The same counts for a row of the sidebar: each state's dot and number, and quiet ones not at all. */
export function SessionMarks({
  threads,
}: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const m = useMessages();
  const marks = countIn(threads.map(sessionStateOf)).filter(({ state }) => !isQuiet(state));
  if (marks.length === 0) return null;
  return (
    // In a narrow sidebar the last ones wrap out of sight whole, so the most urgent stays. Two have
    // their place before the name does; any more only take what the name leaves.
    <span
      className={cn(
        "-ms-1 flex h-4 min-w-0 grow flex-wrap justify-end gap-x-2 overflow-hidden",
        marks.length > 2 && "basis-12.5",
      )}
    >
      {marks.map(({ state, count, label }) => (
        <StatusMark key={state} state={state}>
          {count}
          <span className="sr-only">{m(label).toLowerCase()}</span>
        </StatusMark>
      ))}
    </span>
  );
}

/**
 * The place of the buttons over the end of a project's row, kept free in every row. While the
 * shortcut's key is held, it says which one opens the row.
 */
export function RowEnd({ jumpLabel }: { readonly jumpLabel: string | null }) {
  return (
    <span aria-hidden className="ms-auto flex w-9.5 shrink-0 justify-end">
      {jumpLabel === null ? null : <JumpHintBadge label={jumpLabel} />}
    </span>
  );
}
