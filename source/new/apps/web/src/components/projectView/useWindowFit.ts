import { useAtomValue } from "@effect/atom-react";
import { compareSemverVersions } from "@t3tools/shared/semver";

import { APP_VERSION } from "../../branding";
import { primaryServerConfigAtom } from "../../state/server";
import { WINDOW_NAME } from "../../windowBrand";

const releaseOf = (version: string): string => version.replace(/[-+].*$/, "");

/**
 * Null while this window is in the T3 Code it was made for. T3 updates itself and leaves the window
 * as it is, which then may miss what the newer one sends.
 */
export function useWindowFit(): {
  readonly madeFor: string;
  readonly runsIn: string;
  readonly isBehind: boolean;
} | null {
  const version = useAtomValue(primaryServerConfigAtom)?.environment.serverVersion;
  if (WINDOW_NAME === null || !version) return null;
  const madeFor = releaseOf(APP_VERSION);
  const runsIn = releaseOf(version);
  return madeFor === runsIn
    ? null
    : { madeFor, runsIn, isBehind: compareSemverVersions(madeFor, runsIn) < 0 };
}
