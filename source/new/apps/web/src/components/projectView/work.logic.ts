import type { ThreadStructureTurnItem } from "@t3tools/client-runtime/state/models";
import { turnItemIsWorkspacePreparation } from "@t3tools/client-runtime/state/turn-item-presentation";
import { liveThoughtLine } from "@t3tools/client-runtime/work-log/presentation";
import type {
  OrchestrationV2ConversationMessage,
  OrchestrationV2PlanStep,
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { msg } from "gt-react";

import { commandWork, fileNameOf, type Work, type WorkKind } from "./commandWork";

/** The lines of a session's picture, from the top one down. */
export const LANES = ["write", "run", "read", "think"] as const;
export type Lane = (typeof LANES)[number];

export const LANE_OF: Readonly<Record<WorkKind, Lane>> = {
  write: "write",
  run: "run",
  use: "run",
  help: "run",
  read: "read",
  look: "read",
  search: "read",
  think: "think",
};

export interface WorkStep extends Work {
  readonly id: string;
  readonly runId: string | null;
  /** In epoch milliseconds of the machine it ran on; `to` is null while it goes on. */
  readonly from: number;
  readonly to: number | null;
}

const THE_FILES = msg("the files");
const THE_WEB = msg("the web");

const toolInput = Schema.decodeUnknownOption(
  Schema.Struct({
    file_path: Schema.optional(Schema.String),
    path: Schema.optional(Schema.String),
    url: Schema.optional(Schema.String),
    skill: Schema.optional(Schema.String),
  }),
);

const FILE_TOOLS: Readonly<Record<string, WorkKind>> = {
  Read: "read",
  Edit: "write",
  Write: "write",
  NotebookEdit: "write",
};

/** Calls that keep the list of steps, load a tool or only wait; they are no work of their own. */
const isSilentTool = (tool: string): boolean =>
  /^(ToolSearch|Task(Create|Update|List|Get|Stop|Output)|TodoWrite)$|background_wait$|progress__plan$/.test(
    tool,
  );

function toolWork(item: Extract<OrchestrationV2TurnItem, { type: "dynamic_tool" }>): Work | null {
  const tool = item.toolName ?? "";
  if (isSilentTool(tool)) return null;
  const input = Option.getOrNull(toolInput(item.input));
  const path = input?.file_path ?? input?.path ?? item.viewedImagePath;
  const fileKind = FILE_TOOLS[tool];
  if (fileKind !== undefined)
    return {
      kind:
        fileKind === "read" && /\.(png|jpe?g|webp|gif|heic)$/i.test(path ?? "") ? "look" : fileKind,
      object: path ? { name: fileNameOf(path) } : { words: msg("a file") },
    };
  if (tool === "Grep" || tool === "Glob") return { kind: "search", object: { words: THE_FILES } };
  if (tool === "Skill")
    return {
      kind: "read",
      object: input?.skill ? { name: input.skill } : { words: msg("a skill") },
    };
  if (tool === "advisor") return { kind: "help", object: { words: msg("the advisor") } };
  if (/firecrawl/.test(tool) || tool === "WebSearch" || tool === "WebFetch") {
    const [, host] = /^https?:\/\/(?:www\.)?([^/]+)/.exec(input?.url ?? "") ?? [];
    return { kind: "search", object: host ? { name: host } : { words: THE_WEB } };
  }
  return t3Work(resolveT3McpToolId(tool)) ?? { kind: "use", object: { name: serviceOf(item) } };
}

function t3Work(tool: string | null): Work | null {
  if (tool === null) return null;
  if (/html_preview|screenshot|preview_snapshot/.test(tool))
    return { kind: "look", object: { words: msg("its own page") } };
  if (/thread_(read|list|search)|environment_read|project_list/.test(tool))
    return { kind: "read", object: { words: msg("other sessions") } };
  if (/thread_send/.test(tool))
    return { kind: "write", object: { words: msg("a message to another session") } };
  if (/send_to_user|html_render/.test(tool))
    return { kind: "write", object: { words: msg("a message to you") } };
  if (tool === "pull_request_create")
    return { kind: "write", object: { words: msg("a pull request") } };
  if (tool === "delegate_task") return { kind: "help", object: { words: msg("a helper") } };
  return { kind: "use", object: { name: "T3" } };
}

const serviceOf = (item: Extract<OrchestrationV2TurnItem, { type: "dynamic_tool" }>): string =>
  item.toolSource?.name ??
  (item.toolName ?? "")
    .replace(/^mcp__(claude_ai_)?/, "")
    .split("__")[0]!
    .replaceAll("_", " ");

/** What a step of a session does, by its kind and its object alone; null for one that is no work. */
function workOf(item: ThreadStructureTurnItem): Work | null {
  switch (item.type) {
    case "reasoning":
      return { kind: "think", object: null };
    case "command_execution":
      return turnItemIsWorkspacePreparation(item) ? null : commandWork(item.input);
    case "file_change":
      return { kind: "write", object: { name: fileNameOf(item.fileName) } };
    case "file_search":
      return { kind: "search", object: { words: THE_FILES } };
    case "web_search":
      return { kind: "search", object: { words: THE_WEB } };
    case "subagent":
      return {
        kind: "help",
        object: item.title ? { name: item.title } : { words: msg("a helper") },
      };
    case "dynamic_tool":
      return toolWork(item);
    default:
      return null;
  }
}

const workByItem = new WeakMap<ThreadStructureTurnItem, WorkStep | null>();

function stepOf(item: ThreadStructureTurnItem): WorkStep | null {
  const known = workByItem.get(item);
  if (known !== undefined) return known;
  const work = item.startedAt === null ? null : workOf(item);
  const isOpen =
    item.status === "running" || item.status === "pending" || item.status === "waiting";
  const step =
    work === null || item.startedAt === null
      ? null
      : {
          ...work,
          id: item.id,
          runId: item.runId,
          from: DateTime.toEpochMillis(item.startedAt),
          to: isOpen ? null : DateTime.toEpochMillis(item.completedAt ?? item.startedAt),
        };
  workByItem.set(item, step);
  return step;
}

/** What a session did, step by step, as far as its messages are loaded. No step needs their text. */
export const workSteps = (
  items: ReadonlyArray<{ readonly item: ThreadStructureTurnItem }>,
): ReadonlyArray<WorkStep> =>
  items.flatMap(({ item }) => stepOf(item) ?? []).toSorted((left, right) => left.from - right.from);

/** What a session does this moment. */
export interface Doing extends Work {
  /** How many steps of this kind it takes at once. */
  readonly count: number;
  /** When it began, in epoch milliseconds of its machine. */
  readonly since: number | null;
}

/** Files read within this time of each other are read together. */
const TOGETHER_MS = 2500;

/** The step that is open in a run; between two of them nothing is written down, and it thinks. */
export function doingIn(steps: ReadonlyArray<WorkStep>, startedAt: number | null): Doing {
  const at = steps.findLastIndex(({ to }) => to === null);
  const step = steps[at];
  if (step === undefined)
    return {
      kind: "think",
      object: null,
      count: 1,
      since: Math.max(startedAt ?? 0, ...steps.map(({ to }) => to ?? 0)) || null,
    };
  let first = at;
  while (
    steps[first - 1]?.kind === step.kind &&
    steps[first]!.from - steps[first - 1]!.from <= TOGETHER_MS
  )
    first--;
  return { kind: step.kind, object: step.object, count: at - first + 1, since: step.from };
}

/** Its last thought, in one line. */
export function lastThought(items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>): string | null {
  for (const { item } of items.toReversed()) {
    if (item.type !== "reasoning") continue;
    const line = liveThoughtLine(item.text);
    if (line !== "") return line;
  }
  return null;
}

export interface Stage {
  readonly name: string;
  readonly done: number;
  readonly total: number;
  /** Whether it says itself that it is at this one. */
  readonly running?: boolean;
}

/** The way of a session to its goal, by the stages it wrote down itself. */
export interface Route {
  /** Null when it wrote stages and no goal. */
  readonly goal: string | null;
  readonly stages: ReadonlyArray<Stage>;
  readonly done: number;
  readonly total: number;
  /** The stage it is in, counted from 0; null once all of them are done. */
  readonly here: number | null;
  /** The part of the way behind it, from 0 to 1. */
  readonly place: number;
  /** The run that wrote it. */
  readonly runId: string | null;
}

const GOAL = /^\s*(?:cilj|goal)\s*:\s*/i;
const STAGED = /^([^:]{1,24}):\s+\S/;

function routeOf(
  goal: string | null,
  stages: ReadonlyArray<Stage>,
  runId: string | null,
): Route | null {
  if (stages.length === 0) return null;
  const sum = (key: "done" | "total") => stages.reduce((all, stage) => all + stage[key], 0);
  const isOpen = ({ done, total }: Stage) => done < total;
  // One left for later does not hold the light back.
  const running = stages.findIndex((stage) => stage.running && isOpen(stage));
  const open = running < 0 ? stages.findIndex(isOpen) : running;
  const stage = stages[open];
  return {
    goal,
    stages,
    done: sum("done"),
    total: sum("total"),
    here: stage === undefined ? null : open,
    // Half a step past the last one done, so the light stands inside its stage.
    place: stage === undefined ? 1 : (open + (stage.done + 0.5) / stage.total) / stages.length,
    runId,
  };
}

/**
 * The way a list of steps describes: the last one that starts with "Cilj:" or "Goal:" is the goal,
 * those after it are its stages. Steps such as "Build: compile" and "Build: link" are one stage.
 */
export function routeOfSteps(
  steps: ReadonlyArray<Pick<OrchestrationV2PlanStep, "text" | "status">>,
  runId: string | null,
): Route | null {
  const goalAt = steps.findLastIndex(({ text }) => GOAL.test(text));
  const goal = goalAt < 0 ? null : steps[goalAt]!.text.replace(GOAL, "").trim();
  const after = steps.slice(goalAt + 1);
  const before = steps.slice(0, Math.max(0, goalAt));
  // The only goal may come last; one that follows another starts without stages.
  const own = after.length > 0 || before.some(({ text }) => GOAL.test(text)) ? after : before;
  const stages: Stage[] = [];
  for (const { text, status } of own) {
    const name = (STAGED.exec(text)?.[1] ?? text).trim();
    const done = status === "completed" ? 1 : 0;
    const running = status === "running";
    const last = stages.at(-1);
    if (last?.name === name)
      stages[stages.length - 1] = {
        name,
        done: last.done + done,
        total: last.total + 1,
        running: last.running || running,
      };
    else stages.push({ name, done, total: 1, running });
  }
  return routeOf(goal, stages, runId);
}

const stagedPlan = Schema.decodeUnknownOption(
  Schema.Struct({
    title: Schema.optional(Schema.String),
    stages: Schema.Array(
      Schema.Struct({ name: Schema.String, total: Schema.Number, done: Schema.Number }),
    ),
  }),
);

function routeOfItem(item: OrchestrationV2TurnItem): Route | null {
  if (item.type === "todo_list") return routeOfSteps(item.steps, item.runId);
  if (item.type !== "dynamic_tool" || item.toolName !== "mcp__progress__plan") return null;
  const plan = Option.getOrNull(stagedPlan(item.input));
  return plan && routeOf(plan.title?.trim() || null, plan.stages, item.runId);
}

/** A way walked to its end is over once the session went on to something else. */
export const currentRoute = (route: Route | null, latestRunId: string | null): Route | null =>
  route?.here === null && route.runId !== latestRunId ? null : route;

/** A list of steps keeps its place in the turn while it changes, so its time says which is newest. */
function newestRoute(
  items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
  type: OrchestrationV2TurnItem["type"],
): Route | null {
  let newest: Route | null = null;
  let newestAt = 0;
  for (const { item } of items) {
    if (item.type !== type) continue;
    const at = DateTime.toEpochMillis(item.updatedAt);
    const route = at < newestAt ? null : routeOfItem(item);
    if (route === null) continue;
    newest = route;
    newestAt = at;
  }
  return newest;
}

/**
 * The way a session is on now, by its messages; null without one. A plan drawn with a tool of the
 * user's own counts only where the session keeps no list, or the card would say something else.
 */
export const routeIn = (
  items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
  latestRunId: string | null,
): Route | null =>
  currentRoute(newestRoute(items, "todo_list"), latestRunId) ??
  currentRoute(newestRoute(items, "dynamic_tool"), latestRunId);

export interface Request {
  readonly text: string;
  readonly at: number;
}

/**
 * What a Main passes on, and a bare "go on" after a restart: they go on with a request, they are
 * none. In English and in Slovenian, the languages this window is used in so far.
 */
const PASSED_ON =
  /^(?:Od Main\b|Main tukaj\b|Tool loaded\b|(?:Nadaljuj|Continue)(?:[.!]?$|,? (?:kjer|od|from|where)\b))/i;
const QUOTED_WORDS = /»([^«]{12,})«/;

type Asking = Pick<
  Extract<OrchestrationV2TurnItem, { type: "user_message" }>,
  "text" | "senderThreadId" | "linkedSender" | "idleCompaction"
> & { readonly at: DateTime.Utc };

/** The newest the user wrote, or the user's words that another session passed on, or else the newest. */
function newestRequest(askings: ReadonlyArray<Asking>): Request | null {
  let passedOn: Request | null = null;
  for (const asking of askings.toReversed()) {
    const text = asking.text
      .replace(/<(\w[\w-]*)[^>]*>[\s\S]*?<\/\1>/g, " ")
      // What T3 sets before the words, such as "[Image: 3800x2140]".
      .replace(/^(?:\s*\[[^\]\n]*\])+/, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (text === "" || asking.idleCompaction !== undefined) continue;
    const at = DateTime.toEpochMillis(asking.at);
    const isFromSession = asking.senderThreadId !== undefined || asking.linkedSender !== undefined;
    if (!isFromSession && !PASSED_ON.test(text)) return { text, at };
    const [, quoted] = QUOTED_WORDS.exec(text) ?? [];
    if (quoted !== undefined) return { text: quoted.trim(), at };
    passedOn ??= { text, at };
  }
  return passedOn;
}

/** What the session was asked for last. In a long turn that is further back than its loaded steps. */
export const lastRequest = (
  items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
  messages: ReadonlyArray<OrchestrationV2ConversationMessage> = [],
): Request | null =>
  newestRequest(
    items.flatMap(({ item }) =>
      item.type === "user_message" ? [{ ...item, at: item.startedAt ?? item.updatedAt }] : [],
    ),
  ) ??
  newestRequest(
    messages.flatMap((message) =>
      message.role === "user" ? [{ ...message, at: message.createdAt }] : [],
    ),
  );

/** Since when it waits for an answer, as far as its messages say. */
export function askedAt(items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>): number | null {
  for (const { item } of items.toReversed()) {
    if (item.type !== "approval_request" && item.type !== "user_input_request") continue;
    if (item.startedAt !== null && item.completedAt === null)
      return DateTime.toEpochMillis(item.startedAt);
  }
  return null;
}

/** A stretch of work, in epoch milliseconds; `to` is null while it goes on. */
export interface Stretch {
  readonly from: number;
  readonly to: number | null;
}

/** Messages that waited for the run before them overlap with it; together they are one stretch. */
export function joinStretches(stretches: ReadonlyArray<Stretch>): ReadonlyArray<Stretch> {
  const joined: Stretch[] = [];
  for (const { from, to } of stretches.toSorted((left, right) => left.from - right.from)) {
    const last = joined.at(-1);
    if (last === undefined || (last.to !== null && from > last.to + 1000))
      joined.push({ from, to });
    else
      joined[joined.length - 1] = {
        from: last.from,
        to: last.to === null || to === null ? null : Math.max(last.to, to),
      };
  }
  return joined;
}
