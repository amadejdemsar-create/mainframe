import { createContext, type ReactNode } from "react";

/** What the layout around a thread puts first in the thread's header, in place of its project. */
export const ChatHeaderLeadingContext = createContext<ReactNode>(null);

/** What it puts first in the tab row of the thread's own panel. */
export const PanelLeadingContext = createContext<ReactNode>(null);
