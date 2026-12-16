// Settings and docs:check share this list. Only these handbooks have site URLs.
// DEVELOPER_GUIDE.md covers repository setup separately from the in-app guide.
export const guides = {
  "user-guide": {
    file: "USER_GUIDE.md",
    title: "User guide",
    description:
      "Find a workspace, compare routes, save a driving scene and check what a map or model result means.",
  },
  "developer-guide": {
    file: "SYSTEM_DESIGN.md",
    title: "Developer guide",
    description:
      "Start SherpAI locally, trace a request through the services and check a build before release.",
  },
};

// Settings uses the same fragment for a heading, its contents link and link checks.
export function headingId(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
