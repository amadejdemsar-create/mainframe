import { useAtomValue } from "@effect/atom-react";
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProjectIconColor, ProjectIconOverride } from "@t3tools/contracts/project";
import { T, useGT, useMessages } from "gt-react";
import { CheckIcon, GripVerticalIcon, PlusIcon } from "lucide-react";
import { type KeyboardEvent, lazy, type ReactNode, Suspense, useState } from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { useComposerDraftStore } from "../../composerDraftStore";
import { useProjectGroupUpdate } from "../../hooks/useProjectGroupUpdate";
import { shortcutLabelForCommand, threadJumpCommandForIndex } from "../../keybindings";
import { cn } from "../../lib/utils";
import { requestWorkspaceFocus } from "../../lib/workspaceFocus";
import { PROJECT_ICON_COLORS } from "../../projectIconColors";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { refreshProjectFaviconUrl } from "../../state/assets";
import { useEnvironmentMachines, usePrimaryEnvironmentId } from "../../state/environments";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { WINDOW_BUILD, WINDOW_NAME, WINDOW_RELEASES } from "../../windowBrand";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { ProjectFaviconPickerDialog } from "../settings/ProjectFaviconPickerDialog";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { WindowMark } from "../WindowMark";
import { GoalFlag } from "./GoalPath";
import { useGoalCount } from "./sessionHistory";
import { useMachine } from "./MachineMark";
import { Hero, ProjectLogo } from "./PaneHero";
import { useShownMainRef } from "./projectViewStore";
import { useProjectColors } from "./useProjectColors";
import { useProjectSessions, useShowProjects } from "./useProjectView";
import { useWindowFit } from "./useWindowFit";
import { moveProject, setMachineName, setProjectColor } from "./windowChoices";
import { GOALS_OFF, GOALS_ON, newestBuild } from "./windowRequests";

const ProjectIconPickerDialog = lazy(() =>
  import("../settings/ProjectIconPickerDialog").then((module) => ({
    default: module.ProjectIconPickerDialog,
  })),
);

/** What the user can choose about this window. Every value is changed where it stands. */
export function WindowSettings({
  groups,
}: {
  readonly groups: ReadonlyArray<SidebarProjectSnapshot>;
}) {
  const gt = useGT();
  const showProjects = useShowProjects();
  const machines = useEnvironmentMachines();
  const here = usePrimaryEnvironmentId();
  return (
    <>
      <Hero
        onBack={showProjects}
        title={gt`Your window`}
        counts={gt`Click a name, a logo or a colour to change it. It is saved at once.`}
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <Section title={gt`Projects`}>
          <ProjectRows groups={groups} />
        </Section>
        <Section title={gt`Computers`}>
          <ul>
            {[...machines.keys()]
              .toSorted((left, right) => Number(right === here) - Number(left === here))
              .map((environmentId) => (
                <MachineRow key={environmentId} environmentId={environmentId} />
              ))}
          </ul>
        </Section>
        {WINDOW_NAME === null ? null : (
          <>
            <Section title={gt`Goals`}>
              <GoalsRow />
            </Section>
            <Section title={gt`This window`}>
              <WindowRow name={WINDOW_NAME} />
            </Section>
          </>
        )}
      </div>
    </>
  );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="pv-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** A name that is its own field, so nothing around it moves when it is changed. */
function NameField({
  name,
  label,
  onCommit,
}: {
  readonly name: string;
  readonly label: string;
  /** False when the name could not be kept. */
  readonly onCommit: (name: string) => boolean | Promise<boolean>;
}) {
  const commit = async (field: HTMLInputElement) => {
    const next = field.value.trim();
    if (next === name || !(await onCommit(next))) field.value = name;
  };
  return (
    <input
      key={name}
      type="text"
      aria-label={label}
      defaultValue={name}
      autoComplete="off"
      spellCheck={false}
      className="pv-name"
      onBlur={(event) => void commit(event.currentTarget)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape") event.currentTarget.value = name;
        else if (event.key !== "Enter") return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.blur();
      }}
    />
  );
}

