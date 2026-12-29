import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { useEffect, useRef } from "react";

import { ComposerHandleContext, useComposerHandleContext } from "../../composerHandleContext";
import { cn } from "../../lib/utils";
import { useQuietThreadShell } from "../../state/entities";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../../workspaceTitlebar";
import { BackgroundThreadContext, HiddenThreadContext } from "../chat/backgroundThread";
import { ChatHeader } from "../chat/ChatHeader";
import type { ChatComposerHandle } from "../chat/ChatComposer";
import { ChatHeaderLeadingContext } from "../chat/chatLayoutContext";
import { openThreadFind } from "../chat/threadFindStore";
import ChatView from "../ChatView";
import { MainPointer } from "./MainPointer";
import { sessionStateOf } from "./projectView.logic";
import { useProjectViewStore } from "./projectViewStore";
import { StatusDot } from "./SessionStatus";

/** A main thread's half. It stays mounted while another page or half covers it. */
export function MainPane({
  threadRef,
  covered,
  background,
  alone,
  panelPlace,
  className,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly covered: boolean;
  /** Settings or Usage is open over the window. */
  readonly background: boolean;
  /** No other chat is open, so what is typed outside both halves is meant for this one. */
  readonly alone: boolean;
  /** Where its files, diffs, browser and terminals open; null while they have no place. */
  readonly panelPlace: HTMLElement | "sheet" | null;
  readonly className: string;
}) {
  const gt = useGT();
  const thread = useQuietThreadShell(threadRef);
  const windowComposer = useComposerHandleContext();
  const ownComposer = useRef<ChatComposerHandle | null>(null);
  const hidden = covered || background;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- notifications are raised outside React and skip a thread that is on screen
  useEffect(() => {
    if (hidden) return;
    useProjectViewStore.setState({ mainShown: true });
    return () => {
      useProjectViewStore.setState({ mainShown: false });
    };
  }, [hidden]);
  return (
    <section
      data-testid="main-pane"
      data-workspace-half="main"
      inert={hidden}
      className={cn(
        "flex h-svh min-h-0 min-w-0 shrink-0 flex-col overflow-hidden bg-background md:h-dvh",
        covered && "invisible",
        className,
      )}
    >
      <header
        className={cn(
          "drag-region flex h-(--workspace-topbar-height) shrink-0 items-center px-3 sm:px-5",
          COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
        )}
      >
        {thread === null ? null : (
          <ChatHeaderLeadingContext value={<StatusDot state={sessionStateOf(thread)} />}>
            <ChatHeader
              activeThreadEnvironmentId={threadRef.environmentId}
              activeThreadId={threadRef.threadId}
              activeThreadTitle={thread.title}
              isServerThread
              activeProject={null}
              originTitle={null}
              originDescription={null}
              onOpenOrigin={() => {}}
              onFindInThread={(ref) => openThreadFind(scopedThreadKey(ref))}
              rightPanelOpen
            />
          </ChatHeaderLeadingContext>
        )}
      </header>
      {thread === null ? (
        <p className="p-5 text-sm text-muted-foreground" role="status">
          {gt`Loading the thread…`}
        </p>
      ) : (
        <div
          data-side-chat-pane={threadRef.threadId}
          data-main-pane
          className="flex min-h-0 flex-1 flex-col"
        >
          <BackgroundThreadContext value={hidden || !alone}>
            <HiddenThreadContext value={hidden}>
              <ComposerHandleContext value={alone ? windowComposer : ownComposer}>
                <MainPointer threadRef={threadRef} beside={!hidden && panelPlace !== "sheet"} />
                <ChatView
                  environmentId={threadRef.environmentId}
                  threadId={threadRef.threadId}
                  routeKind="server"
                  embedded={{
                    hostRef: threadRef,
                    ownPanel: panelPlace,
                    placeholder: gt`Message ${{ title: thread.title }}`,
                  }}
                />
              </ComposerHandleContext>
            </HiddenThreadContext>
          </BackgroundThreadContext>
        </div>
      )}
    </section>
  );
}
