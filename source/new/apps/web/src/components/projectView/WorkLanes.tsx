import { toServerClock } from "@t3tools/client-runtime/clock";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { msg, T, useGT, useMessages } from "gt-react";
import type { ReactNode } from "react";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useNowSecond } from "../../hooks/useNowSecond";
import { useClock } from "./GoalPath";
import { type Lane, LANE_OF, LANES, type WorkStep } from "./work.logic";

const LANE_NAME: Readonly<Record<Lane, string>> = {
  write: msg("Write"),
  run: msg("Run"),
  read: msg("Read"),
  think: msg("Think"),
};

const LANE_HEIGHT = 20;
const FIRST_LANE = 21;
const BLOCK_HEIGHT = 15;
const GAP = 3;
const SHOWN_STEPS = 70;
/** What the names on the left and the light on the right take of the width. */
const BESIDE_VIEW = 53;
/** Where the picture starts when it is shorter than the view: past the soft edge. */
const SOFT_EDGE = 34;
/** The step it is at reaches on past the right edge. */
const OPEN_WIDTH = 900;

const middleOf = (lane: Lane) => FIRST_LANE + LANES.indexOf(lane) * LANE_HEIGHT;

/** Long steps are longer, and short ones still a block one can see. */
const widthOf = (ms: number) => 7 + 4.4 * Math.sqrt(Math.max(0, ms) / 1000);

interface Block {
  readonly step: WorkStep;
  readonly lane: Lane;
  readonly left: number;
  readonly width: number;
}

function blocksOf(steps: ReadonlyArray<WorkStep>): ReadonlyArray<Block> {
  const blocks: Block[] = [];
  let left = 0;
  for (const step of steps.slice(-SHOWN_STEPS)) {
    const width = widthOf((step.to ?? step.from) - step.from);
    blocks.push({ step, lane: LANE_OF[step.kind], left, width });
    left += width + GAP;
  }
  return blocks;
}

/**
 * What a session did, step by step: a block on the line of its kind, as long as it took, and a white
 * mark where it said something. The steps of earlier turns are dimmed.
 */
function Track({
  blocks,
  spoken,
  since,
  openId,
}: {
  readonly blocks: ReadonlyArray<Block>;
  readonly spoken: ReadonlyArray<number>;
  readonly since: number;
  readonly openId: string | null;
}) {
  const isBefore = ({ step }: Block) => step.from < since || undefined;
  return (
    <>
      {blocks.map((block, index) => {
        const next = blocks[index + 1];
        if (next === undefined || next.lane === block.lane) return null;
        const [upper, lower] = [block.lane, next.lane].toSorted(
          (left, right) => LANES.indexOf(left) - LANES.indexOf(right),
        ) as [Lane, Lane];
        return (
          <i
            key={next.step.id}
            className="pv-link"
            data-before={isBefore(next)}
            style={{
              left: next.left - 4,
              top: middleOf(upper),
              height: middleOf(lower) - middleOf(upper),
              background: `linear-gradient(var(--pv-${upper}), var(--pv-${lower}))`,
            }}
          />
        );
      })}
      {blocks.map((block) => (
        <i
          key={block.step.id}
          className="pv-block pv-kind"
          data-lane={block.lane}
          data-before={isBefore(block)}
          style={{
            left: block.left,
            top: middleOf(block.lane) - BLOCK_HEIGHT / 2,
            width: block.step.id === openId ? OPEN_WIDTH : block.width,
          }}
        />
      ))}
      {spoken.map((at) => {
        const block = blocks.find(({ step }) => step.from >= at - 5);
        return block === undefined || at < blocks[0]!.step.from ? null : (
          <i
            key={at}
            className="pv-spoke"
            data-before={at < since || undefined}
            style={{ left: block.left - 4 }}
          />
        );
      })}
    </>
  );
}

interface WorkLanesProps {
  readonly environmentId: EnvironmentId;
  readonly steps: ReadonlyArray<WorkStep>;
  /** When it said something, in epoch milliseconds. */
  readonly spoken: ReadonlyArray<number>;
  /** When the turn on screen began. */
  readonly since: number;
  /** When it ended; null while it goes on. */
  readonly endedAt: number | null;
  /** The line it is on now; a step not yet written down is a thought. */
  readonly lane: Lane;
  readonly width: number;
}

export function WorkLanes(props: WorkLanesProps) {
  const isStill = useMediaQuery("(prefers-reduced-motion: reduce)");
  if (props.endedAt !== null) return <Lanes {...props} now={null} />;
  // Then the picture changes only with a new step, which starts as long as a short one is.
  if (isStill) return <Lanes {...props} now={props.steps.at(-1)?.from ?? props.since} />;
  return <MovingLanes {...props} />;
}

/** The picture moves on with every second, one step of the clock at a time. */
function MovingLanes(props: WorkLanesProps) {
  return <Lanes {...props} now={toServerClock(props.environmentId, useNowSecond())} />;
}

function Lanes({
  steps,
  spoken,
  since,
  endedAt,
  lane,
  width,
  now,
}: WorkLanesProps & { readonly now: number | null }) {
  const gt = useGT();
  const m = useMessages();
  const clock = useClock();
  const blocks = blocksOf(steps);
  const last = blocks.at(-1);
  const open = now !== null && last?.step.to === null ? last : undefined;
  const view = width - BESIDE_VIEW;
  const end =
    open !== undefined && now !== null
      ? open.left + widthOf(now - open.step.from)
      : (last?.left ?? 0) + (last?.width ?? 0);
  const shift = now === null ? Math.min(view - end, SOFT_EDGE) : view - end;
  const first = blocks.findLast(({ left }) => left + shift <= SOFT_EDGE) ?? blocks[0];
  const from = clock(first?.step.from ?? since);
  const until = endedAt === null ? null : clock(endedAt);
  const line = (at: Lane): ReactNode => (
    <span
      key={at}
      className="pv-lane-name"
      data-here={(now !== null && at === lane) || undefined}
      style={{ top: middleOf(at) - 6 }}
    >
      {m(LANE_NAME[at])}
    </span>
  );
  return (
    <div aria-hidden>
      <div className="pv-lanes mt-2.25">
        {LANES.map((at) => (
          <hr key={at} style={{ top: middleOf(at) }} />
        ))}
        {LANES.map(line)}
        <div className="pv-view" style={now === null ? { right: 0 } : undefined}>
          <div className="pv-track" style={{ transform: `translateX(${shift.toFixed(2)}px)` }}>
            <Track
              blocks={blocks}
              spoken={spoken}
              since={since}
              openId={open === undefined ? null : open.step.id}
            />
          </div>
        </div>
        {now === null ? null : (
          <i
            className="pv-now pv-kind"
            data-lane={lane}
            style={{ transform: `translateY(${middleOf(lane) - 6}px)` }}
          />
        )}
      </div>
      <div className="mt-1.25 ml-10.5 flex justify-between font-mono text-2xs text-muted-foreground tabular-nums">
        <span>{from === until ? "" : from}</span>
        {until === null ? (
          <span className="font-sans font-medium text-foreground">
            <T>Now</T>
          </span>
        ) : (
          <span aria-label={gt`ended ${{ time: until }}`}>{until}</span>
        )}
      </div>
    </div>
  );
}
