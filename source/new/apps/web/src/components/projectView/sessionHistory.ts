import { useAtomValue } from "@effect/atom-react";
import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type {
  EnvironmentThreadShell,
  ThreadRunSummary,
} from "@t3tools/client-runtime/state/models";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2Run,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { connectionAtomRuntime } from "../../connection/runtime";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { environmentThreadDetails, environmentThreadShells } from "../../state/threads";
import { threadKeyOf } from "./projectView.logic";
import {
  currentRoute,
  type Doing,
  doingIn,
  joinStretches,
  type Route,
  routeOfSteps,
  type Stretch,
  workSteps,
} from "./work.logic";

/** How far back the picture of all projects goes. */
export const HISTORY_MS = 3 * 60 * 60_000;

/** How often a session at work may have ticked off a stage unseen. */
const LOOK_AGAIN_MS = 20_000;
const shellAtom = (threadKey: string) =>
  environmentThreadShells.threadShellAtom(parseScopedThreadKey(threadKey)!);

type LatestRun = Pick<ThreadRunSummary, "runId" | "requestedAt" | "startedAt" | "completedAt">;

/** A session's last run. A session at work changes all the time; this only as a run starts or ends. */
const latestRunAtom = Atom.family((threadKey: string) => {
  const textAtom = Atom.make((get): string => {
    const run = get(shellAtom(threadKey))?.latestRun ?? null;
    return run === null
      ? ""
      : JSON.stringify([run.runId, run.requestedAt, run.startedAt, run.completedAt]);
  });
  return Atom.make((get): LatestRun | null => {
    const text = get(textAtom);
    if (text === "") return null;
    const [runId, requestedAt, startedAt, completedAt] = JSON.parse(text);
    return { runId, requestedAt, startedAt, completedAt };
  }).pipe(Atom.withLabel(`project-view:latest-run:${threadKey}`));
});

/** Moves on while the window is on screen. */
const lookAgainAtom = Atom.make((get): number => {
  const timer = setInterval(() => {
    if (document.visibilityState === "visible") get.setSelf(Date.now());
  }, LOOK_AGAIN_MS);
  get.addFinalizer(() => clearInterval(timer));
  return Date.now();
}).pipe(Atom.withLabel("project-view:look-again"));

/**
 * Changes when a session may have a new plan: as a run starts or ends, and, every so often, when it
 * did something in between.
 */
const planMomentAtom = Atom.family((threadKey: string) =>
  Atom.make((get): string => {
    const run = get(latestRunAtom(threadKey));
    if (run === null) return "";
    if (run.completedAt !== null) return `${run.runId} done`;
    get(lookAgainAtom);
    return `${run.runId} ${get.once(shellAtom(threadKey))?.itemCount}`;
  }).pipe(Atom.withLabel(`project-view:plan-moment:${threadKey}`)),
);

const plansAtom = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "project-view:session-plans",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  staleTimeMs: 60_000,
  idleTtlMs: 10 * 60_000,
  refreshTrigger: ({ environmentId, input }) =>
    planMomentAtom(scopedThreadKey(scopeThreadRef(environmentId, input.threadId))),
});

const runsAtom = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "project-view:session-runs",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  staleTimeMs: HISTORY_MS,
  idleTtlMs: HISTORY_MS,
});

const answerOf = (
  result: AsyncResult.AsyncResult<OrchestrationV2ThreadProjection, unknown>,
): OrchestrationV2ThreadProjection | undefined => Option.getOrUndefined(AsyncResult.value(result));

/** Plans come in no order and carry no time, but the id of their run ends in its number. */
const runOrdinal = (runId: RunId | null): number => Number(/(\d+)$/.exec(runId ?? "")?.[1] ?? 0);

/** The way of a session by the list of steps it wrote last, without loading its messages. */
const routeAtom = Atom.family((threadKey: string) => {
  const { environmentId, threadId } = parseScopedThreadKey(threadKey)!;
  return Atom.make((get): Route | null => {
    const plans = answerOf(
      get(plansAtom({ environmentId, input: { threadId, fields: ["plans"] } })),
    )?.plans;
    const plan = plans
      ?.flatMap((entry) =>
        entry.kind === "todo_list" && entry.status !== "superseded" ? [entry] : [],
      )
      .toSorted((left, right) => runOrdinal(left.runId) - runOrdinal(right.runId))
      .at(-1);
    const latestRunId = get(latestRunAtom(threadKey))?.runId ?? null;
    return plan ? currentRoute(routeOfSteps(plan.steps, plan.runId), latestRunId) : null;
  }).pipe(Atom.withLabel(`project-view:session-route:${threadKey}`));
});

const NO_ROUTE_ATOM = Atom.make<Route | null>(null);

/** Reads a session's way again; its messages already say more than the last reading. */
export const readRouteAgain = ({ environmentId, threadId }: ScopedThreadRef): void =>
  appAtomRegistry.refresh(plansAtom({ environmentId, input: { threadId, fields: ["plans"] } }));

