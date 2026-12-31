export async function gzipText(text: string): Promise<ArrayBuffer> {
  const input = new TextEncoder().encode(text);
  const stream = new Blob([input]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export async function gunzipToText(data: ReadableStream<Uint8Array> | ArrayBuffer): Promise<string> {
  const sourceStream =
    data instanceof ArrayBuffer
      ? new Blob([data]).stream()
      : data;
  const decompressed = (sourceStream as unknown as ReadableStream<BufferSource>).pipeThrough(
    new DecompressionStream('gzip')
  );
  return new Response(decompressed).text();
}
