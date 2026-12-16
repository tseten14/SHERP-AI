export function companionMount(id) {
  return `/local-tools/${id}/`;
}

function loopback(url) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

function hosted(env) {
  if (env.VERCEL === "1") return true;
  const origin = env.SHERPAI_PUBLIC_ORIGIN?.trim();
  if (!origin) return false;
  const url = URL.parse(origin);
  return !url || !loopback(url);
}

// A loopback iframe on a hosted page would point at the visitor's machine.
// Only local deployments may fall back to a companion's development port.
export function companionTarget(app, env = process.env) {
  const managed = hosted(env);
  const candidate = app.url?.trim() || (managed ? app.published : app.local);
  const url = candidate && URL.parse(candidate);
  if (!url || url.username || url.password) return null;
  if (managed && (url.protocol !== "https:" || loopback(url))) return null;
  return ["http:", "https:"].includes(url.protocol) ? url : null;
}

// Only a local development gateway may receive the host cookie for readiness.
export function localMountAllowed(configured, env = process.env) {
  const origin = URL.parse(env.SHERPAI_DEV_ORIGIN || "");
  if (
    !origin ||
    hosted(env) ||
    origin.protocol !== "http:" ||
    !loopback(origin) ||
    origin.href !== origin.origin + "/"
  )
    return false;
  if (!configured?.trim()) return true;
  const url = URL.parse(configured);
  return Boolean(
    url &&
    loopback(url) &&
    !url.username &&
    !url.password &&
    ["http:", "https:"].includes(url.protocol),
  );
}
