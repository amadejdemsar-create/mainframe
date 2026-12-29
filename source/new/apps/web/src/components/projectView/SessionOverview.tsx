import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { useGT } from "gt-react";
import { type ComponentProps, type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { textDirection } from "../../textDirection";
import { PreviewCard, PreviewCardTrigger } from "../ui/preview-card";
import { GoalFlag, SmallPath } from "./GoalPath";
import { MachineMark } from "./MachineMark";
import { SessionHours } from "./ProjectOverview";
import { CARD_DELAYS, roomLeftOf, SessionCard, useCardOpen } from "./ProjectPreview";
import { sessionStateOf, threadKeyOf } from "./projectView.logic";
import { useSessionDoing, useSessionRoute } from "./sessionHistory";
import { NowGlyph, useNow } from "./SessionNow";
import { SessionTime } from "./SessionStatus";
import type { Route } from "./work.logic";

interface SessionOverviewRowProps extends ComponentProps<"button"> {
  readonly thread: EnvironmentThreadShell;
  readonly group: SidebarProjectSnapshot;
  readonly color: ProjectIconColor | undefined;
  /** Stands before its title. */
  readonly mark?: ReactNode;
  /** Said instead of what it is at. */
  readonly note?: string | null;
}

/**
 * One session of a project over the last hours: what it does this moment, the goal it works towards,
 * its work up to now and the way it still has. Resting on it shows it up close.
 */
export function SessionOverviewRow({
  thread,
  group,
  color,
  mark,
  note = null,
  className,
  onClick,
  ...props
}: SessionOverviewRowProps) {
  const card = useCardOpen(`session:${threadKeyOf(thread)}`);
  const [room, setRoom] = useState(0);
  const state = sessionStateOf(thread);
  const route = useSessionRoute(thread);
  const doing = useSessionDoing(thread, state === "working");
  const now = useNow({ thread, state, doing, endedAt: null });
  return (
    <PreviewCard
      open={card.open}
      onOpenChange={(open, details) => {
        const { reason, event, trigger } = details;
        // The keyboard comes to a list on its first row; only going on from there asks for a card.
        const arrives =
          reason === "trigger-focus" &&
          !(
            event instanceof FocusEvent &&
            event.relatedTarget instanceof Element &&
            event.relatedTarget.closest("ul") === trigger?.closest("ul")
          );
        const width = open && trigger ? roomLeftOf(trigger) : null;
        if (width !== null) setRoom(width);
        card.onOpenChange(open && width !== null && !arrives, details);
      }}
    >
      <PreviewCardTrigger
        {...CARD_DELAYS}
        render={
          <button
            type="button"
            {...props}
            data-project-art={color}
            data-state={state}
            className={cn("pv pv-project pv-state pv-row pv-session", className)}
            onPointerEnter={card.onPointerEnter}
            onPointerMove={card.onPointerMove}
            onClick={(event) => {
              card.close();
              onClick?.(event);
            }}
          >
            <NowGlyph now={now} className="pv-tile" />
            <span className="pv-who">
              <span className="flex gap-2.5">
                {mark}
                <span
                  className="line-clamp-3 min-w-0 flex-1 text-base leading-5.5 font-semibold wrap-break-word"
                  dir={textDirection(thread.title)}
                >
                  {thread.title}
                </span>
                <MachineMark environmentId={thread.environmentId} iconOnly className="h-5.5" />
              </span>
              <span className="pv-at">
                {note === null ? (
                  <span key={now.key} className="pv-at-now">
                    <b>{now.verb}</b>
                    {now.object === "" ? null : <span className="truncate">{now.object}</span>}
                  </span>
                ) : (
                  <span className="pv-at-now">{note}</span>
                )}
                <span className="pv-at-time">
                  <SessionTime thread={thread} />
                </span>
              </span>
              <span className="pv-towards">
                <Towards thread={thread} route={route} />
              </span>
            </span>
            <SessionHours thread={thread} />
            {route === null ? null : (
              <>
                <Progress route={route} />
                <SmallPath route={route} />
              </>
            )}
          </button>
        }
      />
      <SessionCard thread={thread} group={group} width={room} />
    </PreviewCard>
  );
}

/** The goal it wrote down, or what went wrong. */
function Towards({
  thread,
  route,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly route: Route | null;
}) {
  const gt = useGT();
  const error = sessionStateOf(thread) === "failed" ? thread.runtime?.lastError : null;
  const text = error ?? route?.goal ?? null;
  if (text === null) return null;
  return (
    <>
      {error ? null : <GoalFlag />}
      <span className="sr-only">{error ? null : gt`Goal:`}</span>
      <span className="truncate" dir={textDirection(text)}>
        {text}
      </span>
    </>
  );
}

/** How far it has come: the stage it is in and the steps behind it, under the way that is left. */
function Progress({ route: { here, stages, done, total } }: { readonly route: Route }) {
  const gt = useGT();
  const name = here === null ? null : stages[here]!.name;
  return (
    <span className="pv-progress" data-reached={here === null || undefined}>
      {name === null ? <GoalFlag /> : <b dir={textDirection(name)}>{name}</b>}
      <span>{gt`${{ done }}/${{ total }} done`}</span>
    </span>
  );
}
