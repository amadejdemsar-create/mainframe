import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  collectLimitPools,
  displayLimitWindows,
  type LimitAccount,
  type LimitPool,
  type LimitPoolMember,
  type LimitPoolWindow,
  paceRemainingPercent,
  remainingPercent,
  resetCountdown,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import {
  cursorUsageWindowDetails,
  formatResetsIn,
  limitsNotice,
} from "@t3tools/shared/usageLimitsCopy";
import { part, plural, T, useGT, useMessages } from "gt-react";
import { TicketIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, use, useRef, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { Popover, PopoverCreateHandle, PopoverTrigger } from "../ui/popover";
import { ScrollArea } from "../ui/scroll-area";
import { barColor, ResetCreditDialog, useResetCredit } from "../usage/UsageLimits";
import {
  accountInitials,
  AccountName,
  ActiveSegmentPopover,
  type SegmentPayload,
  SegmentPopoverContext,
} from "../usage/UsageLimitsPooled";
import { useUsageReadings } from "./usageReadings";

/** How far before its end the fluid is too bright for white letters. */
const PALE_FRONT = 14;
/** Readings come every ten minutes; past this the numbers are only the last there were. */
const OLD_AFTER_MS = 20 * 60_000;

/** The Usage page's limits, small enough to stay in the sidebar: what every account has left. */
export function SidebarUsage() {
  const now = Date.parse(`${useNowMinute()}:00.000Z`);
  const { accounts, failed, presentations } = useUsageReadings(now);
  const pools = collectLimitPools(accounts, now);
  const gt = useGT();
  const m = useMessages();
  const [popover] = useState(() => PopoverCreateHandle<SegmentPayload>());
  const popoverActions = useRef<PopoverPrimitive.Root.Actions | null>(null);
  if (pools.length === 0 && failed.length === 0) return null;
  return (
    // The line parts it from whatever the list above ends with.
    <div className="shrink-0 border-t border-sidebar-border">
      {/* In a low window the projects above keep their room and this scrolls. */}
      <ScrollArea
        hideScrollbars
        scrollFade
        scrollFadePadding={false}
        viewportTabIndex={-1}
        className="h-auto max-h-[clamp(9rem,100svh-35rem,45svh)]"
      >
        <section
          aria-label={gt`Usage`}
          data-testid="sidebar-usage"
          className="flex flex-col gap-3.5 px-(--sidebar-row-content-inset) pt-3 pb-2"
        >
          <SegmentPopoverContext value={popover}>
            {pools.map((pool) => (
              <PoolUsage key={pool.driver} pool={pool} now={now} />
            ))}
          </SegmentPopoverContext>
          {failed.map((provider) => (
            <p
              key={`${provider.instanceId}:${provider.auth.email}`}
              className="line-clamp-2 text-2xs text-sidebar-muted-foreground"
            >
              {provider.displayName?.trim() || providerName(provider.driver)}:{" "}
              {provider.usageLimits ? limitsNotice(provider.usageLimits, m) : null}
            </p>
          ))}
        </section>
        <Popover handle={popover} actionsRef={popoverActions}>
          {({ payload }) =>
            payload ? (
              <ActiveSegmentPopover
                handle={popover}
                actions={popoverActions}
                payload={payload}
                pools={pools}
                presentations={presentations}
                now={now}
                side="right"
                sideOffset={28}
              />
            ) : null
          }
        </Popover>
      </ScrollArea>
    </div>
  );
}

const providerName = (driver: LimitPool["driver"]) =>
  providerClients.get(driver)?.label ?? String(driver);

/** Every limit of a provider on its own: what its accounts have left together, then each of them. */
function PoolUsage({ pool, now }: { readonly pool: LimitPool; readonly now: number }) {
  const m = useMessages();
  const provider = providerName(pool.driver);
  const several = pool.accounts.length > 1;
  return displayLimitWindows(pool).map((window) => {
    const label =
      pool.driver === "cursor"
        ? (cursorUsageWindowDetails(window.id, pool, m)?.label ?? null)
        : // "Gemini Models · Weekly" is wider than the menu.
          window.label.replace("Gemini Models", "Gemini");
    return (
      <div
        key={`${window.kind}:${window.id}`}
        className="pv-pool"
        data-driver={pool.driver}
        style={{ "--pv-tint": barColor(pool.driver) } as CSSProperties}
      >
        <Headline driver={pool.driver} provider={provider} window={window} label={label} />
        {window.members.map((member) => (
          <UsageBar
            key={member.account.key}
            member={member}
            reset={window.resets.find((reset) => reset.member.account.key === member.account.key)}
            tint={normalizeProviderAccentColor(member.account.accentColor) ?? null}
            now={now}
            // One account alone has its number over the bar already.
            name={
              several ? (
                <AccountName
                  account={withoutProvider(member.account, provider)}
                  className="min-w-0 truncate"
                />
              ) : null
            }
          />
        ))}
      </div>
    );
  });
}

/** The provider stands above its bars already, so an account called "Claude Work" is "Work" on them. */
function withoutProvider(account: LimitAccount, provider: string): LimitAccount {
  const name = account.displayName;
  return name?.startsWith(`${provider} `)
    ? { ...account, displayName: name.slice(provider.length + 1) }
    : account;
}

function Headline({
  driver,
  provider,
  window,
  label,
}: {
  readonly driver: LimitPool["driver"];
  readonly provider: string;
  readonly window: LimitPoolWindow;
  readonly label: string | null;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  return (
    <div className="pv-pool-head">
      <ProviderInstanceIcon
        driverKind={driver}
        displayName={provider}
        indicatorBackground="var(--sidebar)"
        className="mr-1 size-4.5 self-center"
        iconClassName="size-4.5"
      />
      <span className="sr-only">{provider}</span>
      <b>
        {usageLimitDisplayPercent(window.remainingPercent, showUsed)}
        <i>%</i>
      </b>
      {showUsed ? (
        <T context="consumed usage percentage">used</T>
      ) : (
        <T context="remaining usage percentage">left</T>
      )}
      <em>{label}</em>
    </div>
  );
}

interface UsageBarProps {
  readonly member: LimitPoolMember;
  readonly reset: SegmentPayload["reset"];
  /** The account's own colour, where it was given one. */
  readonly tint: string | null;
  readonly now: number;
  readonly name: ReactNode;
}

function UsageBar(props: UsageBarProps) {
  const { redeem } = props.member.account;
  return redeem ? (
    <RedeemableBar environmentId={redeem.environmentId} {...props} />
  ) : (
    <Bar redeem={null} {...props} />
  );
}

function RedeemableBar({
  environmentId,
  ...props
}: UsageBarProps & { readonly environmentId: EnvironmentId }) {
  const redeem = useResetCredit(environmentId);
  const gt = useGT();
  return (
    <>
      <Bar redeem={redeem} {...props} />
      <ResetCreditDialog
        open={redeem.confirming}
        onOpenChange={redeem.setConfirming}
        choice={redeem.choice}
        onConfirm={() => void redeem.redeem()}
        disabled={!redeem.canManageProviders}
      />
      {redeem.busyKey !== null || redeem.status ? (
        <span role="status" className="text-2xs text-sidebar-muted-foreground">
          {redeem.busyKey !== null ? gt`Using reset credit…` : redeem.status}
        </span>
      ) : null}
    </>
  );
}

function Bar({
  member: { account, window },
  reset,
  redeem,
  tint,
  now,
  name,
}: UsageBarProps & { readonly redeem: SegmentPayload["redeem"] }) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const popover = use(SegmentPopoverContext) ?? undefined;
  const gt = useGT();
  const m = useMessages();
  const remaining = remainingPercent(window);
  const displayed = usageLimitDisplayPercent(remaining, showUsed);
  const front = displayed < 100 ? PALE_FRONT : 0;
  const timeLeft = paceRemainingPercent(window, now);
  const credits = account.limits.resetCredits?.availableCount ?? 0;
  const { checkedAt } = account.limits;
  const readAgo =
    now - Date.parse(checkedAt) > OLD_AFTER_MS ? formatRelativeTimeLabel(checkedAt, m, now) : null;
  // The page's words for the last minute and the end are wider than the column.
  const countdown = resetCountdown(window, now)?.kind;
  // The column says what the time is by where it stands, without the page's sign before it.
  const resetsIn =
    countdown === "momentarily"
      ? gt`<1m`
      : countdown === "now"
        ? gt`now`
        : formatResetsIn(window, now, m, "refill")?.replace(/^↻\s*/, "");
  const spokenName =
    account.displayName ?? (account.email ? accountInitials(account.email) : account.driver);
  const spoken = [
    showUsed
      ? gt`${{ name: spokenName }}: ${{ used: displayed }}% used`
      : gt`${{ name: spokenName }}: ${{ remaining }}% left`,
    formatResetsIn(window, now, m),
    readAgo === null ? null : gt`read ${{ time: readAgo }}`,
    credits
      ? gt`${plural(
          { count: credits },
          {
            one: part`${{ count: credits }} reset credit banked`,
            other: part`${{ count: credits }} reset credits banked`,
          },
        )}`
      : null,
  ];
  return (
    <PopoverTrigger
      handle={popover}
      payload={{ account, window, reset, redeem }}
      openOnHover
      render={
        <button
          type="button"
          aria-label={spoken.filter(Boolean).join(", ")}
          className="group/usage-bar flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-full text-start outline-ring focus-visible:outline-2 focus-visible:-outline-offset-2"
        />
      }
    >
      <span
        className={cn("pv-tube", tint !== null && "pv-pool", readAgo !== null && "opacity-60")}
        style={tint === null ? undefined : ({ "--pv-tint": tint } as CSSProperties)}
      >
        <span
          className="pv-fluid"
          data-full={displayed >= 100 || undefined}
          style={{ width: `${displayed}%` }}
        >
          {displayed > 0 && displayed < 100 ? <Wave /> : null}
        </span>
        <span className="pv-scale" />
        {timeLeft === null ? null : (
          <span
            className="pv-pace"
            style={{
              left: `clamp(1px, ${usageLimitDisplayPercent(timeLeft, showUsed)}%, calc(100% - 1px))`,
            }}
          />
        )}
        {name === null
          ? null
          : (["dry", "wet"] as const).map((side) => (
              <span
                key={side}
                className="pv-tube-text"
                data-wet={side === "wet" || undefined}
                // White in the fluid, dark beside it: each side shows its own part of the text.
                style={{
                  clipPath:
                    side === "wet"
                      ? `inset(0 calc(${100 - displayed}% + ${front}px) 0 0)`
                      : `inset(0 0 0 calc(${displayed}% - ${front}px))`,
                }}
              >
                {name}
                <b>{displayed}%</b>
              </span>
            ))}
        {credits ? (
          <span className="absolute end-1.5 top-1 flex h-4 items-center gap-0.5 rounded-sm bg-background/85 px-1 text-2xs font-semibold text-foreground tabular-nums">
            <TicketIcon className="size-3" aria-hidden />
            {credits}
          </span>
        ) : null}
      </span>
      <span className="w-13 shrink-0 truncate text-end text-xs text-sidebar-muted-foreground tabular-nums">
        {readAgo ?? resetsIn}
      </span>
    </PopoverTrigger>
  );
}

/** The front of what is left, as it stands in the glass. */
function Wave() {
  return (
    <svg aria-hidden viewBox="0 0 20 24" preserveAspectRatio="none">
      <path d="M0 0H9C16 4 15 9 12 13S9 20 13 24H0Z" fill="var(--pv-tw)" />
      <path d="M0 0H7C12 5 12 8 9 13S5 20 7 24H0Z" fill="var(--pv-t3)" />
    </svg>
  );
}
