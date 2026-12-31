/** Milliseconds for measuring how long something took: unlike the system clock, never set back or ahead. */
export const monotonic = () => performance.now();
