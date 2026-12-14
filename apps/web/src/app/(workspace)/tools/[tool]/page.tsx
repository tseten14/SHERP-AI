import { notFound } from "next/navigation";
import { companions } from "@/lib/companion-apps";
import { pageMetadata } from "@/lib/site";

type Props = { params: Promise<{ tool: string }> };

async function findTool({ params }: Props) {
  const { tool } = await params;
  const app = companions.find(({ id }) => id === tool);
  if (!app) notFound();
  return app;
}

export async function generateMetadata(props: Props) {
  const app = await findTool(props);
  return pageMetadata(
    app.href,
    app.label,
    `Open ${app.label} in the SherpAI workspace.`,
    { noIndex: true },
  );
}

export default async function ToolPage(props: Props) {
  // Validate direct URLs here. WorkspaceShell owns the iframe across route changes.
  await findTool(props);
  return null;
}
