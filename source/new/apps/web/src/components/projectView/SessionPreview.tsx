import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { part, plural, T, useGT } from "gt-react";
import { GitBranchIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import { cn } from "../../lib/utils";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import {
  useQuietThreadProjection,
  useThreadStatus,
  useTimelineVisibleTurnItems,
} from "../../state/entities";
import { textDirection } from "../../textDirection";
import { ProjectFavicon } from "../ProjectFavicon";
import { PULL_REQUEST_STATE_PRESENTATION } from "../pullRequest/pullRequestIcons";
import { GoalPath, OpenPath, useClock } from "./GoalPath";
import { MachineMark } from "./MachineMark";
import { isFinished, lastWords, sessionStateOf, sessionTimeOf } from "./projectView.logic";
import { readRouteAgain, useSessionRoute } from "./sessionHistory";
import { SessionNow } from "./SessionNow";
import { countWords, splitWords, StyledWords } from "./Words";
import {
  askedAt,
  doingIn,
  LANE_OF,
  lastRequest,
  lastThought,
  type Route,
  routeIn,
  workSteps,
} from "./work.logic";
import { WorkLanes } from "./WorkLanes";

/** Of every session's card, so it stands still while the pointer goes from one to the next. */
export const SESSION_PREVIEW_SIZE = { width: 440, height: 520 };
/** The card's own edges and the room inside them. */
const BESIDE_CONTENT = 42;
const EARLIER_MESSAGES = 4;

type Items = ReadonlyArray<OrchestrationV2ProjectedTurnItem>;

const timeOf = (iso: string | null | undefined): number | null => (iso ? Date.parse(iso) : null);

/** All that a list shows of a way; another goal can be just as far. */
const tellRoute = (route: Route | null): string | null =>
  route && JSON.stringify([route.goal, route.stages]);

/** The way its messages tell, else the one last read; the lists beside the card follow the first. */
function useNewestRoute(thread: EnvironmentThreadShell, ownRoute: Route | null): Route | null {
  const { environmentId, id: threadId } = thread;
  const listedRoute = useSessionRoute(thread);
  const own = tellRoute(ownRoute);
  const followOwn = useEffectEvent(() => {
    if (own !== tellRoute(listedRoute)) readRouteAgain({ environmentId, threadId });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the lists read the way from the server; once for every change here, because some ways are only in the messages
  useEffect(() => {
    if (own !== null) followOwn();
  }, [own]);
  return ownRoute ?? listedRoute;
}

/**
 * One session up close: its goal, the way to it, what it is at, its steps and its words. Its messages
 * load while this is on screen, and stop with it.
 */
export function SessionPreview({
  thread,
  group,
  width,
  height,
  isFramed = false,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly group: SidebarProjectSnapshot;
  readonly width: number;
  readonly height: number;
  /** What it stands in has the edge and the shadow of a card. */
  readonly isFramed?: boolean;
}) {
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const items = useTimelineVisibleTurnItems(threadRef);
  const isLoading = useThreadStatus(threadRef) === "empty";
  const { latestRun } = thread;
  const ownRoute = routeIn(items, latestRun?.runId ?? null);
  const route = useNewestRoute(thread, ownRoute);
  const request = lastRequest(items, useQuietThreadProjection(threadRef)?.projection.messages);
  const state = sessionStateOf(thread);
  const isWorking = state === "working";
  const steps = workSteps(items);
  const startedAt = timeOf(latestRun?.startedAt ?? latestRun?.requestedAt);
  const waitsSince =
    state === "needs"
      ? (timeOf(sessionTimeOf(thread)) ?? askedAt(items))
      : state === "waiting"
        ? timeOf(sessionTimeOf(thread))
        : null;
  // A run that asks something is still open, but its work stopped there.
  const endedAt = isWorking ? null : (timeOf(latestRun?.completedAt) ?? waitsSince);
  const own = steps.filter(({ runId }) => runId === latestRun?.runId);
  const doing = isWorking && !isLoading ? doingIn(own, startedAt) : null;
  // Once it is done, what it thought last says nothing about where it is.
  const thought = isWorking ? lastThought(items) : null;
  return (
    <div
      data-testid="session-preview"
      data-state={state}
      style={{ width, height }}
      className={cn(
        "pv pv-state flex flex-col overflow-hidden rounded-lg bg-popover px-5 pt-4 text-sm text-popover-foreground",
        !isFramed && "border shadow-lg",
        isWorking && "pv-live",
      )}
    >
      <div className="flex items-start gap-2.5">
        <ProjectFavicon
          project={group}
          fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
          className="mt-0.5 size-4"
        />
        <p
          className="line-clamp-2 min-w-0 flex-1 font-semibold wrap-break-word"
          dir={textDirection(thread.title)}
        >
          {thread.title}
        </p>
        <MachineMark environmentId={thread.environmentId} className="h-5 text-xs" />
      </div>
      <div className="mt-2.25">
        {route === null ? (
          <OpenPath request={request} endedAt={isFinished(state) ? endedAt : null} />
        ) : (
          <GoalPath route={route} request={request} />
        )}
      </div>
      <SessionNow
        thread={thread}
        state={state}
        doing={doing}
        since={waitsSince ?? startedAt}
        isOpen={isWorking || waitsSince !== null}
        endedAt={endedAt}
      />
      <p className="mt-0.5 h-5 truncate text-muted-foreground">{thought}</p>
      <WorkLanes
        environmentId={thread.environmentId}
        steps={steps}
        spoken={spokenIn(items)}
        since={startedAt ?? 0}
        endedAt={isWorking ? null : (endedAt ?? own.at(-1)?.to ?? startedAt ?? 0)}
        lane={LANE_OF[doing?.kind ?? "think"]}
        width={width - BESIDE_CONTENT}
      />
      {isLoading ? <div className="flex-1" /> : <Said items={items} />}
      <Foot
        thread={thread}
        stepCount={own.length}
        isWhole={items.some(
          ({ item }) => item.type === "user_message" && item.runId === latestRun?.runId,
        )}
      />
    </div>
  );
}

const messagesIn = (items: Items) =>
  items.flatMap(({ item }) =>
    item.type === "assistant_message" && item.text.trim() !== ""
      ? [
          {
            id: item.id,
            text: item.text,
            at: DateTime.toEpochMillis(item.startedAt ?? item.updatedAt),
          },
        ]
      : [],
  );

const spokenIn = (items: Items): ReadonlyArray<number> => messagesIn(items).map(({ at }) => at);

/** What it said last, the newest first; a question it waits with, or what went wrong, before all. */
function Said({ items }: { readonly items: Items }) {
  const clock = useClock();
  const words = lastWords(items);
  const [firstShown, setFirstShown] = useState<string | null>(null);
  if (firstShown === null && words !== null) setFirstShown(words.text);
  if (words === null)
    return (
      <p className="mt-3.5 flex-1 text-muted-foreground">
        <T>No answer yet</T>
      </p>
    );
  const earlier = messagesIn(items)
    .filter(({ text }) => text !== words.text)
    .slice(-EARLIER_MESSAGES)
    .toReversed();
  const [first, rest] = words.literal ? [words.text, ""] : splitWords(words.text);
  // Only one that comes while the card is open is written out.
  const arrives = firstShown !== null && firstShown !== words.text;
  return (
    <div className="pv-said mt-3.5">
      <p
        key={words.text}
        className={cn("pv-said-first wrap-anywhere", words.literal && "whitespace-pre-wrap")}
        dir={textDirection(first)}
      >
        {words.literal ? first : <StyledWords text={first} arrivesFrom={arrives ? 0 : undefined} />}
      </p>
      {rest === "" ? null : (
        <p key={rest} className="pv-said-rest" dir={textDirection(rest)}>
          <StyledWords text={rest} arrivesFrom={arrives ? countWords(first) : undefined} />
        </p>
      )}
      {earlier.length === 0 ? null : (
        <ol className="mt-2.75 text-xs text-muted-foreground">
          {earlier.map(({ id, text, at }) => (
            <li key={id} className="flex gap-2.75 pt-1.75">
              <time className="shrink-0 font-mono text-2xs leading-4">{clock(at)}</time>
              <span className="line-clamp-2 min-w-0" dir={textDirection(text)}>
                <StyledWords text={splitWords(text)[0]} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Where its work goes, and how much of it there was this time. */
function Foot({
  thread,
  stepCount,
  isWhole,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly stepCount: number;
  /** Whether those are all; T3 loads only the end of a long turn. */
  readonly isWhole: boolean;
}) {
  const gt = useGT();
  const pullRequest = thread.pullRequests.at(-1);
  const { additions, deletions, isDraft, state = "open" } = pullRequest?.snapshot ?? {};
  const glyph = PULL_REQUEST_STATE_PRESENTATION[isDraft && state === "open" ? "draft" : state];
  const count = isWhole
    ? gt`${plural(
        { count: stepCount },
        { one: part`${{ count: stepCount }} step`, other: part`${{ count: stepCount }} steps` },
      )}`
    : gt`${{ count: stepCount }}+ steps`;
  return (
    <div className="-mx-5 flex h-10 shrink-0 items-center gap-3.5 border-t px-5 text-xs whitespace-nowrap text-muted-foreground">
      {thread.branch === null ? null : (
        <span className="flex min-w-0 items-center gap-1.5 font-mono">
          <GitBranchIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{thread.branch}</span>
        </span>
      )}
      {pullRequest === undefined ? null : (
        <span className="flex shrink-0 items-center gap-1.5 font-semibold text-foreground">
          <glyph.Icon aria-hidden className={cn("size-3.5", glyph.toneClassName)} />#
          {pullRequest.number}
        </span>
      )}
      {additions === undefined || deletions === undefined ? null : (
        <span className="flex shrink-0 gap-1.5 font-mono">
          <span data-state="done" className="pv-state pv-state-text">
            +{additions}
          </span>
          <span data-state="failed" className="pv-state pv-state-text">
            −{deletions}
          </span>
        </span>
      )}
      <span className="ml-auto shrink-0 tabular-nums">{stepCount === 0 ? null : count}</span>
    </div>
  );
}
