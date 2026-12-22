import { describe, expect, it } from "vitest";
import { hexToBytes, verifyDiscordSignature } from "../src/discord";
import { createTestSigner } from "./helpers";

describe("hexToBytes", () => {
  it("decodes hex", () => {
    expect(Array.from(hexToBytes("00ff10") ?? [])).toEqual([0, 255, 16]);
  });

  it("returns null for malformed hex", () => {
    expect(hexToBytes("abc")).toBeNull();
    expect(hexToBytes("zz")).toBeNull();
  });
});

describe("verifyDiscordSignature", () => {
  it("accepts a valid signature over timestamp and body", async () => {
    const signer = await createTestSigner();
    const timestamp = "1700000000";
    const body = '{"type":1}';
    const signatureHex = await signer.sign(timestamp, body);

    await expect(
      verifyDiscordSignature({
        publicKeyHex: signer.publicKeyHex,
        timestamp,
        body: new TextEncoder().encode(body),
        signatureHex,
      }),
    ).resolves.toBe(true);
  });

  it("rejects a tampered body", async () => {
    const signer = await createTestSigner();
    const timestamp = "1700000000";
    const signatureHex = await signer.sign(timestamp, '{"type":1}');

    await expect(
      verifyDiscordSignature({
        publicKeyHex: signer.publicKeyHex,
        timestamp,
        body: new TextEncoder().encode('{"type":2}'),
        signatureHex,
      }),
    ).resolves.toBe(false);
  });

  it("rejects a different timestamp", async () => {
    const signer = await createTestSigner();
    const body = '{"type":1}';
    const signatureHex = await signer.sign("1700000000", body);

    await expect(
      verifyDiscordSignature({
        publicKeyHex: signer.publicKeyHex,
        timestamp: "1700000001",
        body: new TextEncoder().encode(body),
        signatureHex,
      }),
    ).resolves.toBe(false);
  });

  it("rejects malformed keys and signatures without throwing", async () => {
    await expect(
      verifyDiscordSignature({
        publicKeyHex: "zz",
        timestamp: "1700000000",
        body: new Uint8Array(),
        signatureHex: "zz",
      }),
    ).resolves.toBe(false);

    await expect(
      verifyDiscordSignature({
        publicKeyHex: "0".repeat(64),
        timestamp: "1700000000",
        body: new Uint8Array(),
        signatureHex: "0".repeat(128),
      }),
    ).resolves.toBe(false);
  });
});
