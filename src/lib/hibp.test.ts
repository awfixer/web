import { describe, expect, test, vi } from "vitest";

import {
  checkPasswordBreached,
  parseRangeResponse,
  sha1Hex,
} from "./hibp";

const PASSWORD = "password";
const PASSWORD_SHA1 = "5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8";

describe("hibp k-anonymity client", () => {
  test("hashes passwords with SHA-1 in uppercase hex", async () => {
    expect(await sha1Hex(PASSWORD)).toBe(PASSWORD_SHA1);
  });

  test("parses matching range entries and ignores padding", () => {
    expect(
      parseRangeResponse(
        "0000000000000000000000000000000000:0\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:1000\r\n",
        "1E4C9B93F3F0682250B6CF8331B7EE68FD8",
      ),
    ).toBe(1000);
    expect(
      parseRangeResponse(
        "0000000000000000000000000000000000:0\r\n",
        "1E4C9B93F3F0682250B6CF8331B7EE68FD8",
      ),
    ).toBe(0);
  });

  test("only sends the five-character hash prefix to the range API", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(
        "1E4C9B93F3F0682250B6CF8331B7EE68FD8:12345\r\n",
        { status: 200 },
      ),
    );

    const result = await checkPasswordBreached(PASSWORD, fetcher);
    expect(result).toEqual({ status: "compromised", count: 12345 });
    expect(fetcher).toHaveBeenCalledTimes(1);

    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("https://api.pwnedpasswords.com/range/5BAA6");
    expect(new URL(String(url)).pathname).toBe("/range/5BAA6");
    expect(new URL(String(url)).search).toBe("");
    expect(String(url)).not.toContain(PASSWORD_SHA1);
    expect(JSON.stringify(init)).not.toContain(PASSWORD);
    expect(JSON.stringify(init)).not.toContain(PASSWORD_SHA1);
    expect(init?.body).toBeUndefined();
    expect(init?.method).toBe("GET");
    expect(init?.headers).toEqual({ "Add-Padding": "true" });
  });

  test("reports safe passwords and fails open when the API is unavailable", async () => {
    const safeFetch = vi.fn<typeof fetch>(async () =>
      new Response("0000000000000000000000000000000000:0\r\n", {
        status: 200,
      }),
    );
    await expect(checkPasswordBreached(PASSWORD, safeFetch)).resolves.toEqual({
      status: "safe",
    });

    const failingFetch = vi.fn<typeof fetch>(async () => {
      throw new Error("network down");
    });
    await expect(
      checkPasswordBreached(PASSWORD, failingFetch),
    ).resolves.toEqual({ status: "unavailable" });

    const errorFetch = vi.fn<typeof fetch>(async () =>
      new Response("nope", { status: 503 }),
    );
    await expect(
      checkPasswordBreached(PASSWORD, errorFetch),
    ).resolves.toEqual({ status: "unavailable" });
  });
});