function ProjectRows({ groups }: { readonly groups: ReadonlyArray<SidebarProjectSnapshot> }) {
  const gt = useGT();
  const colors = useProjectColors(groups);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  /** The first number opens the main thread. */
  const shortcutOf = (row: number) => {
    const command = threadJumpCommandForIndex(row + 1);
    return command === null ? null : shortcutLabelForCommand(keybindings, command);
  };
  const rows = pickableProjectGroups(groups).filter(({ isScratch }) => !isScratch);
  const keys = rows.map(({ projectKey }) => projectKey);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) moveProject(rows, String(active.id), String(over.id));
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis, restrictToParentElement]}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={keys} strategy={verticalListSortingStrategy}>
        <ol aria-label={gt`Projects, in the order of the menu`}>
          {rows.map((group, index) => (
            <ProjectRow
              key={group.projectKey}
              group={group}
              color={colors.get(group.projectKey)}
              shortcut={shortcutOf(index)}
              onMove={(steps) => {
                const next = keys[index + steps];
                if (next !== undefined) moveProject(rows, group.projectKey, next);
              }}
            />
          ))}
        </ol>
      </SortableContext>
      <AddProject />
    </DndContext>
  );
}

export function AddProject() {
  return (
    <button
      type="button"
      className="pv-setting pv-setting-add"
      onClick={() => openCommandPalette({ open: "add-project" })}
    >
      <span className="pv-setting-sign">
        <PlusIcon aria-hidden className="size-4" />
      </span>
      <span className="px-2 text-base font-medium">
        <T>Add project</T>
      </span>
    </button>
  );
}

function ProjectRow({
  group,
  color,
  shortcut,
  onMove,
}: {
  readonly group: SidebarProjectSnapshot;
  readonly color: ProjectIconColor | undefined;
  /** What opens it from the menu. */
  readonly shortcut: string | null;
  readonly onMove: (steps: number) => void;
}) {
  const gt = useGT();
  const { updateProjectGroup } = useProjectGroupUpdate();
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: group.projectKey });
  const members = group.memberProjects;
  const rename = async (title: string) =>
    title !== "" &&
    (await updateProjectGroup(members, { title }, gt`Failed to rename project`))._tag === "Success";
  const moveByKey = (event: KeyboardEvent) => {
    const steps = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (steps === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    onMove(steps);
  };
  return (
    <li
      ref={setNodeRef}
      data-testid="window-project"
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("pv-setting", isDragging && "pv-setting-held")}
    >
      <LogoMenu group={group} />
      <span className="min-w-0 flex-1">
        <NameField
          name={group.displayName}
          label={gt`Name of ${{ project: group.displayName }}`}
          onCommit={rename}
        />
        <span className="pv-setting-note">{folderOf(group)}</span>
      </span>
      <ColorPicker group={group} color={color} />
      <kbd className="w-9 text-right font-sans text-xs text-muted-foreground">{shortcut}</kbd>
      <button
        ref={setActivatorNodeRef}
        {...listeners}
        type="button"
        aria-label={gt`Move ${{ project: group.displayName }}, with the arrow keys or by dragging`}
        className="pv-grip"
        onKeyDown={moveByKey}
      >
        <GripVerticalIcon aria-hidden className="size-4" />
      </button>
    </li>
  );
}

/** Where the project is, as short as it still says so. */
const folderOf = ({ memberProjects: [first] }: SidebarProjectSnapshot): string =>
  (first?.workspaceRoot ?? "").replace(/^(?:\/Users|\/home)\/[^/]+(?=\/|$)/, "~");

