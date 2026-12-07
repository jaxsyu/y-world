/** Convert SuperDoc export Blob to bytes for Rust IPC. */
export async function docxBlobToUint8Array(blob: Blob): Promise<Uint8Array> {
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}