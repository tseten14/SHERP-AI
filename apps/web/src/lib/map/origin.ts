// Next's Node adapter can reconstruct a loopback request URL with "localhost"
// even when the browser used 127.0.0.1. The HTTP Host retains the public host.
export function sameMapOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const url = new URL(request.url);
  const host = request.headers.get("host");
  return (
    origin === url.origin ||
    (host !== null && origin === url.protocol + "//" + host) ||
    (!!process.env.NEXT_PUBLIC_SITE_URL &&
      origin === process.env.NEXT_PUBLIC_SITE_URL)
  );
}
