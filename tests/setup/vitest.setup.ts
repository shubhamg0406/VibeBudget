import { configure } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

if (typeof window !== "undefined") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

afterEach(() => {
  cleanup();
});

if (typeof window !== "undefined") window.scrollTo = (() => undefined) as typeof window.scrollTo;
// Every browser has these; jsdom does not.
const readBlob = (blob: Blob) => new Promise<ArrayBuffer>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as ArrayBuffer); reader.onerror = () => reject(reader.error); reader.readAsArrayBuffer(blob); });
if (!Blob.prototype.text) Blob.prototype.text = function () { return readBlob(this).then((data) => new TextDecoder().decode(data)); };
if (!Blob.prototype.arrayBuffer) Blob.prototype.arrayBuffer = function () { return readBlob(this); };

// On a busy machine a screen can take longer than the usual second to appear.
configure({ asyncUtilTimeout: 5_000 });
