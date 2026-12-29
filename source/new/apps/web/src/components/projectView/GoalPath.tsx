import { useGT } from "gt-react";
import type { CSSProperties, ReactNode } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { textDirection } from "../../textDirection";
import { formatShortTimestamp } from "../../timestampFormat";
import type { Request, Route } from "./work.logic";

/** With more stages than this only the one it is in is named. */
const NAMED_STAGES = 6;
const SMALL_STAGES = 8;

const percent = (part: number) => `${(part * 100).toFixed(1)}%`;

export function GoalFlag({ className }: { readonly className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M5 22V4" />
      <path d="M5 4c5-3 9 3 14 0v10c-5 3-9-3-14 0" fill="currentColor" fillOpacity=".28" />
    </svg>
  );
}

/** The time of day, short enough for a picture: in 24 hours unless the settings ask for 12. */
export function useClock(): (at: number) => string {
  const format = useClientSettings((settings) => settings.timestampFormat);
  return (at) =>
    formatShortTimestamp(new Date(at).toISOString(), format === "locale" ? "24-hour" : format);
}

function Goal({ text, children }: { readonly text: string; readonly children: ReactNode }) {
  return (
    <p className="pv-goal">
      <span className="line-clamp-2 min-w-0 flex-1" dir={textDirection(text)}>
        {text}
      </span>
      {children}
    </p>
  );
}

/** Where a session is going and how far it has come, by the stages it wrote down itself. */
export function GoalPath({
  route,
  request,
}: {
  readonly route: Route;
  /** What it was asked for, for stages without a goal. */
  readonly request: Request | null;
}) {
  const gt = useGT();
  const { stages, here, done, total, place } = route;
  const count = stages.length;
  const isNamed = (at: number) => (count <= NAMED_STAGES ? true : at === here);
  const at = count <= NAMED_STAGES ? undefined : { left: 0, right: 0 };
  return (
    <div
      className="pv-way"
      data-reached={here === null || undefined}
      style={{ "--pv-at": percent(place) } as CSSProperties}
    >
      <Goal text={route.goal ?? request?.text ?? gt`No goal written down yet`}>
        <span className="pv-count">
          <b>{done}</b>/{total}
        </span>
      </Goal>
      <div className="pv-path">
        <i aria-hidden className="pv-path-ahead" />
        <i aria-hidden className="pv-path-done" />
        {stages.slice(0, -1).map((stage, index) => (
          <i
            aria-hidden
            // oxlint-disable-next-line react/no-array-index-key -- two stages can have one name
            key={index}
            className="pv-path-stop"
            data-past={here === null || index < here || undefined}
            style={{ left: percent((index + 1) / count) }}
          />
        ))}
        <i aria-hidden className="pv-path-flag">
          <GoalFlag />
        </i>
        <i aria-hidden className="pv-path-here" />
        {stages.map(({ name }, index) =>
          isNamed(index) ? (
            <span
              // oxlint-disable-next-line react/no-array-index-key -- two stages can have one name
              key={index}
              className="pv-path-name"
              data-here={index === here || undefined}
              dir={textDirection(name)}
              style={
                at === undefined
                  ? { left: percent(index / count), width: percent(1 / count) }
                  : {
                      ...at,
                      textAlign: place < 1 / 3 ? "left" : place > 2 / 3 ? "right" : "center",
                    }
              }
            >
              {name}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

/** The same for a session that wrote no stages: what it was asked for, and no guess how far it is. */
export function OpenPath({
  request,
  endedAt,
}: {
  readonly request: Request | null;
  /** When it was done; null while it is not. */
  readonly endedAt: number | null;
}) {
  const gt = useGT();
  const clock = useClock();
  const text = request?.text ?? gt`No goal written down yet`;
  return (
    <div
      className="pv-way"
      style={{ "--pv-at": endedAt === null ? "42%" : "100%" } as CSSProperties}
    >
      <p className="pv-request line-clamp-2" dir={textDirection(text)}>
        {text}
      </p>
      <div className="pv-path">
        {/* The line ends where it is: one that went on would look like a share of a way. */}
        <i aria-hidden className="pv-path-done" />
        <i aria-hidden className="pv-path-here" />
        {request === null ? null : (
          <span className="pv-path-name" style={{ left: 0 }}>
            {gt`asked ${{ time: clock(request.at) }}`}
          </span>
        )}
        <span className="pv-path-name" style={{ right: -6 }}>
          {endedAt === null ? gt`no stages yet` : gt`done ${{ time: clock(endedAt) }}`}
        </span>
      </div>
    </div>
  );
}

/** The way in little, for a line of a list: a piece for every stage and how many steps are done. */
export function SmallPath({ route }: { readonly route: Route }) {
  const gt = useGT();
  const { stages, here, done, total, place } = route;
  const count = Math.min(SMALL_STAGES, stages.length);
  const at = here === null ? count : count === stages.length ? here : Math.floor(place * count);
  return (
    <span
      className="pv-mini pv-state"
      data-state={here === null ? "done" : "working"}
      aria-label={gt`${{ done }} of ${{ total }} done`}
      role="img"
    >
      {Array.from({ length: count }, (_, index) => (
        <i key={index} data-past={index < at || undefined} data-here={index === at || undefined} />
      ))}
      <b>
        {done}/{total}
      </b>
    </span>
  );
}
