import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { HostResourcesSnapshot } from "@t3tools/contracts/resourceTelemetry";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react";
import { type CSSProperties, type ReactNode, useSyncExternalStore } from "react";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useEnvironmentMachines, usePrimaryEnvironmentId } from "../../state/environments";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { useMachine } from "./MachineMark";

const GIGABYTE = 1024 ** 3;
const MIDDLE = 48;
const TICKS = 44;
const ARC = 2 * Math.PI * 40;

const NO_ANSWER_ATOM = Atom.make(AsyncResult.initial<HostResourcesSnapshot, never>());

const spoke = (part: number, from: number, to: number): string =>
  [from, to]
    .map((radius, index) => {
      const angle = part * 2 * Math.PI;
      const x = MIDDLE + radius * Math.sin(angle);
      const y = MIDDLE - radius * Math.cos(angle);
      return `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join("");

const LOAD_TICKS = Array.from({ length: TICKS }, (_, index) => spoke(index / TICKS, 36, 44));
const SCALE = Array.from({ length: TICKS + 4 }, (_, index) =>
  spoke(index / (TICKS + 4), 31, index % 6 === 0 ? 28 : 29.4),
).join("");

const subscribeVisibility = (listener: () => void) => {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
};
const isVisible = () => document.visibilityState === "visible";

/** How busy each computer is that sessions run on; only where the projects leave room for it. */
export function HostRings() {
  const machines = useEnvironmentMachines();
  const here = usePrimaryEnvironmentId();
  const hasRoom = useMediaQuery("(min-height: 940px)");
  if (!hasRoom || machines.size === 0) return null;
  return (
    <div className="pv-hosts" data-testid="host-rings">
      {/* This computer first, as the buttons for a new session have it, whichever answered first. */}
      {[...machines.keys()]
        .toSorted((left, right) => Number(right === here) - Number(left === here))
        .map((environmentId) => (
          <Host key={environmentId} environmentId={environmentId} />
        ))}
    </div>
  );
}

function Host({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const machine = useMachine(environmentId);
  const isShown = useSyncExternalStore(subscribeVisibility, isVisible);
  const isConnected = useAtomValue(
    environmentPresentations.presentationsAtom,
    (presentations) => presentations.get(environmentId)?.connection.phase === "connected",
  );
  const result = useAtomValue(
    isShown && isConnected
      ? serverEnvironment.liveHostResources({ environmentId, input: {} })
      : NO_ANSWER_ATOM,
  );
  const load = AsyncResult.getOrElse(result, () => null);
  const memory =
    load === null || load.totalMemoryBytes === 0
      ? null
      : 1 - load.availableMemoryBytes / load.totalMemoryBytes;
  return (
    <div className="pv-host">
      <div className="pv-host-name">
        <EnvironmentMachineIcon aria-hidden kind={machine.kind} className="mb-1.75 size-5.5" />
        {machine.name}
        <small>
          {load === null ? "\u00a0" : gt`${{ count: load.cpuCount }} cores`}
          <br />
          {load === null
            ? "\u00a0"
            : gt`${{ size: Math.round(load.totalMemoryBytes / GIGABYTE) }} GB`}
        </small>
      </div>
      <Ring name={gt`CPU`} part={load?.cpuUtilization ?? null} kind="load">
        <LoadTicks part={load?.cpuUtilization ?? 0} />
      </Ring>
      <Ring name={gt`RAM`} part={memory} kind="memory">
        <MemoryArc part={memory ?? 0} id={environmentId} />
      </Ring>
    </div>
  );
}

function Ring({
  name,
  part,
  kind,
  children,
}: {
  readonly name: string;
  readonly part: number | null;
  readonly kind: "load" | "memory";
  readonly children: ReactNode;
}) {
  return (
    <div className="pv-ring" data-kind={kind}>
      <svg aria-hidden viewBox="0 0 96 96">
        <circle cx={MIDDLE} cy={MIDDLE} r="47" fill="var(--pv-r0)" />
        {children}
        <path d={SCALE} stroke="var(--pv-r)" strokeWidth=".8" opacity=".45" />
      </svg>
      <p>
        <b>
          {part === null ? "–" : Math.round(part * 100)}
          {part === null ? null : <i>%</i>}
        </b>
        <span>{name}</span>
      </p>
    </div>
  );
}

function LoadTicks({ part }: { readonly part: number }) {
  const lit = Math.round(part * TICKS);
  return (
    <g strokeWidth="3.6" strokeLinecap="round">
      {LOAD_TICKS.map((path, index) => (
        <path
          key={path}
          d={path}
          stroke={
            index < lit
              ? `color-mix(in oklch, var(--pv-r2) ${Math.round((index / TICKS) * 100)}%, var(--pv-r1))`
              : "var(--pv-r3)"
          }
        />
      ))}
    </g>
  );
}

function MemoryArc({ part, id }: { readonly part: number; readonly id: string }) {
  const gradient = `pv-memory-${id}`;
  return (
    <>
      <defs>
        <linearGradient id={gradient} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="var(--pv-r2)" />
          <stop offset="1" stopColor="var(--pv-r1)" />
        </linearGradient>
      </defs>
      <circle cx={MIDDLE} cy={MIDDLE} r="40" fill="none" stroke="var(--pv-r3)" strokeWidth="8" />
      <circle
        className="pv-ring-arc"
        cx={MIDDLE}
        cy={MIDDLE}
        r="40"
        fill="none"
        stroke={`url(#${gradient})`}
        strokeWidth="8"
        // A round end would leave a dot where nothing is in use, or nothing is known.
        strokeLinecap={part > 0 ? "round" : "butt"}
        transform={`rotate(-90 ${MIDDLE} ${MIDDLE})`}
        style={{ strokeDasharray: `${ARC * part} ${ARC}` } as CSSProperties}
      />
    </>
  );
}
