import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";

import { cn, isMacPlatform, isWindowsPlatform } from "../../lib/utils";
import {
  useEnvironmentIdentities,
  useEnvironmentMachines,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { useWindowChoices } from "./windowChoices";

/** The name of this computer until the user gives it one. */
const OWN_NAME = isMacPlatform(navigator.platform)
  ? "Mac"
  : isWindowsPlatform(navigator.platform)
    ? "PC"
    : "Linux";

/** How a computer is shown: by the name the user gave it, else by what it is or T3 calls it. */
export function useMachine(environmentId: EnvironmentId) {
  const gt = useGT();
  const machines = useEnvironmentMachines();
  const given = useWindowChoices(({ machineNames }) => machineNames[environmentId]);
  const label = useEnvironmentIdentities().find(
    (environment) => environment.environmentId === environmentId,
  )?.label;
  const isHere = usePrimaryEnvironmentId() === environmentId;
  const kind = machines.get(environmentId) ?? "server";
  const automatic = isHere
    ? OWN_NAME
    : (kind === "server" && machines.size === 2) || !label
      ? gt`Server`
      : label;
  return { kind, name: given ?? automatic, automatic, label, isHere } as const;
}

/** Which computer a session runs on; nothing while there is only one. */
export function MachineMark({
  environmentId,
  iconOnly = false,
  className,
}: {
  readonly environmentId: EnvironmentId;
  /** Where the name has no room; it is still read out. */
  readonly iconOnly?: boolean;
  readonly className?: string;
}) {
  const machine = useMachine(environmentId);
  if (useEnvironmentMachines().size < 2) return null;
  return (
    <span className={cn("flex shrink-0 items-center gap-1.5 text-muted-foreground", className)}>
      <EnvironmentMachineIcon aria-hidden kind={machine.kind} className="size-4 shrink-0" />
      <span className={iconOnly ? "sr-only" : "truncate"}>{machine.name}</span>
    </span>
  );
}
