import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type EnvironmentThreadShell,
  resolveThreadWorkingStartedAt,
} from "@t3tools/client-runtime/state/models";
import { isPickableProjectMember } from "@t3tools/client-runtime/state/project-grouping";
import { partitionThreadList } from "@t3tools/client-runtime/state/thread-list";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { turnItemOutputText } from "@t3tools/client-runtime/work-log/item-detail";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  isListedThreadLineage,
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import { replaceThreadLinks, type ThreadLink } from "@t3tools/shared/threadLinks";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import {
  buildSidebarProjectPickerEntries,
  type SidebarProjectSnapshot,
} from "../../sidebarProjectGrouping";

export type SessionState =
  | "needs"
  | "failed"
  | "limited"
  | "working"
  | "waiting"
  | "offline"
  | "unread"
  | "stopped"
  | "idle"
  | "done";

export const threadKeyOf = (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">): string =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

export function sessionStateOf(thread: EnvironmentThreadShell): SessionState {
  const status = resolveThreadListRowStatus(thread);
  switch (status) {
    case "approval":
    case "input":
    case "action":
    case "request":
      return "needs";
    case "connecting":
    case "reconnecting":
    case "offline":
      return "offline";
    case "preparing":
      return "working";
    case "ready":
      if (thread.latestRun === null) return "idle";
      // T3 also calls a run ready that failed and was looked at, or that the user stopped.
      switch (thread.latestRun.status) {
        case "failed":
          return "failed";
        case "interrupted":
        case "cancelled":
          return "stopped";
        default:
          // An answer in a settled thread waits for nobody.
          return hasUnseenCompletion(thread) && thread.settledOverride !== "settled"
            ? "unread"
            : "done";
      }
    default:
      return status;
  }
}

export const isInProjectGroup = (
  group: Pick<SidebarProjectSnapshot, "memberProjectRefs">,
  thread: Pick<EnvironmentThreadShell, "environmentId" | "projectId">,
): boolean =>
  group.memberProjectRefs.some(
    (ref) => ref.environmentId === thread.environmentId && ref.projectId === thread.projectId,
  );

/** The folder a session's project has on the machine it runs on. */
export const workspaceRootOf = (
  group: Pick<SidebarProjectSnapshot, "memberProjects" | "workspaceRoot">,
  thread: Pick<EnvironmentThreadShell, "environmentId" | "projectId">,
): string =>
  group.memberProjects.find(
    (project) => project.environmentId === thread.environmentId && project.id === thread.projectId,
  )?.workspaceRoot ?? group.workspaceRoot;

/** Where a new session of a project can run: where T3 would start it, then the other machines. */
export function newSessionPlaces(
  group: SidebarProjectSnapshot,
): ReadonlyArray<Pick<SidebarProjectSnapshot, "environmentId" | "id">> {
  const [entry] = buildSidebarProjectPickerEntries({ groups: [group], preferredProjectRef: null });
  if (entry === undefined) return [group];
  const others = group.memberProjects.filter(
    (member) => isPickableProjectMember(member) && member !== entry.targetProject,
  );
  return [entry.targetProject, ...others];
}

/** What waits on the user first. */
export const SESSION_STATES: ReadonlyArray<SessionState> = [
  "needs",
  "failed",
  "limited",
  "working",
  "waiting",
  "offline",
  "unread",
  "stopped",
  "idle",
  "done",
];

export const isFinished = (state: SessionState): boolean => state === "unread" || state === "done";

/** Nothing goes on in it and nothing in it is new. */
export const isQuiet = (state: SessionState): boolean =>
  state === "offline" || state === "stopped" || state === "idle" || state === "done";

/** Whether it waits for the user: with a question, or with an end nobody has looked at. */
export function waitsForUser(thread: EnvironmentThreadShell): boolean {
  switch (sessionStateOf(thread)) {
    case "needs":
    case "unread":
      return true;
    case "failed":
    case "limited":
      // Without a failed run nothing says when it was, so T3 goes on showing it too.
      return thread.latestRun?.status !== "failed" || hasUnseenRunFailure(thread);
    default:
      return false;
  }
}

/** T3 refuses to settle a thread that waits on an answer or is at work; only those go offline. */
export const canSettle = (state: SessionState): boolean =>
  state !== "needs" && state !== "working" && state !== "waiting" && state !== "offline";

const time = (iso: string | null | undefined): number => (iso ? Date.parse(iso) || 0 : 0);

/** Since when it is in its state, null when T3 does not say. */
export function sessionTimeOf(thread: EnvironmentThreadShell): string | null {
  switch (sessionStateOf(thread)) {
    case "needs":
      return thread.pendingUserInputAt ?? null;
    case "working":
      return resolveThreadWorkingStartedAt(thread);
    case "waiting":
      return thread.latestRun?.completedAt ?? null;
    default:
      return thread.latestRun?.completedAt ?? thread.updatedAt;
  }
}

/** The threads the sidebar lists as open, without the main ones. */
export function openSessions(input: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly now: string;
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly mainKeys: ReadonlySet<string>;
}): ReadonlyArray<EnvironmentThreadShell> {
  const { pinnedThreads, activeThreads, workingThreads } = partitionThreadList(input);
  return [...pinnedThreads, ...activeThreads, ...workingThreads]
    .filter((thread) => !input.mainKeys.has(threadKeyOf(thread)))
    .toSorted(
      (left, right) =>
        SESSION_STATES.indexOf(sessionStateOf(left)) -
          SESSION_STATES.indexOf(sessionStateOf(right)) ||
        time(sessionTimeOf(right)) - time(sessionTimeOf(left)),
    );
}

