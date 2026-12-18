/**
 * Runs `tick` every `everySeconds` seconds: expires stale job offers and moves jobs to the next runner.
 * A tick that is still running when the next one is due makes that one skip, so slow database calls never pile up.
 * Returns a function that stops the worker.
 */
export function startDispatchWorker(
  tick: () => Promise<number>,
  everySeconds: number,
  log: { info: (msg: string) => void; error: (err: unknown, msg: string) => void },
): () => void {
  if (everySeconds <= 0) {
    log.info("Dispatch worker is off (DISPATCH_INTERVAL_SECONDS=0)");
    return () => undefined;
  }
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const moved = await tick();
      if (moved > 0) log.info(`Dispatch worker moved ${moved} job(s)`);
    } catch (e) {
      log.error(e, "Dispatch worker tick failed");
    } finally {
      running = false;
    }
  }, everySeconds * 1000);
  log.info(`Dispatch worker running every ${everySeconds}s`);
  return () => clearInterval(timer);
}