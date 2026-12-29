import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { threadLinkCandidates } from "@t3tools/shared/threadLinks";
import { useRouter } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import { useEffect } from "react";

import { useComposerHandleContext } from "../../composerHandleContext";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useStableCallback } from "../../hooks/useStableCallback";
import { isEditableFocused } from "../../lib/editableFocus";
import { isTerminalFocused } from "../../lib/terminalFocus";
import { useTimelineVisibleTurnItems } from "../../state/entities";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useTurnItemDetail } from "../../state/queries";
import { useEnvironmentQuery } from "../../state/query";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "../chat/composerFocusRedirect";
import { shouldRefocusComposerOnWindowFocus } from "../ChatView.logic";
import { isBesideInUse } from "./besideUse";
import { movedToThread, movesToThread } from "./projectView.logic";
import { useProjectViewStore } from "./projectViewStore";
import { useOpenThread } from "./useProjectView";

const isIn = (half: "main" | "project", element: Element | null | undefined): boolean =>
  element?.closest(`[data-workspace-half="${half}"]`) != null;

/** Half a message, marked text, a terminal or a web page on the right is in use. */
function isUserBusyBeside(): boolean {
  const selection = document.getSelection();
  if (selection?.isCollapsed === false && isIn("project", selection.anchorNode?.parentElement))
    return true;
  const active = document.activeElement;
  if (active === null || !isIn("project", active)) return false;
  if (active.matches("webview, iframe") || isTerminalFocused()) return true;
  const written = "value" in active ? String(active.value) : active.textContent;
  return isEditableFocused(active) && written.trim() !== "";
}

const startedAt = (item: OrchestrationV2TurnItem): number =>
  DateTime.toEpochMillis(item.startedAt ?? item.updatedAt);

/** Written by the user, not by another thread or a schedule. */
const isRequest = (item: OrchestrationV2TurnItem): boolean =>
  item.type === "user_message" && item.createdBy === "user" && item.scheduledTaskId === undefined;

/**
 * Opens beside the main thread the one it went on to last, by its words or by what it did there, so
 * the user follows it from one thing to the next. Each move is followed once; its link stays for
 * later. What the user is at on the right stays, until the main thread is written to again. No model
 * decides here: the thread's own messages and calls do.
 */
export function MainPointer({
  threadRef,
  beside,
}: {
  readonly threadRef: ScopedThreadRef;
  /** The project's half is on screen, with nothing over it. */
  readonly beside: boolean;
}) {
  const router = useRouter();
  const openThread = useOpenThread();
  const composer = useComposerHandleContext();
  const isCoarsePointer = useMediaQuery({ pointer: "coarse" });
  const followedAt = useProjectViewStore((state) => state.followedAt);
  const items = useTimelineVisibleTurnItems(threadRef);
  const move = items.findLast(({ item }) => startedAt(item) > followedAt && movesToThread(item));
  const movedAt = move === undefined ? 0 : startedAt(move.item);
  // A call comes without its result, which names the thread it started.
  const call = useTurnItemDetail(
    move?.item.type === "dynamic_tool"
      ? {
          environmentId: threadRef.environmentId,
          threadId: move.sourceThreadId,
          itemId: move.sourceItemId,
          revision: turnItemDetailRevision(move.item),
        }
      : null,
  ).data?.item;
  const moved = move?.item.type === "dynamic_tool" ? call : move?.item;
  const link = moved ? movedToThread(moved) : null;
  const named = link === null ? [] : threadLinkCandidates(link, threadRef.environmentId);
  // Its own machine knows it, also when it is too old for the sidebar or connects only later.
  const known = useEnvironmentQuery(
    named[0] === undefined
      ? null
      : orchestrationEnvironment.threadLinkMetadata({
          environmentId: named[0].environmentId,
          input: { threadIds: named.map(({ threadId }) => threadId) },
        }),
  ).data;
  const target = named.find(({ threadId }) => known?.[threadId]) ?? null;
  const targetKey = target === null ? null : scopedThreadKey(target);

  const follow = useStableCallback(() => {
    if (target === null || targetKey === scopedThreadKey(threadRef)) return;
    // Its route would put it on the left, in the place of the one the user writes in.
    if (targetKey === useProjectViewStore.getState().mainKey) return;
    useProjectViewStore.setState({ followedAt: movedAt });
    if (!beside || isUserBusyBeside()) return;
    const request = items.findLast(({ item }) => isRequest(item));
    if (isBesideInUse(request === undefined ? 0 : startedAt(request.item))) return;
    if (document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) !== null) return;
    const active = document.activeElement;
    // Once open it no longer counts as waiting, so one taken away unread would be forgotten.
    if (router.latestLocation.state.openedInTurn === true && !isIn("main", active)) return;
    // The answer is written here, so the keyboard does not go down with the thread on the right.
    if (
      !isCoarsePointer &&
      (isIn("project", active) ||
        shouldRefocusComposerOnWindowFocus(active, document.getSelection()))
    )
      composer?.current?.focusAtEnd();
    openThread(target, { openedQuietly: true });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- what the server says about the main thread moves the router
  useEffect(follow, [follow, movedAt, targetKey]);
  return null;
}
