import axe from "axe-core";
import { expect } from "vitest";

// Component-level accessibility gate. The full-page browser audit
// (scripts/audit/axe.mjs) remains the source of truth for layout-dependent
// rules; these flags are the ones jsdom cannot evaluate or that need a whole
// document rather than a rendered fixture.
const JSDOM_DISABLED_RULES = {
  "color-contrast": { enabled: false },
  "landmark-one-main": { enabled: false },
  region: { enabled: false },
};

/** Runs axe-core's WCAG + best-practice tags against a rendered fixture. */
export async function expectNoAxeViolations(container: Element): Promise<void> {
  const results = await axe.run(container, {
    runOnly: {
      type: "tag",
      values: [
        "wcag2a",
        "wcag2aa",
        "wcag21a",
        "wcag21aa",
        "wcag22aa",
        "best-practice",
      ],
    },
    rules: JSDOM_DISABLED_RULES,
    resultTypes: ["violations"],
  });
  expect(
    results.violations.map(
      (violation) =>
        `${violation.id}: ${violation.help} (${violation.nodes.length} node(s))`,
    ),
  ).toEqual([]);
}
