// The OTLP metrics encoder exists as three hand-mirrored copies (one per
// deployable: site Worker, bot edge Worker, Medusa) because the repo has no
// shared package across them. A one-sided edit here is how the telemetry
// contract rots silently — the other services would keep the old wire format
// while one ships a new one. This suite pins the mirrors byte-for-byte so a
// drift fails loudly instead of shipping a divergent encoder.
//
// Deliberate divergence is fine: update all three files in the same commit
// (or, if a deployable truly needs a different encoder, change this test and
// document the split in each file's header comment).
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const repoRoot = new URL("../../", import.meta.url);

const OTLP_METRICS_COPIES = [
  "src/server/otlp-metrics.ts",
  "bot/edge/src/otlp-metrics.ts",
  "medusa/src/lib/otlp-metrics.ts",
] as const;

describe("otlp-metrics mirrored copies", () => {
  it("are byte-identical across the three deployables", () => {
    const [primary, ...mirrors] = OTLP_METRICS_COPIES.map((path) =>
      readFileSync(new URL(path, repoRoot), "utf8"),
    );
    for (let index = 0; index < mirrors.length; index++) {
      expect(mirrors[index]).toBe(primary);
    }
  });

  it("each copy documents the mirroring rule", () => {
    for (const path of OTLP_METRICS_COPIES) {
      const source = readFileSync(new URL(path, repoRoot), "utf8");
      expect(
        source,
        `${path} dropped its header note about the mirrored copies`,
      ).toContain("byte-identical across the three deployables");
      expect(
        source,
        `${path} dropped its header note about the sync test`,
      ).toContain("otlp-metrics-sync.test.ts");
    }
  });
});
