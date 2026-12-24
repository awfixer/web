import { describe, expect, test } from "vitest";

import {
  decryptDiscordToken,
  encryptDiscordToken,
} from "./discord-token-crypto";

const KEY = "test-discord-role-token-key-0123456789abcdef";
const OTHER_KEY = "another-test-key-0123456789abcdefghij";

describe("discord token encryption", () => {
  test("round-trips tokens with AES-GCM", async () => {
    const encrypted = await encryptDiscordToken("access-token-value", KEY);
    expect(encrypted).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(encrypted).not.toContain("access-token-value");
    expect(await decryptDiscordToken(encrypted, KEY)).toBe("access-token-value");
  });

  test("uses a fresh IV for every encryption", async () => {
    const first = await encryptDiscordToken("same", KEY);
    const second = await encryptDiscordToken("same", KEY);
    expect(first).not.toBe(second);
    expect(await decryptDiscordToken(second, KEY)).toBe("same");
  });

  test("rejects the wrong key, tampering, and short keys", async () => {
    const encrypted = await encryptDiscordToken("secret", KEY);
    await expect(decryptDiscordToken(encrypted, OTHER_KEY)).rejects.toThrow();
    const parts = encrypted.split(".");
    const ciphertext = parts[2]!;
    parts[2] = `${ciphertext[0] === "A" ? "B" : "A"}${ciphertext.slice(1)}`;
    await expect(decryptDiscordToken(parts.join("."), KEY)).rejects.toThrow();
    await expect(encryptDiscordToken("x", "short")).rejects.toThrow(
      /at least 32/,
    );
    await expect(decryptDiscordToken("not-a-token", KEY)).rejects.toThrow(
      /Unsupported/,
    );
  });
});
