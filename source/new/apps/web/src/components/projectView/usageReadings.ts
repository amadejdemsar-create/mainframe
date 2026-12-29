import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentPresentationWithProviders } from "@t3tools/client-runtime/state/presentation";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerProviderUsageLimits } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import {
  collectLimitAccounts,
  type LimitAccount,
  type LimitPresentations,
  providersWithLimits,
} from "@t3tools/shared/usageLimits";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import { useEffect } from "react";

import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

/** A reading older than this is asked for again; each one starts the providers' own programs. */
const READ_AGAIN_AFTER_MS = 10 * 60_000;

interface UsageReadings {
  /** Every account's limits, for one that cannot be read right now the last ones it had. */
  readonly accounts: readonly LimitAccount[];
  /** The machines those limits come from, with the same kept ones. */
  readonly presentations: LimitPresentations;
  /** Accounts without any numbers, because no machine could read them yet. */
  readonly failed: readonly ServerProvider[];
  readonly last: ReadonlyMap<string, ServerProviderUsageLimits>;
}

const accountOf = (environmentId: EnvironmentId, { driver, auth, instanceId }: ServerProvider) =>
  auth.email ? `${driver}:${auth.email}` : `${environmentId}:${instanceId}`;

const isUnread = ({ usageLimits }: ServerProvider) =>
  usageLimits?.unavailable?.reason === "probeFailed";

// A failed reading takes the numbers of the one before it off the server, so they are kept here.
const usageReadingsAtom = Atom.make((get): UsageReadings => {
  const before = Option.getOrUndefined(get.self<UsageReadings>())?.last;
  const last = new Map<string, ServerProviderUsageLimits>();
  const read = new Set<string>();
  const failed = new Map<string, ServerProvider>();
  const machines = new Map(
    [...get(environmentPresentations.presentationsWithProvidersAtom)].map(
      ([environmentId, { entry, serverConfig }]) => {
        const providers = providersWithLimits(serverConfig?.providers ?? []).map((provider) => {
          const account = accountOf(environmentId, provider);
          const key = `${environmentId}:${provider.instanceId}`;
          const kept = isUnread(provider) ? before?.get(key) : provider.usageLimits;
          const usageLimits = kept ?? provider.usageLimits;
          if (isUnread({ ...provider, usageLimits })) failed.set(account, provider);
          else read.add(account);
          if (usageLimits) last.set(key, usageLimits);
          return { ...provider, usageLimits };
        });
        return [
          environmentId,
          { entry, serverConfig: serverConfig && { ...serverConfig, providers } },
        ];
      },
    ),
  );
  return {
    accounts: collectLimitAccounts(machines),
    presentations: machines,
    failed: [...failed].flatMap(([account, provider]) => (read.has(account) ? [] : provider)),
    last,
  };
}).pipe(Atom.withLabel("sidebar-usage-readings"));

/** Machines to ask again: for every account the first connected one, once its reading there is old. */
function machinesToAsk(
  presentations: ReadonlyMap<EnvironmentId, EnvironmentPresentationWithProviders>,
  now: number,
): readonly EnvironmentId[] {
  const covered = new Set<string>();
  const machines: EnvironmentId[] = [];
  for (const [environmentId, { connection, serverConfig }] of presentations) {
    if (connection.phase !== "connected") continue;
    const own = providersWithLimits(serverConfig?.providers ?? []).filter(
      (provider) => !covered.has(accountOf(environmentId, provider)),
    );
    const isOld = ({ usageLimits }: ServerProvider) =>
      now - Date.parse(usageLimits?.checkedAt ?? "") > READ_AGAIN_AFTER_MS;
    if (own.some(isOld)) machines.push(environmentId);
    for (const provider of own) {
      if (!isUnread(provider)) covered.add(accountOf(environmentId, provider));
    }
  }
  return machines;
}

/** Servers read the limits when the Usage page asks; the same call is made here while the window is on screen. */
export function useUsageReadings(now: number): UsageReadings {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the servers again as time passes and when the window comes back on screen
  useEffect(() => {
    const ask = () => {
      if (document.visibilityState !== "visible") return;
      // After a sleep the minute that was rendered can be hours old.
      for (const environmentId of machinesToAsk(presentations, Math.max(now, Date.now()))) {
        void refreshUsageLimits(
          environmentId,
          () => refreshProviders({ environmentId, input: { limitsOnly: true, fresh: false } }),
          true,
        );
      }
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => document.removeEventListener("visibilitychange", ask);
  }, [now, presentations, refreshProviders]);
  return useAtomValue(usageReadingsAtom);
}
