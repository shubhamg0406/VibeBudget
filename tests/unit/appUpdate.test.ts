import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchForUpdates, watchForWork } from "../../src/appUpdate";

class Worker extends EventTarget { state = "installing"; postMessage = vi.fn(); }
class Registration extends EventTarget {
  active: Worker | null = null; waiting: Worker | null = null; installing: Worker | null = null; update = vi.fn(async () => undefined);
  /** A new version is downloaded and waits. */
  arrive() {
    const worker = new Worker(); this.installing = worker; this.dispatchEvent(new Event("updatefound"));
    this.installing = null; if (this.active) this.waiting = worker; else this.active = worker;
    worker.state = "installed"; worker.dispatchEvent(new Event("statechange"));
    return worker;
  }
}
const start = async ({ installed = true, busy = false } = {}) => {
  const registration = new Registration(); if (installed) registration.active = new Worker();
  const workers = Object.assign(new EventTarget(), { controller: installed ? registration.active : null, register: async () => registration });
  const page = { busy, isBusy: () => page.busy, reload: vi.fn(), offer: vi.fn() };
  await watchForUpdates(workers as unknown as ServiceWorkerContainer, page);
  return { registration, page, takeOver: () => { registration.waiting = null; workers.dispatchEvent(new Event("controllerchange")); } };
};

beforeEach(() => { sessionStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-01-01")); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; window.history.replaceState(null, "", "/"); });

describe("a new version", () => {
  it("does not reload when the app is saved for the first time", async () => {
    const { registration, page, takeOver } = await start({ installed: false });
    registration.arrive(); takeOver();
    expect(page.reload).not.toHaveBeenCalled(); expect(page.offer).not.toHaveBeenCalled();
    // The next one, in the same visit, counts.
    registration.arrive(); takeOver(); expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it("is let in and reloads once when nothing is open", async () => {
    const { registration, page, takeOver } = await start();
    const worker = registration.arrive();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" }); expect(page.reload).not.toHaveBeenCalled();
    takeOver(); takeOver(); expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it("waits behind the bar while something is open", async () => {
    const { registration, page, takeOver } = await start({ busy: true });
    const worker = registration.arrive();
    expect(worker.postMessage).not.toHaveBeenCalled(); expect(page.offer).toHaveBeenCalledTimes(1);
    page.offer.mock.calls[0][0](); takeOver(); expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload an open form when another tab lets the version in", async () => {
    const { page, takeOver } = await start({ busy: true });
    takeOver(); expect(page.reload).not.toHaveBeenCalled();
    page.offer.mock.calls[0][0](); expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it("asks instead of reloading again right after a reload", async () => {
    sessionStorage.setItem("vibebudget_updated_at", String(Date.now() - 5_000));
    const { registration, page } = await start(); registration.arrive();
    expect(page.reload).not.toHaveBeenCalled(); expect(page.offer).toHaveBeenCalled();
  });

  it("is looked for when the tab is opened again, at most once a minute", async () => {
    const { registration } = await start();
    const show = () => document.dispatchEvent(new Event("visibilitychange"));
    show(); expect(registration.update).not.toHaveBeenCalled();
    vi.advanceTimersByTime(61_000); show(); show(); expect(registration.update).toHaveBeenCalledTimes(1);
  });
});

describe("what a reload would lose", () => {
  it("counts typing, forms, dialogs, running work, settings screens and signing in", () => {
    const isBusy = watchForWork(); expect(isBusy()).toBe(false);
    for (const html of ["<form></form>", "<textarea></textarea>", '<div role="dialog"></div>', "<div data-keep-open></div>"]) { document.body.innerHTML = html; expect(isBusy()).toBe(true); }
    document.body.innerHTML = "<input>"; expect(isBusy()).toBe(false);
    document.querySelector("input")!.dispatchEvent(new Event("input", { bubbles: true })); vi.advanceTimersByTime(60_000); expect(isBusy()).toBe(true);
    document.body.innerHTML = ""; expect(isBusy()).toBe(false);
    for (const [path, busy] of [["/settings", false], ["/settings/google-sheet", true], ["/?code=abc", true], ["/transactions", false]] as const) { window.history.replaceState(null, "", path); expect(isBusy()).toBe(busy); }
    window.history.replaceState(null, "", "/"); document.dispatchEvent(new Event("pointerdown")); expect(isBusy()).toBe(true);
    vi.advanceTimersByTime(6_000); expect(isBusy()).toBe(false);
  });
});
