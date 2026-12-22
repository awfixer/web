// Registers @testing-library/jest-dom's matchers (toHaveTextContent etc.)
// with vitest's expect, including their types.
import "@testing-library/jest-dom/vitest";
// Registers @solidjs/diagnostics' matchers (toHaveNoDiagnostics,
// toStayWithinRerunBudget, toHaveNoWaste, toHaveNoSilentHolds, ...).
import "@solidjs/diagnostics/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@solidjs/testing-library";

// globals: false means @solidjs/testing-library cannot auto-register its
// cleanup hook; unmount rendered trees so DOM nodes and reactive owners never
// leak between tests.
afterEach(() => {
  cleanup();
  // cleanup() only unmounts components. Document-level state (theme classes
  // from src/lib/theme.ts, head mutations, storage) persists in the shared
  // jsdom and would leak into the next test in the same worker.
  if (typeof document !== "undefined") {
    document.documentElement.className = "";
    document.title = "";
    document.head
      .querySelectorAll(
        "meta[data-acw], link[rel~='canonical'], meta[property^='og:'], meta[name^='twitter:']",
      )
      .forEach((node) => node.remove());
  }
  if (typeof localStorage !== "undefined") localStorage.clear();
});
