export function requestMediaType(request: Request) {
  return request.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
}

export function exceedsDeclaredSize(request: Request, limit: number) {
  return Number(request.headers.get("content-length")) > limit;
}

export async function readBoundedBody(request: Request, limit: number) {
  if (exceedsDeclaredSize(request, limit)) return null;
  // Chunked requests can omit Content-Length, so count actual bytes as they arrive.
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > limit) {
          void reader.cancel().catch(() => undefined);
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  const buffer = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer;
}

const maxAccountFormBytes = 16 * 1024;

export async function readAccountForm(request: Request) {
  const type = requestMediaType(request);
  if (
    type !== "application/x-www-form-urlencoded" &&
    type !== "multipart/form-data"
  )
    return { status: 415 as const };
  try {
    const body = await readBoundedBody(request, maxAccountFormBytes);
    if (!body) return { status: 413 as const };
    const form = await new Response(body, {
      headers: request.headers,
    }).formData();
    return { form };
  } catch {
    return { status: 400 as const };
  }
}
