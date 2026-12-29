import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { NetworkIcon } from "lucide-react";
import { useState } from "react";

import { useComposerDraftStore } from "../../composerDraftStore";
import { useScratchProject } from "../../hooks/useScratchProject";
import { cn, newMessageId, newThreadId } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { resolveProjectDefaultProviderModelSelection } from "../../providerInstances";
import { useProjects } from "../../state/entities";
import {
  readEnvironment,
  readEnvironmentProviders,
  useEnvironment,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import type { Project } from "../../types";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { firstMessage } from "./windowRequests";
import { useProjectViewStore } from "./projectViewStore";

/** What a new session there would start with, as T3 picks it. */
function startWith(environmentId: EnvironmentId, project: Project | null) {
  const settings = readEnvironment(environmentId)?.serverConfig?.settings;
  if (!settings) return null;
  const providers = readEnvironmentProviders(environmentId) ?? [];
  const projectId = project?.id ?? null;
  const own = resolveProjectSettings(settings, projectId, project ?? undefined).settings;
  const { stickyActiveProvider, stickyModelSelectionByProvider } = useComposerDraftStore.getState();
  const lastUsed =
    stickyActiveProvider === null
      ? undefined
      : stickyModelSelectionByProvider[stickyActiveProvider];
  const chosen: ModelSelection | null =
    own.defaultModelSelection ??
    lastUsed ??
    resolveProjectDefaultProviderModelSelection(providers, settings, projectId);
  const { fallback, selection } = resolveNewThreadModelSelection({
    defaultSelection: chosen,
    fallbackSelection: settings.fallbackModelSelection ?? null,
    providers,
    settings,
    projectId,
    now: Date.now(),
  });
  return { modelSelection: fallback ? selection : chosen, runtimeMode: own.defaultRuntimeMode };
}

/** Starts the main thread outside of every project, or in the first one where that is not possible. */
function useMakeMain() {
  const gt = useGT();
  const m = useMessages();
  const environmentId = usePrimaryEnvironmentId();
  const projects = useProjects();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const pin = useOrchestrationCommand(threadEnvironment.pin, { reportFailure: false });
  const [isMaking, setIsMaking] = useState(false);
  const fail = (reason: unknown) =>
    toastManager.add({
      type: "error",
      title: gt`Could not make Main`,
      description: thrownErrorMessage(reason, m) ?? String(reason),
    });
  const make = async () => {
    const project =
      environmentId !== null && scratchEnvironmentId(environmentId) === environmentId
        ? await openScratchProject(environmentId, gt`Could not make Main`)
        : projects.find((candidate) => candidate.environmentId === environmentId);
    if (!project) return;
    const start = startWith(project.environmentId, project);
    if (!start?.modelSelection) return fail(gt`No agent is signed in yet.`);
    const { modelSelection, runtimeMode } = start;
    const threadId = newThreadId();
    const createdAt = new Date().toISOString();
    const result = await startTurn({
      environmentId: project.environmentId,
      input: {
        threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: firstMessage(),
          attachments: [],
        },
        modelSelection,
        runtimeMode,
        interactionMode: "default",
        bootstrap: {
          createThread: {
            projectId: project.id,
            // oxlint-disable-next-line t3code/no-untranslated-copy -- the window knows it by this title
            title: "Main",
            modelSelection,
            runtimeMode,
            interactionMode: "default",
            branch: null,
            worktreePath: null,
            createdAt,
          },
        },
        createdAt,
      },
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) fail(squashAtomCommandFailure(result));
      return;
    }
    // The pin is what another window knows it by.
    await pin({ environmentId: project.environmentId, input: { threadId } });
    useProjectViewStore.setState({
      mainKey: scopedThreadKey(scopeThreadRef(project.environmentId, threadId)),
    });
  };
  return {
    isMaking,
    make: () => {
      if (isMaking) return;
      setIsMaking(true);
      void make().finally(() => setIsMaking(false));
    },
  };
}

/** The place of the main thread until there is one, and the button that makes it. */
export function MainStart({
  isMissing,
  covered,
  background,
  className,
}: {
  /** False while it is not yet known whether there is one; the place then stays empty. */
  readonly isMissing: boolean;
  readonly covered: boolean;
  /** Settings or Usage is open over the window. */
  readonly background: boolean;
  readonly className: string;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMaking, make } = useMakeMain();
  const environment = useEnvironment(usePrimaryEnvironmentId());
  const hasAgent =
    environment !== null && startWith(environment.environmentId, null)?.modelSelection != null;
  return (
    <section
      data-testid="main-start"
      data-workspace-half="main"
      inert={covered || background}
      className={cn(
        "flex h-svh min-h-0 min-w-0 shrink-0 flex-col overflow-hidden bg-background md:h-dvh",
        covered && "invisible",
        className,
      )}
    >
      <header className="drag-region h-(--workspace-topbar-height) shrink-0" />
      {isMissing ? (
        <div
          {...workspaceAreaProps("composer", 2, gt`Main`)}
          className="m-auto flex w-full max-w-md flex-col items-start gap-5 px-8 pb-24 outline-none"
        >
          <NetworkIcon aria-hidden className="size-9" />
          <h2 className="text-3xl font-semibold tracking-tight">
            <T>One session that runs the others</T>
          </h2>
          <p className="text-base leading-6.5 text-muted-foreground">
            <T>
              Ask Main what is going on in your projects and tell it what you want. It passes your
              words on to the right session, and shows you what waits for you.
            </T>
          </p>
          <div className="flex items-center gap-4">
            {hasAgent ? (
              <Button
                size="xl"
                data-workspace-focus-default
                aria-disabled={isMaking}
                className="w-36"
                onClick={make}
              >
                {isMaking ? <Spinner /> : gt`Make Main`}
              </Button>
            ) : (
              <Button
                size="xl"
                data-workspace-focus-default
                onClick={() => void navigate({ to: "/settings/providers" })}
              >
                <T>Sign in to an agent first</T>
              </Button>
            )}
            <Popover>
              <PopoverTrigger render={<Button size="xl" variant="ghost-muted" />}>
                <T>What is it told?</T>
              </PopoverTrigger>
              <PopoverPopup width="lg" side="top">
                <p className="max-h-96 overflow-y-auto text-sm whitespace-pre-wrap">
                  {firstMessage()}
                </p>
              </PopoverPopup>
            </Popover>
          </div>
        </div>
      ) : null}
    </section>
  );
}
