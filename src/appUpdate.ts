/**
 * Brings a new version of the app onto the screen. The browser keeps a saved copy of the app, and
 * a new copy waits until this page lets it take over: at once when nothing is open, otherwise
 * after a tap on the "New version ready" bar. The old copy stays complete until then.
 */

export interface UpdatePage {
  /** Something is open or being typed that a reload would lose. */
  isBusy: () => boolean;
  reload: () => void;
  /** Shows the bar. `accept` is what its button does. */
  offer: (accept: () => void) => void;
}

const CHECK_EVERY = 60_000;
const RELOADED_AT = "vibebudget_updated_at";

export const watchForUpdates = async (workers: ServiceWorkerContainer, page: UpdatePage) => {
  let registration: ServiceWorkerRegistration | undefined;
  let isFirstInstall = !workers.controller;
  let tookOver = false; let accepted = false; let reloading = false; let checkedAt = Date.now();

  const reload = () => {
    if (reloading) return;
    reloading = true;
    sessionStorage.setItem(RELOADED_AT, String(Date.now()));
    page.reload();
  };
  // A second reload right after the first would mean something is wrong, so then the person decides.
  const justReloaded = () => Date.now() - Number(sessionStorage.getItem(RELOADED_AT) || 0) < 30_000;
  const switchOver = () => {
    if (tookOver || !registration?.waiting) reload();
    else registration.waiting.postMessage({ type: "SKIP_WAITING" });
  };
  const settle = () => {
    if (!tookOver && !registration?.waiting) return;
    if (page.isBusy() || justReloaded()) page.offer(() => { accepted = true; switchOver(); });
    else switchOver();
  };

  workers.addEventListener("controllerchange", () => {
    if (isFirstInstall) { isFirstInstall = false; return; }
    // Another tab may have let the new version in while something is open here.
    tookOver = true;
    if (accepted) reload(); else settle();
  });

  registration = await workers.register("/sw.js");
  isFirstInstall = !registration.active;
  const follow = (worker: ServiceWorker | null) => worker?.addEventListener("statechange", () => {
    if (worker.state === "installed" && registration?.active) settle();
  });
  follow(registration.installing);
  registration.addEventListener("updatefound", () => follow(registration!.installing));
  settle();

  document.addEventListener("visibilitychange", () => {
    // Leaving the page is a good moment to switch, and so is coming back to it.
    settle();
    if (document.visibilityState !== "visible" || Date.now() - checkedAt < CHECK_EVERY) return;
    checkedAt = Date.now();
    registration!.update().catch(() => undefined);
  });
};

/**
 * Whether a reload could lose something. It looks at the page itself, so a new form or dialog
 * counts without any extra code. Anything else that must not be interrupted gets `data-keep-open`.
 */
export const watchForWork = () => {
  const edited = new Set<Element>();
  let touchedAt = 0;
  const touch = () => { touchedAt = Date.now(); };
  const edit = (event: Event) => { touch(); if (event.target instanceof Element) edited.add(event.target); };
  for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, touch, true);
  for (const type of ["input", "change"]) document.addEventListener(type, edit, true);

  return () => {
    for (const element of edited) if (!element.isConnected) edited.delete(element);
    return edited.size > 0
      // A tap a moment ago may still be saving something.
      || Date.now() - touchedAt < 5_000
      || document.querySelector('form, textarea, [role="dialog"], [data-keep-open]') !== null
      || Boolean(document.activeElement?.matches("input, select, [contenteditable=true]"))
      // Every settings screen is a form, an import or a review.
      || /^\/settings\/./.test(window.location.pathname)
      // On the way back from signing in.
      || /[?#&](code|access_token|error)=/.test(window.location.href);
  };
};
