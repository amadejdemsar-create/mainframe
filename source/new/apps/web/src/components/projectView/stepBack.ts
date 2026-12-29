/** The presses of Escape that go a step back in the window, unless something on their way takes them. */
const steppingBack = new WeakSet<KeyboardEvent>();

export const markStepsBack = (event: KeyboardEvent): void => {
  steppingBack.add(event);
};

export const stepsBack = (event: KeyboardEvent): boolean => steppingBack.has(event);