function LogoMenu({ group }: { readonly group: SidebarProjectSnapshot }) {
  const gt = useGT();
  const { updateProjectGroup } = useProjectGroupUpdate();
  const [picker, setPicker] = useState<"file" | "icon" | null>(null);
  const here = usePrimaryEnvironmentId();
  const members = group.memberProjects;
  const home = members.find(({ environmentId }) => environmentId === here) ?? members[0]!;
  const setLogo = async (faviconPath: string | null, projectIcon: ProjectIconOverride | null) => {
    await updateProjectGroup(
      members,
      { faviconPath, projectIcon },
      gt`Failed to update project icon`,
    );
    for (const { environmentId, workspaceRoot: cwd } of members)
      refreshProjectFaviconUrl({ environmentId, cwd, faviconPath });
  };
  const pickFromDisk = members.every(({ environmentId }) => environmentId === here)
    ? window.desktopBridge?.pickProjectFavicon
    : undefined;
  return (
    <>
      <Menu>
        <MenuTrigger
          render={
            <button
              type="button"
              aria-label={gt`Logo of ${{ project: group.displayName }}`}
              className="pv-setting-sign pv-setting-logo"
            />
          }
        >
          <ProjectLogo group={group} className="size-8" />
        </MenuTrigger>
        <MenuPopup align="start">
          <MenuItem onClick={() => setPicker("file")}>
            <T>Picture…</T>
          </MenuItem>
          <MenuItem onClick={() => setPicker("icon")}>
            <T>Icon, emoji or letters…</T>
          </MenuItem>
          <MenuItem onClick={() => void setLogo(null, null)}>
            <T>Automatic</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
      <ProjectFaviconPickerDialog
        key={String(picker === "file")}
        cwd={home.workspaceRoot}
        environmentId={home.environmentId}
        projectName={group.displayName}
        open={picker === "file"}
        onOpenChange={(open) => setPicker(open ? "file" : null)}
        onSelect={(path) => void setLogo(path, null)}
        {...(pickFromDisk ? { onPickExternal: () => pickFromDisk(home.workspaceRoot) } : {})}
      />
      {picker === "icon" ? (
        <Suspense fallback={null}>
          <ProjectIconPickerDialog
            open
            current={group.projectIcon ?? null}
            projectName={group.displayName}
            onOpenChange={() => setPicker(null)}
            onSelect={(icon) => {
              // An icon and its project have one colour, whichever of the two was picked last.
              if ("color" in icon) setProjectColor(group.projectKey, icon.color);
              void setLogo(null, icon);
            }}
          />
        </Suspense>
      ) : null}
    </>
  );
}

/** A piece of the project's own header, and all the colours it can have. */
function ColorPicker({
  group,
  color,
}: {
  readonly group: SidebarProjectSnapshot;
  readonly color: ProjectIconColor | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const { updateProjectGroup } = useProjectGroupUpdate();
  const [open, setOpen] = useState(false);
  const name = PROJECT_ICON_COLORS.find(({ value }) => value === color)?.label;
  const pick = (next: ProjectIconColor) => {
    setProjectColor(group.projectKey, next);
    setOpen(false);
    const icon = group.projectIcon;
    if (icon && "color" in icon)
      void updateProjectGroup(
        group.memberProjects,
        { projectIcon: { ...icon, color: next } },
        gt`Failed to update project icon`,
      );
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={gt`Colour of ${{ project: group.displayName }}`}
            data-project-art={color}
            className="pv-art pv-art-strip"
          />
        }
      >
        {name === undefined ? null : m(name)}
      </PopoverTrigger>
      <PopoverPopup side="left" align="center" padding="compact">
        <div role="group" aria-label={gt`Colours`} className="pv-colors">
          {PROJECT_ICON_COLORS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-label={m(label)}
              aria-pressed={value === color}
              data-project-art={value}
              className="pv-art"
              onClick={() => pick(value)}
            >
              {value === color ? <CheckIcon aria-hidden className="size-4" /> : null}
            </button>
          ))}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function MachineRow({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const { kind, name, automatic, label, isHere } = useMachine(environmentId);
  return (
    <li className="pv-setting" data-testid="window-machine">
      <span className="pv-setting-sign">
        <EnvironmentMachineIcon aria-hidden kind={kind} className="size-5.5" />
      </span>
      <span className="min-w-0 flex-1">
        <NameField
          name={name}
          label={gt`Name of ${{ computer: name }}`}
          onCommit={(next) => {
            setMachineName(environmentId, next === automatic ? "" : next);
            return next !== "";
          }}
        />
        <span className="pv-setting-note">
          {isHere ? gt`This computer` : gt`Connected in T3 Code`}
          {label ? ` · ${label}` : null}
        </span>
      </span>
    </li>
  );
}

/**
 * Puts a request into the message field of the main thread on the left, below what is written there;
 * null without one.
 */
function useAskMain(): ((request: string) => void) | null {
  const mainRef = useShownMainRef();
  if (mainRef === null) return null;
  return (request) => {
    const { getComposerDraft, setPrompt } = useComposerDraftStore.getState();
    const written = getComposerDraft(mainRef)?.prompt.trim() ?? "";
    if (!written.includes(request))
      setPrompt(mainRef, written === "" ? request : `${written}\n\n${request}`);
    requestWorkspaceFocus({ area: "composer", half: "main" });
  };
}

function AskMainButton({
  request,
  children,
}: {
  readonly request: string;
  readonly children: string;
}) {
  const gt = useGT();
  const ask = useAskMain();
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="sm"
          variant="outline"
          className="min-w-22"
          aria-disabled={ask === null}
          onClick={() => ask?.(request)}
        />
      }
      label={
        ask === null ? gt`Main does it, once you have one` : gt`Writes it to Main. You send it.`
      }
    >
      {children}
    </SharedTooltipTrigger>
  );
}

