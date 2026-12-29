/**
 * The name this copy goes by when it is passed on to others, set when it is built. T3's own name
 * and marks are not part of its licence; without a name here the window keeps them.
 */
export const WINDOW_NAME: string | null = import.meta.env.VITE_WINDOW_NAME || null;

/** Which build it is. */
export const WINDOW_BUILD: string | null = import.meta.env.VITE_WINDOW_BUILD || null;

const source = import.meta.env.VITE_WINDOW_SOURCE;
const key = import.meta.env.VITE_WINDOW_KEY;
/** Where the newest one is, always over https, and the public half of the key that signs them all. */
export const WINDOW_RELEASES: { readonly source: string; readonly key: string } | null =
  source?.startsWith("https://") && key ? { source, key } : null;
