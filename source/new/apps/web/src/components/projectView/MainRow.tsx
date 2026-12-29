import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { NetworkIcon } from "lucide-react";

import { contextMenuSourceOf } from "../../contextMenuSource";
import { useSidebarProjectGroups } from "../../hooks/useSidebarProjectGroups";
import { useThreadActionMenu } from "../../hooks/useThreadActionMenu";
import { cn } from "../../lib/utils";
import { useQuietThreadShell } from "../../state/entities";
import { textDirection } from "../../textDirection";
import { useSidebar } from "../ui/sidebar";
import { isInProjectGroup, isQuiet, sessionStateOf, workspaceRootOf } from "./projectView.logic";
import { useProjectViewStore, useShownMainKey } from "./projectViewStore";
import { RowEnd, SessionLine, StatusMark } from "./SessionStatus";
import { useShowMain } from "./useProjectView";

/** The row of all projects' main thread, over every project in the sidebar. */
export function MainRow({ jumpLabel }: { readonly jumpLabel: string | null }) {
  const mainKey = useProjectViewStore((state) => state.mainKey);
  const threadRef = mainKey === null ? null : parseScopedThreadKey(mainKey);
  const shownKey = useShownMainKey();
  const shown = shownKey !== null && shownKey === mainKey;
  return <OpenMainButton threadRef={threadRef} shown={shown} jumpLabel={jumpLabel} />;
}

function OpenMainButton({
  threadRef,
  shown,
  jumpLabel,
}: {
  /** Null until there is a main thread; the row then leads to the button that makes one. */
  readonly threadRef: ScopedThreadRef | null;
  readonly shown: boolean;
  readonly jumpLabel: string | null;
}) {
  const gt = useGT();
  const thread = useQuietThreadShell(threadRef);
  const group = useSidebarProjectGroups().find(
    (entry) => thread !== null && isInProjectGroup(entry, thread),
  );
  const showMain = useShowMain();
  const { isMobile, setOpenMobile } = useSidebar();
  const { openMenu } = useThreadActionMenu({
    threadRef,
    projectCwd: group && thread ? workspaceRootOf(group, thread) : null,
    canShareWithGuest: false,
  });
  const title = thread?.title ?? gt`Main`;
  const state = thread === null ? "done" : sessionStateOf(thread);
  return (
    // The sidebar's art ends behind this row, so a coloured row gets the sidebar's own surface.
    <div
      className={cn(
        "mt-2 rounded-(--control-radius)",
        shown ? "bg-sidebar surface-grain" : "hover:bg-sidebar hover:surface-grain",
      )}
    >
      <button
        type="button"
        data-testid="main-row"
        aria-current={shown || undefined}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          showMain(null);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          openMenu({ x: event.clientX, y: event.clientY }, contextMenuSourceOf(event));
        }}
        className={cn(
          "flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          shown && "bg-sidebar-row-active hover:bg-sidebar-row-active",
        )}
      >
        {/* As wide as a project's logo, so the names stand in one column. */}
        <span className="flex w-5 shrink-0 justify-center">
          <NetworkIcon aria-hidden className="size-4 text-sidebar-foreground" />
        </span>
        <span
          className="min-w-0 flex-1 truncate text-base font-semibold text-sidebar-foreground"
          dir={textDirection(title)}
        >
          {title}
        </span>
        {thread === null || isQuiet(state) ? null : (
          <StatusMark state={state}>
            {/* As wide as a project's number, so the dots stand in one column. */}
            <span aria-hidden className="invisible">
              1
            </span>
            <span className="sr-only">
              <SessionLine thread={thread} />
            </span>
          </StatusMark>
        )}
        <RowEnd jumpLabel={jumpLabel} />
      </button>
    </div>
  );
}
