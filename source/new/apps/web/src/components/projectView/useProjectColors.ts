import type { ProjectIconColor } from "@t3tools/contracts/project";

import { projectColorsOf } from "../../projectIdentity";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useWindowChoices } from "./windowChoices";

/** The colour of each project, by its key. */
export function useProjectColors(
  groups: ReadonlyArray<SidebarProjectSnapshot>,
): ReadonlyMap<string, ProjectIconColor> {
  return projectColorsOf(
    groups,
    useWindowChoices(({ colors }) => colors),
  );
}
