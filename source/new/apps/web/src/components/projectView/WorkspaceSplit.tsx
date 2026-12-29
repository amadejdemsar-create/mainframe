import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { Outlet, useMatches } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { NarrowThreadContext } from "../../hooks/useRightPanelSheetLayout";
import { useSidebarProjectGroups } from "../../hooks/useSidebarProjectGroups";
import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { useThreadPopout } from "../../threadPopoutStore";
import type { ThreadRouteTarget } from "../../threadRoutes";
import { ChatHeaderLeadingContext, PanelLeadingContext } from "../chat/chatLayoutContext";
import { ThreadRouteView } from "../ThreadRouteView";
import { besideUseProps, useNoticeOpening } from "./besideUse";
import { MainPane } from "./MainPane";
import { MainStart } from "./MainStart";
import { BackToProject, BackToSessions, ProjectPane } from "./ProjectPane";
import { putMainOnLeft, useProjectViewStore } from "./projectViewStore";
import { mainShareStyle, mainWidthOf, MIN_HALF, SplitHandle } from "./SplitHandle";
import { SplitKeys } from "./SplitKeys";
import { useKeepTileColors } from "./tileColors";
import {
  useKeepProjectMains,
  useMainPanelShown,
  useMainThread,
  useShownProject,
} from "./useProjectView";

/** A session and its own panel need this much beside each other, in pixels. */
const MIN_WITH_PANEL = 720;

/**
 * A main thread in the middle for as long as the window is open, the one of all projects or one
 * project's own, or the button that makes the first one. Beside it stand all projects, one
 * project's sessions, or the session the route names.
 */
export function WorkspaceSplit({
  shownTarget,
  modalOpen,
}: {
  readonly shownTarget: ThreadRouteTarget | null;
  /** Settings or Usage is open over what was there. */
  readonly modalOpen: boolean;
}) {
  const main = useMainThread();
  const mainKey = main ? scopedThreadKey(main) : null;
  const groups = useSidebarProjectGroups();
  useKeepProjectMains(groups, mainKey);
  useKeepTileColors(groups);
  const ownKey = useProjectViewStore(({ projectMains, scopeKey }) =>
    scopeKey === null ? undefined : projectMains[scopeKey],
  );
  const leftKey = mainKey === null ? null : (ownKey ?? mainKey);
  const left = leftKey === null ? null : parseScopedThreadKey(leftKey);
  const poppedOut = useThreadPopout(left) !== undefined;
  const startShown = useProjectViewStore((state) => state.startShown);
  const routeKey = shownTarget?.kind === "server" ? scopedThreadKey(shownTarget.threadRef) : null;
  const routesToMain = mainKey !== null && routeKey === mainKey;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- links, the palette and notifications open it by its route
  useEffect(() => {
    if (routesToMain) putMainOnLeft(null);
  }, [routesToMain]);
  const onIndex = useMatches({
    select: (matches) => matches.some((match) => match.routeId === "/_chat/"),
  });
  const share = useProjectViewStore((state) => state.mainShare);
  const [rowWidth, setRowWidth] = useState<number | null>(null);
  const [measure] = useState(
    () => (row: HTMLDivElement | null) =>
      row === null ? undefined : observeResize(row, () => setRowWidth(row.clientWidth)),
  );
  const wide = rowWidth === null || rowWidth >= 2 * MIN_HALF;

  // Without a main thread its place stays, empty until it is certain that there is none.
  const inMiddle = !poppedOut;
  const onMain =
    inMiddle &&
    (left === null ? startShown && shownTarget === null : routesToMain || routeKey === leftKey);
  const target = onMain ? null : shownTarget;
  const project = useShownProject(groups, target);
  // Every other page, such as Issues, covers both halves.
  const onPage = shownTarget === null && !modalOpen && !onIndex;
  const beside = inMiddle && wide && !onPage;
  const covered = !beside && !(onMain && !wide);
  const projectShown = !onPage && (beside || !onMain);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the sidebar is outside this tree and marks what is on screen
  useEffect(() => {
    if (!projectShown) return;
    useProjectViewStore.setState({ projectShown: true });
    return () => {
      useProjectViewStore.setState({ projectShown: false });
    };
  }, [projectShown]);
  const [panelPlace, setPanelPlace] = useState<HTMLElement | null>(null);
  const panelShown = useMainPanelShown(beside ? leftKey : null, target);
  useNoticeOpening(target?.kind === "draft" ? target.draftId : target && routeKey, panelShown);
  const narrow =
    beside && rowWidth !== null && rowWidth - mainWidthOf(share, rowWidth) < MIN_WITH_PANEL;

  return (
    <div
      ref={measure}
      className="relative flex min-w-0 flex-1"
      style={mainShareStyle(share) as React.CSSProperties}
    >
      {left === null ? (
        <MainStart
          isMissing={main === null}
          covered={covered}
          background={modalOpen}
          className={cn(
            wide ? "w-(--main-width)" : "w-full",
            !beside && "absolute inset-y-0 left-0",
          )}
        />
      ) : inMiddle ? (
        <PanelLeadingContext value={beside ? <BackToProject group={project} /> : null}>
          <MainPane
            key={leftKey}
            threadRef={left}
            covered={covered}
            background={modalOpen}
            alone={target === null || panelShown}
            panelPlace={beside ? (panelShown ? panelPlace : null) : covered ? null : "sheet"}
            className={cn(
              wide ? "w-(--main-width)" : "w-full",
              !beside && "absolute inset-y-0 left-0",
            )}
          />
        </PanelLeadingContext>
      ) : null}
      {/* Beside the main thread, a header here starts clear of the window's own buttons. */}
      <div
        {...besideUseProps}
        data-workspace-half="project"
        className={cn(
          "flex min-w-0 flex-1",
          beside && "[--workspace-titlebar-content-left:--spacing(5)]",
        )}
      >
        {panelShown ? (
          <div
            ref={setPanelPlace}
            data-testid="main-panel"
            data-workspace-half="main"
            inert={modalOpen}
            className="flex h-svh min-h-0 min-w-0 flex-1 overflow-hidden [--workspace-titlebar-content-left:--spacing(2)] md:h-dvh"
          />
        ) : target ? (
          <NarrowThreadContext value={narrow}>
            <ChatHeaderLeadingContext value={<BackToSessions group={project} />}>
              <ThreadRouteView target={target} background={modalOpen} />
            </ChatHeaderLeadingContext>
          </NarrowThreadContext>
        ) : onPage ? (
          <Outlet />
        ) : projectShown ? (
          <ProjectPane groups={groups} group={project} background={modalOpen} />
        ) : null}
      </div>
      {beside ? <SplitHandle /> : null}
      <SplitKeys
        groups={groups}
        project={project}
        panelShown={panelShown}
        width={beside ? rowWidth : null}
      />
    </div>
  );
}
