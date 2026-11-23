import { getPublishedProject } from "@sherpai/content";
import { socialImage } from "@/lib/social-image";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const project = getPublishedProject((await params).slug);
  if (!project) return new Response(null, { status: 404 });
  return socialImage(project.title, project.status);
}