/** What a thread waits with; it changes once something new came to it. */
const waitOf = (thread: EnvironmentThreadShell): string =>
  `${sessionStateOf(thread)} ${sessionTimeOf(thread)}`;

/**
 * The next of the threads that wait: one that is new, in their order, or else the one left the
 * longest ago. A question goes on waiting once it was left, so each comes before any comes again.
 */
export function nextWaiting({
  waiting,
  hereKey,
  passed,
}: {
  readonly waiting: ReadonlyArray<EnvironmentThreadShell>;
  /** The thread the keyboard is in. */
  readonly hereKey: string | null;
  /** Those already gone past, the latest last, by thread key, and what each waited with. */
  readonly passed: ReadonlyMap<string, string>;
}): {
  readonly next: EnvironmentThreadShell | undefined;
  readonly passed: ReadonlyMap<string, string>;
} {
  const waits = new Map(waiting.map((thread) => [threadKeyOf(thread), waitOf(thread)]));
  const others = [...waits.keys()].filter((key) => key !== hereKey);
  const nextKey =
    others.find((key) => passed.get(key) !== waits.get(key)) ??
    [...passed.keys()].find((key) => others.includes(key));
  const turns = new Map(passed);
  for (const key of [hereKey, nextKey]) {
    const wait = waits.get(key ?? "");
    if (!key || wait === undefined) continue;
    turns.delete(key);
    turns.set(key, wait);
  }
  return { next: waiting.find((thread) => threadKeyOf(thread) === nextKey), passed: turns };
}

/** Puts items in the held order; those that came since go last. */
export function holdOrder<T>(
  items: ReadonlyArray<T>,
  held: ReadonlyArray<string> | null,
  keyOf: (item: T) => string,
): ReadonlyArray<T> {
  if (held === null) return items;
  const place = new Map(held.map((key, index) => [key, index]));
  const placeOf = (item: T) => place.get(keyOf(item)) ?? held.length;
  return items.toSorted((left, right) => placeOf(left) - placeOf(right));
}

const isListed = (thread: EnvironmentThreadShell): boolean =>
  thread.archivedAt === null && thread.deletedAt === null && isListedThreadLineage(thread.lineage);

/**
 * The one thread every project is run from: the pinned one titled exactly "Main". The last one
 * chosen keeps the place when several are, and after it is renamed or unpinned. Any other may bear
 * that name by chance.
 */
export function pickMainThread(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  chosenKey: string | null,
): EnvironmentThreadShell | null {
  const listed = threads.filter(isListed);
  const chosen = (thread: EnvironmentThreadShell) => threadKeyOf(thread) === chosenKey;
  return (
    listed
      .filter(
        (thread) =>
          /^\s*main\s*$/i.test(thread.title) && (thread.pinnedAt !== null || chosen(thread)),
      )
      .toSorted(
        (left, right) =>
          Number(right.pinnedAt !== null) - Number(left.pinnedAt !== null) ||
          Number(chosen(right)) - Number(chosen(left)) ||
          time(right.createdAt) - time(left.createdAt),
      )[0] ??
    listed.find(chosen) ??
    null
  );
}

/**
 * The main threads projects have of their own, by project group key: a listed thread of the project
 * titled like "Main · Website", the pinned one first. The one last chosen keeps the place after it is
 * renamed, and for as long as its own environment cannot tell whether it is still there. Once that
 * environment is gone from the app, the next one the project has takes over.
 */
