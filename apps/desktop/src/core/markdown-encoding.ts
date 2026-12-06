export type MarkdownDecodeResult =
  | { ok: true; text: string; hadBom: boolean }
  | { ok: false; reason: "non_utf8" };

export function decodeMarkdownBytes(bytes: Uint8Array): MarkdownDecodeResult {
  let payload = bytes;
  let hadBom = false;
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    hadBom = true;
    payload = bytes.subarray(3);
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(payload);
    return { ok: true, text, hadBom };
  } catch {
    return { ok: false, reason: "non_utf8" };
  }
}

export function encodeMarkdownUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}