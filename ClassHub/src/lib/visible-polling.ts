/**
 * Refresh while the page is visible. Wait for each refresh to finish before
 * scheduling the next one so slow responses cannot accumulate.
 */
export function pollWhileVisible(refresh: () => void | Promise<void>, delay: number) {
  let stopped = false;
  let running = false;
  let timer: number | undefined;

  function clearTimer() {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
  }

  async function run() {
    clearTimer();
    if (stopped || running || document.hidden) return;
    running = true;
    try {
      await refresh();
    } finally {
      running = false;
      if (!stopped && !document.hidden) timer = window.setTimeout(run, delay);
    }
  }

  function onVisibilityChange() {
    clearTimer();
    if (!document.hidden) void run();
  }

  document.addEventListener("visibilitychange", onVisibilityChange);
  void run();
  return () => {
    stopped = true;
    clearTimer();
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
