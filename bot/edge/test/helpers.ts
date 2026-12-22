export function toHex(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export interface TestSigner {
  publicKeyHex: string;
  sign(timestamp: string, body: string): Promise<string>;
}

export async function createTestSigner(): Promise<TestSigner> {
  const keyPair = (await crypto.subtle.generateKey(
    { name: "Ed25519" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;

  const publicKeyRaw = (await crypto.subtle.exportKey(
    "raw",
    keyPair.publicKey,
  )) as ArrayBuffer;
  const encoder = new TextEncoder();

  return {
    publicKeyHex: toHex(publicKeyRaw),
    async sign(timestamp, body) {
      const message = encoder.encode(timestamp + body);
      const signature = await crypto.subtle.sign(
        "Ed25519",
        keyPair.privateKey,
        message,
      );
      return toHex(signature);
    },
  };
}
