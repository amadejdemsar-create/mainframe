import { type FocusEvent, type PointerEvent, useState } from "react";

import { holdOrder } from "./projectView.logic";

/** Keeps what a list showed when the pointer or the keyboard came into it, until both have left. */
export function useHeld<T>() {
  const [held, setHeld] = useState<T | null>(null);
  const release = () => setHeld(null);
  return {
    held,
    setHeld,
    release,
    /** Lets go once a card beside the list has closed, unless the list is in use again. */
    releaseLeft: (list: HTMLElement | null) => {
      if (list?.matches(":hover") || list?.querySelector(":focus-visible")) return;
      release();
    },
    /** The list's handlers; `shown` is read as the hold begins. */
    holding: (shown: () => T) => {
      const take = () => setHeld((last) => last ?? shown());
      return {
        onPointerEnter: take,
        onPointerLeave: ({ currentTarget: list }: PointerEvent<HTMLElement>) => {
          // The way to a row's card leads out of the list.
          if (list.querySelector(":focus-visible, [data-popup-open]") === null) release();
        },
        onFocus: take,
        onBlur: ({ currentTarget: list, relatedTarget: next }: FocusEvent<HTMLElement>) => {
          if (!list.contains(next) && !list.matches(":hover")) release();
        },
      };
    },
  };
}

/** Rows keep their order while the pointer or the keyboard is among them. */
export function useHeldOrder<T>(items: ReadonlyArray<T>, keyOf: (item: T) => string) {
  const { held, holding, release } = useHeld<ReadonlyArray<string>>();
  return { rows: holdOrder(items, held, keyOf), hold: holding(() => items.map(keyOf)), release };
}