/** The way a session is on to its goal; null without one, and until it is read. */
export const useSessionRoute = (thread: EnvironmentThreadShell): Route | null =>
  useAtomValue(thread.latestRun === null ? NO_ROUTE_ATOM : routeAtom(threadKeyOf(thread)));

const goalsAtom = Atom.family((threadKeys: string) =>
  Atom.make((get): number =>
    threadKeys === ""
      ? 0
      : threadKeys.split("\n").filter((threadKey) => get(routeAtom(threadKey))?.goal != null)
          .length,
  ).pipe(Atom.withLabel("project-view:goals")),
);

/** How many of these sessions have named their goal. */
export const useGoalCount = (threads: ReadonlyArray<EnvironmentThreadShell>): number =>
  useAtomValue(
    goalsAtom(
      threads
        .filter(({ latestRun }) => latestRun !== null)
        .map(threadKeyOf)
        .join("\n"),
    ),
  );

/**
 * What a session does this moment. This loads the end of its messages for as long as someone looks,
 * and is worked out anew with a step, not with every word it writes or thinks.
 */
const doingAtom = Atom.family((threadKey: string) => {
  const threadRef = parseScopedThreadKey(threadKey)!;
  const textAtom = Atom.make((get): string => {
    const run = get(latestRunAtom(threadKey));
    const items = get(environmentThreadDetails.quietVisibleTurnItemsAtom(threadRef));
    if (run === null || get(environmentThreadDetails.statusAtom(threadRef)) === "empty") return "";
    const steps = workSteps(items).filter(({ runId }) => runId === run.runId);
    const startedAt = run.startedAt ?? run.requestedAt;
    return JSON.stringify(doingIn(steps, startedAt === null ? null : Date.parse(startedAt)));
  });
  return Atom.make((get): Doing | null => {
    const text = get(textAtom);
    return text === "" ? null : (JSON.parse(text) as Doing);
  }).pipe(Atom.withLabel(`project-view:session-doing:${threadKey}`));
});

const NOTHING_DOING_ATOM = Atom.make<Doing | null>(null);

/** What a session does this moment; null while it does not work, and until its steps are loaded. */
export const useSessionDoing = (thread: EnvironmentThreadShell, isWorking: boolean): Doing | null =>
  useAtomValue(isWorking ? doingAtom(threadKeyOf(thread)) : NOTHING_DOING_ATOM);

type Runs = ReadonlyMap<RunId, Stretch>;

const readStretch = (run: OrchestrationV2Run): Stretch | null => {
  const from = run.startedAt ?? (run.status === "running" ? run.requestedAt : null);
  return (
    from && {
      from: DateTime.toEpochMillis(from),
      to: run.completedAt && DateTime.toEpochMillis(run.completedAt),
    }
  );
};

const seenStretch = ({ requestedAt, startedAt, completedAt }: LatestRun): Stretch | null => {
  const from = startedAt ?? (completedAt === null ? null : requestedAt);
  return from === null
    ? null
    : { from: Date.parse(from), to: completedAt === null ? null : Date.parse(completedAt) };
};

/**
 * The runs of a session in the last hours. The server is asked once for those before; the ones since
 * are noted as the window sees them.
 */
const historyAtom = Atom.family((threadKey: string) => {
  const { environmentId, threadId } = parseScopedThreadKey(threadKey)!;
  return Atom.make((get): Runs => {
    const oldest = Date.now() - HISTORY_MS;
    const read = answerOf(get(runsAtom({ environmentId, input: { threadId, fields: ["runs"] } })));
    const run = get(latestRunAtom(threadKey));
    const seen = run && seenStretch(run);
    const runs = new Map<RunId, Stretch>();
    const note = (id: RunId, stretch: Stretch | null) => {
      if (stretch === null || (stretch.to !== null && stretch.to < oldest)) return;
      // An end once seen stays, whichever of the two knows it, and the later one is the real one.
      const known = runs.get(id)?.to ?? null;
      if (known === null || (stretch.to !== null && stretch.to > known)) runs.set(id, stretch);
    };
    for (const entry of read?.runs ?? []) note(entry.id, readStretch(entry));
    for (const [id, stretch] of Option.getOrUndefined(get.self<Runs>()) ?? []) note(id, stretch);
    if (run) note(run.runId, seen);
    // Only the last run can go on. An earlier one whose end nobody saw is a mark where it began.
    for (const [id, { from, to }] of runs)
      if (to === null && id !== run?.runId) runs.set(id, { from, to: from });
    return runs;
  }).pipe(Atom.setIdleTTL(HISTORY_MS), Atom.withLabel(`project-view:session-history:${threadKey}`));
});

/** When a session worked in the last hours. */
export function useSessionStretches(threadRef: ScopedThreadRef): ReadonlyArray<Stretch> {
  return joinStretches([...useAtomValue(historyAtom(scopedThreadKey(threadRef))).values()]);
}
