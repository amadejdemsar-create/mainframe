import type { ProjectIconColor } from "@t3tools/contracts/project";
import { useEffect } from "react";
import { create } from "zustand";
import { shallow } from "zustand/shallow";

import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useProjectColors } from "./useProjectColors";

/**
 * The colour of each project by its name, which is all T3 has where it draws the initials of one
 * without a logo.
 */
const useTileColors = create<Readonly<Record<string, ProjectIconColor>>>()(() => ({}));

export const useTileColor = (projectName: string | undefined): ProjectIconColor | undefined =>
  useTileColors((colors) => (projectName === undefined ? undefined : colors[projectName]));

export function useKeepTileColors(groups: ReadonlyArray<SidebarProjectSnapshot>): void {
  const colors = useProjectColors(groups);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- T3 draws the initials in many places outside this tree
  useEffect(() => {
    const byName = Object.fromEntries(
      groups.flatMap(({ projectKey, displayName, memberProjects }) => {
        const color = colors.get(projectKey);
        return color === undefined
          ? []
          : [displayName, ...memberProjects.map(({ title }) => title)].map((name) => [name, color]);
      }),
    );
    if (!shallow(useTileColors.getState(), byName)) useTileColors.setState(byName, true);
  }, [colors, groups]);
}
