export interface VerifyDiscordSignatureParams {
  publicKeyHex: string;
  timestamp: string;
  body: Uint8Array;
  signatureHex: string;
}

const PUBLIC_KEY_HEX_LENGTH = 64;
const SIGNATURE_HEX_LENGTH = 128;

export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) return null;

  const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2));

  for (let index = 0; index < bytes.length; index += 1) {
    const byte = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
    if (Number.isNaN(byte)) return null;
    bytes[index] = byte;
  }

  return bytes;
}

/**
 * Verifies Discord's Ed25519 request signature over `timestamp || body`.
 * Any malformed input or unsupported key returns false rather than throwing.
 */
export async function verifyDiscordSignature({
  publicKeyHex,
  timestamp,
  body,
  signatureHex,
}: VerifyDiscordSignatureParams): Promise<boolean> {
  if (
    publicKeyHex.length !== PUBLIC_KEY_HEX_LENGTH ||
    signatureHex.length !== SIGNATURE_HEX_LENGTH
  ) {
    return false;
  }

  const publicKey = hexToBytes(publicKeyHex);
  const signature = hexToBytes(signatureHex);
  if (!publicKey || !signature) return false;

  const timestampBytes = new TextEncoder().encode(timestamp);
  const message = new Uint8Array(timestampBytes.length + body.length);
  message.set(timestampBytes, 0);
  message.set(body, timestampBytes.length);

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      publicKey,
      { name: "Ed25519" },
      false,
      ["verify"],
    );

    return await crypto.subtle.verify("Ed25519", key, signature, message);
  } catch {
    return false;
  }
}
