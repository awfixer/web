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
afterEach(cleanup);
