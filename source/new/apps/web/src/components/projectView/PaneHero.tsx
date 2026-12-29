import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { T, useGT } from "gt-react";
import { ArrowLeftIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { textDirection } from "../../textDirection";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../../workspaceTitlebar";
import { ProjectFavicon } from "../ProjectFavicon";
import { SidebarStageBackdrop, useSidebarStageBackdropVariant } from "../SidebarStageBackdrop";
import { Button } from "../ui/button";
import { windowKeyLabel } from "./windowKeys";

export function ProjectLogo({
  group,
  className,
}: {
  readonly group: SidebarProjectSnapshot;
  readonly className: string;
}) {
  return (
    <ProjectFavicon
      project={group}
      fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
      className={className}
    />
  );
}

/** What the right half lists and what goes on there, over the sidebar's blueprint. */
export function Hero({
  color,
  onBack,
  action,
  logo,
  title,
  counts,
}: {
  readonly color?: ProjectIconColor | undefined;
  /** The way back to all projects; it stands where an open session has its own. */
  readonly onBack?: () => void;
  /** What else the view offers, at the end of the same line. */
  readonly action?: ReactNode;
  readonly logo?: ReactNode;
  readonly title: string;
  readonly counts: ReactNode;
}) {
  const gt = useGT();
  const variant = useSidebarStageBackdropVariant(useEnvironmentIdentificationMode());
  return (
    <div className="drag-region relative flex h-40 shrink-0 flex-col">
      {variant ? <SidebarStageBackdrop variant={variant} color={color} /> : null}
      <div
        className={cn(
          "relative z-10 flex h-(--workspace-topbar-height) shrink-0 items-center px-5",
          COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
        )}
      >
        {onBack ? (
          <Button
            size="sm"
            variant={variant ? "media-navigation" : "ghost-muted"}
            aria-label={gt`Back to all projects`}
            className="relative top-auto -mx-2 translate-y-0"
            onClick={onBack}
          >
            <ArrowLeftIcon aria-hidden />
            <T>All projects</T>
            <kbd className="font-sans text-xs opacity-70">{windowKeyLabel("back")}</kbd>
          </Button>
        ) : null}
        {action ? <span className="ml-auto flex">{action}</span> : null}
      </div>
      <h2
        className={cn(
          "relative z-10 flex items-center gap-3 px-5 text-3xl font-semibold",
          variant && "text-white",
        )}
      >
        {logo}
        <span className="min-w-0 truncate" dir={textDirection(title)}>
          {title}
        </span>
      </h2>
      <div className="relative z-10 mt-auto px-5 pb-4 text-sm text-muted-foreground">{counts}</div>
    </div>
  );
}