/** The rule stands in the agents' own files, so whether it is on shows only in what sessions do. */
function GoalsRow() {
  const gt = useGT();
  const sessions = useProjectSessions(null);
  const count = useGoalCount(sessions);
  const isOn = count > 0;
  return (
    <div className="pv-setting" data-testid="window-goals">
      <span className="pv-setting-sign">
        <GoalFlag className="size-5" />
      </span>
      <span className="min-w-0 flex-1 px-2">
        <span className="block text-base leading-7 font-semibold">
          <T>Goals and steps</T>
        </span>
        <span className="line-clamp-2 text-xs leading-4.25 text-muted-foreground">
          {isOn
            ? gt`On. ${{ count }} of ${{ total: sessions.length }} open sessions name their goal.`
            : gt`Off. When sessions name their goal and steps, each row shows how far it is.`}
        </span>
      </span>
      <AskMainButton request={isOn ? GOALS_OFF : GOALS_ON}>
        {isOn
          ? gt({ context: "verb, switches goals off" })`Turn off`
          : gt({ context: "verb, switches goals on" })`Turn on`}
      </AskMainButton>
    </div>
  );
}

function WindowRow({ name }: { readonly name: string }) {
  const gt = useGT();
  const restore = window.desktopBridge?.restoreBundledFrontend;
  const fit = useWindowFit();
  return (
    <div className="pv-setting" data-testid="window-build">
      <span className="pv-setting-sign">
        <WindowMark aria-hidden className="size-5.5" />
      </span>
      <span className="min-w-0 flex-1 px-2">
        <span className="block truncate text-base leading-7 font-semibold">
          {name} <span className="font-normal text-muted-foreground">{WINDOW_BUILD}</span>
        </span>
        <span className="line-clamp-2 text-xs leading-4.25 text-muted-foreground">
          {fit === null ? (
            <T>Unofficial. Made from the source code of T3 Code, not by its makers.</T>
          ) : (
            <span className="text-warning-foreground">
              {gt`Made for T3 Code ${{ madeFor: fit.madeFor }}. Yours is ${{ runsIn: fit.runsIn }}.`}
            </span>
          )}
        </span>
      </span>
      {restore === undefined ? null : (
        <Button size="sm" variant="ghost-muted" onClick={() => void restore()}>
          <T>Back to T3 Code's own</T>
        </Button>
      )}
      {WINDOW_RELEASES === null ? null : (
        <AskMainButton
          request={newestBuild(name, WINDOW_BUILD, WINDOW_RELEASES)}
        >{gt`Get the newest`}</AskMainButton>
      )}
    </div>
  );
}
