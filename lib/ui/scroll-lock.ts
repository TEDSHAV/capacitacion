let lockCount = 0;
let prevBodyOverflow = "";
let prevMainOverflow = "";

/**
 * Reference-counted scroll lock for both `document.body` and the dashboard's
 * `<main>` scroll container (used by PWALayout). Safe for nested modals.
 */
export function lockScroll(): () => void {
  if (typeof document === "undefined") return () => {};

  if (lockCount === 0) {
    prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const main = document.querySelector("main");
    if (main) {
      prevMainOverflow = main.style.overflow;
      main.style.overflow = "hidden";
    }
  }
  lockCount += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = prevBodyOverflow;
      const main = document.querySelector("main");
      if (main) {
        main.style.overflow = prevMainOverflow;
      }
    }
  };
}
