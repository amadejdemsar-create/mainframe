import type { ProjectIconColor } from "@t3tools/contracts/project";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../../lib/storage";

/** What only this window knows; a project's name and logo are T3's own and stay there. */
interface WindowChoices {
  /** The colour picked for a project, by project group key. */
  readonly colors: Readonly<Record<string, ProjectIconColor>>;
  /** The projects in the order set by hand, by project group key; any other comes after them. */
  readonly order: ReadonlyArray<string>;
  /** What the user calls a computer, by environment id. */
  readonly machineNames: Readonly<Record<string, string>>;
}

export const useWindowChoices = create<WindowChoices>()(
  persist((): WindowChoices => ({ colors: {}, order: [], machineNames: {} }), {
    name: "t3code:window-choices:v1",
    storage: createJSONStorage(() =>
      resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
    ),
  }),
);

export function setProjectColor(projectKey: string, color: ProjectIconColor): void {
  useWindowChoices.setState(({ colors }) => ({ colors: { ...colors, [projectKey]: color } }));
}

/** Puts a project where another one stands, in the list as it is shown. */
export function moveProject(
  shown: ReadonlyArray<{ readonly projectKey: string }>,
  projectKey: string,
  toKey: string,
): void {
  const keys = shown.map((project) => project.projectKey);
  const from = keys.indexOf(projectKey);
  const to = keys.indexOf(toKey);
  if (from < 0 || to < 0 || from === to) return;
  useWindowChoices.setState({ order: keys.toSpliced(from, 1).toSpliced(to, 0, projectKey) });
}

export function setMachineName(environmentId: string, name: string): void {
  useWindowChoices.setState(({ machineNames }) => {
    const { [environmentId]: _before, ...others } = machineNames;
    return { machineNames: name === "" ? others : { ...others, [environmentId]: name } };
  });
}

/** The projects as the user placed them; without a choice they stay as they come. */
export function placeProjects<T extends { readonly projectKey: string }>(
  projects: ReadonlyArray<T>,
  order: ReadonlyArray<string>,
): ReadonlyArray<T> {
  if (order.length === 0) return projects;
  const placeOf = ({ projectKey }: T) => {
    const place = order.indexOf(projectKey);
    return place < 0 ? order.length : place;
  };
  return projects.toSorted((left, right) => placeOf(left) - placeOf(right));
}
