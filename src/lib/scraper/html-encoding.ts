/** Bytes searched for a `<meta charset>`: browsers look at the first 1024, some sites put it a bit later. */
const META_SEARCH_BYTES = 4096;

const CHARSET = /charset\s*=\s*["']?\s*([\w-]+)/i;
const META_CHARSET = /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i;

function decoderFor(label: string | undefined): TextDecoder | null {
  if (!label) return null;
  try {
    return new TextDecoder(label);
  } catch {
    return null; // Not a charset name.
  }
}

/** Decodes a page with the charset it declares, first in the header and then in its HTML. UTF-8 when it declares none. */
export function decodeHtml(bytes: Uint8Array, contentType?: string): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, META_SEARCH_BYTES));
  const decoder =
    decoderFor(contentType?.match(CHARSET)?.[1]) ?? decoderFor(head.match(META_CHARSET)?.[1]) ?? new TextDecoder();
  return decoder.decode(bytes);
}