export function pickProjectMains(input: {
  readonly groups: ReadonlyArray<
    Pick<SidebarProjectSnapshot, "projectKey" | "memberProjectRefs" | "isScratch">
  >;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly mainKey: string | null;
  readonly chosen: Readonly<Record<string, string>>;
  readonly isLive: (threadKey: string) => boolean;
  readonly isGone: (threadKey: string) => boolean;
}): Readonly<Record<string, string>> {
  const chosenKeys = new Set(Object.values(input.chosen));
  const isTitled = (thread: EnvironmentThreadShell) => /^\s*main\s*·/i.test(thread.title);
  const candidates = input.threads
    .filter(isListed)
    .map((thread) => ({ thread, key: threadKeyOf(thread) }))
    .filter(
      ({ thread, key }) => key !== input.mainKey && (isTitled(thread) || chosenKeys.has(key)),
    );
  const picked: Record<string, string> = Object.fromEntries(
    Object.entries(input.chosen).filter(([, key]) => !input.isLive(key)),
  );
  for (const group of input.groups) {
    const kept = picked[group.projectKey];
    if (group.isScratch || (kept !== undefined && !input.isGone(kept))) continue;
    const chosenKey = input.chosen[group.projectKey];
    const [first] = candidates
      .filter(
        ({ thread, key }) =>
          isInProjectGroup(group, thread) && (isTitled(thread) || key === chosenKey),
      )
      .toSorted(
        (left, right) =>
          Number(isTitled(right.thread)) - Number(isTitled(left.thread)) ||
          Number(right.thread.pinnedAt !== null) - Number(left.thread.pinnedAt !== null) ||
          Number(right.key === chosenKey) - Number(left.key === chosenKey) ||
          time(right.thread.createdAt) - time(left.thread.createdAt),
      );
    if (first) picked[group.projectKey] = first.key;
  }
  return picked;
}

const LINK_MARK = "\uE000";
const ARROW_LINE = new RegExp(`^[ \\t*_-]*→[^\\n${LINK_MARK}]*${LINK_MARK}(\\d+)`, "gm");

const onlyLink = (links: ReadonlyArray<ThreadLink>): ThreadLink | null =>
  new Set(links.map(({ environmentId, threadId }) => `${environmentId}:${threadId}`)).size === 1
    ? links[0]!
    : null;

/** The thread a message shows beside it: on its last line that starts with an arrow, else its only link. */
export function pointedThread(message: string): ThreadLink | null {
  const links: ThreadLink[] = [];
  const marked = replaceThreadLinks(message, (link) => `${LINK_MARK}${links.push(link) - 1}`);
  const last = [...marked.matchAll(ARROW_LINE)].at(-1);
  return last === undefined ? onlyLink(links) : (links[Number(last[1])] ?? null);
}

/** The calls with which one thread works on another. Reading one is not among them. */
const WORKING_CALLS: ReadonlySet<string | null> = new Set([
  "create_threads",
  "t3_thread_launch",
  "t3_thread_send",
  "t3_thread_send_attachments",
]);
const isAnswer = Schema.is(Schema.Struct({ action: Schema.Literal("respond") }));
const threadInput = Schema.decodeUnknownOption(
  Schema.Struct({ environmentId: Schema.optional(EnvironmentId), threadId: ThreadId }),
);

/** Whether the main thread went on to another thread here: its words point to one, or it did something there. */
export function movesToThread(item: OrchestrationV2TurnItem): boolean {
  if (item.type === "assistant_message")
    return !item.streaming && pointedThread(item.text) !== null;
  if (item.type !== "dynamic_tool" || item.status !== "completed") return false;
  const call = resolveT3McpToolId(item.toolName);
  return WORKING_CALLS.has(call) || (call === "t3_pending_request" && isAnswer(item.input));
}

/** The thread it went on to. A call that started it says so only in its result. */
export function movedToThread(item: OrchestrationV2TurnItem): ThreadLink | null {
  if (item.type === "assistant_message") return pointedThread(item.text);
  if (item.type !== "dynamic_tool") return null;
  const input = Option.getOrNull(threadInput(item.input));
  if (input !== null)
    return { environmentId: input.environmentId ?? null, threadId: input.threadId };
  const links: ThreadLink[] = [];
  replaceThreadLinks(turnItemOutputText(item) ?? "", (link) => {
    links.push(link);
    return undefined;
  });
  return onlyLink(links);
}

export interface SessionWords {
  readonly text: string;
  /** A command or an error reads to the letter; anything else is Markdown. */
  readonly literal: boolean;
}

function wordsOf(item: OrchestrationV2TurnItem): SessionWords | null {
  const isOpen =
    item.status === "pending" || item.status === "waiting" || item.status === "running";
  switch (item.type) {
    case "assistant_message":
      return { text: item.text, literal: false };
    case "user_input_request":
      return isOpen
        ? { text: item.questions.map(({ question }) => question).join("\n\n"), literal: false }
        : null;
    case "approval_request":
      return isOpen ? { text: item.prompt ?? item.reason ?? "", literal: true } : null;
    case "error":
      return { text: item.failure.message, literal: true };
    default:
      return null;
  }
}

/** What a session said last: the question it waits with, what went wrong, or its newest message. */
export function lastWords(
  items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
): SessionWords | null {
  for (const { item } of items.toReversed()) {
    const words = wordsOf(item);
    if (words !== null && words.text.trim() !== "") return words;
  }
  return null;
}
