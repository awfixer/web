import { describe, expect, it, vi } from "vitest";

import { pingHeartbeat } from "./heartbeat";

describe("pingHeartbeat", () => {
  it("pings the configured Better Stack heartbeat URL", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));

    await expect(
      pingHeartbeat(
        "https://uptime.betterstack.com/api/v1/heartbeat/abc",
        fetchMock as unknown as typeof fetch,
      ),
    ).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://uptime.betterstack.com/api/v1/heartbeat/abc",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("skips when no heartbeat URL is configured", async () => {
    const fetchMock = vi.fn();
    await expect(
      pingHeartbeat(undefined, fetchMock as unknown as typeof fetch),
    ).resolves.toBe(false);
    await expect(
      pingHeartbeat("  ", fetchMock as unknown as typeof fetch),
    ).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns false on HTTP failure and network errors without throwing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failing = vi.fn(async () => new Response(null, { status: 503 }));
    await expect(
      pingHeartbeat("https://example.test/hb", failing as unknown as typeof fetch),
    ).resolves.toBe(false);

    const throwing = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(
      pingHeartbeat(
        "https://example.test/hb",
        throwing as unknown as typeof fetch,
      ),
    ).resolves.toBe(false);
    expect(warn).toHaveBeenCalledWith("[betterstack] heartbeat failed", 503);
    expect(warn).toHaveBeenCalledWith("[betterstack] heartbeat failed", "offline");
  });
});
