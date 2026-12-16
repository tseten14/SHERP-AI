import type { Metadata } from "next";

function canonicalOrigin() {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "");
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash
    )
      return url.origin;
  } catch {
    // A preview can run without a deployment URL.
  }
  return undefined;
}

export const siteOrigin = canonicalOrigin();
// Page metadata and sitemap generation share this opt-in. A canonical URL
// alone should never turn on indexing for a preview deployment.
export const indexable = Boolean(
  siteOrigin &&
  process.env.SITE_INDEXABLE === "true" &&
  (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production"),
);

export function pageMetadata(
  path: string,
  title: string,
  description: string,
  {
    noIndex = false,
    image = "/opengraph-image",
  }: { noIndex?: boolean; image?: string } = {},
): Metadata {
  return {
    title: path === "/" ? { absolute: title } : title,
    description,
    ...(siteOrigin ? { alternates: { canonical: path } } : {}),
    robots: { index: indexable && !noIndex, follow: indexable },
    openGraph: {
      type: "website",
      siteName: "SherpAI",
      title,
      description,
      images: [{ url: image, width: 1200, height: 630, alt: title }],
      ...(siteOrigin ? { url: path } : {}),
    },
  };
}
