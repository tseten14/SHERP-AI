// Shared by the public directory, the in-tool switcher and the account pages.
const icons = {
  fullscreen: "M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5",
  fullscreenExit: "M4 9h5V4m6 0v5h5M9 20v-5H4m16 0h-5v5",
  chat: "M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-8l-5 3v-3.2A3 3 0 0 1 3 15V7a3 3 0 0 1 3-3Z M8 11h.1m3.9 0h.1m3.9 0h.1",
  close: "M6 6l12 12M6 18 18 6",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0 M16 16l5 5",
  home: "M3 10l9-7 9 7v10H15v-7H9v7H3z",
  map: "M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16m6-14v16",
  car: "M4 10l2-5h12l2 5M2 9l2 1h16l2-1M4 10l-1 3v5h18v-5l-1-3M6 14h2m8 0h2M5 18v2m14-2v2",
  globe:
    "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20Z",
  buildings: "M3 21V8h7v13m0-18h9v18M7 12v1m0 3v1m7-10h1m-1 4h1m-1 4h1M2 21h20",
  layers: "M2 8l10-5 10 5-10 5z M2 12l10 5 10-5 M2 16l10 5 10-5",
  compare: "M9 5H3v14h6m6 0h6V5h-6M12 2v20M6 9h3m-3 4h3m6-4h3m-3 7h3",
  footprints: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 8l10-1v6h-4v4H7z",
  video: "M3 5h12v14H3z M15 10l6-4v12l-6-4z M6 8h3",
  satellite:
    "M9 8l7 7-4 4-7-7zM6 11L2 7l5-5 4 4-3 3m7 6 3-3 4 4-5 5-4-4M15 3a6 6 0 0 1 6 6M15 7a2 2 0 0 1 2 2",
  thermal: "M9 13V5a3 3 0 0 1 6 0v8a5 5 0 1 1-6 0ZM12 8v10m6-12h2m-2 4h2",
  traffic: "M7 3 3 21M17 3l4 18M12 3v3m0 5v3m0 5v2",
  climate: "M4 18C0 7 10 4 21 3c0 11-5 20-16 15M3 21l12-11",
  route:
    "M7 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M22 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M7 6h9a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h9",
  account: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 6 0 0 1 16 0Z",
  guide: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  code: "M7 6l-5 6 5 6m10-12 5 6-5 6M14 3l-4 18",
  gamepad: "M7 6h10q3 0 4 5l1 5q0 3-3 2l-3-3H8l-3 3q-3 1-3-2l1-5q1-5 4-5ZM6 10v4m-2-2h4m7-1h.1m3 2h.1",
  settings:
    "M3 7h3m6 0h9M3 17h9m6 0h3M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M18 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  arrow: "M5 12h14m-6-6 6 6-6 6",
};

type Icon = keyof typeof icons;
type Tone = "blue" | "mint" | "violet" | "amber";
const destinations: Record<string, [Icon, Tone]> = {
  "/": ["home", "blue"],
  "/map": ["map", "blue"],
  "/maps/realworld-simulation": ["car", "amber"],
  "/gaming-simulation": ["gamepad", "violet"],
  "/maps/gaming-simulation": ["globe", "mint"],
  "/maps/real-estate": ["buildings", "violet"],
  "/tools/geodata-engine": ["layers", "mint"],
  "/tools/mapdiff-ai": ["compare", "violet"],
  "/tools/a2-footprints": ["footprints", "blue"],
  "/tools/cv-scan-satellite": ["satellite", "violet"],
  "/tools/geo-video": ["video", "mint"],
  "/tools/thermalpredict-ai": ["thermal", "amber"],
  "/tools/traffic-geoai": ["traffic", "blue"],
  "/tools/ndc-data-explorer": ["climate", "mint"],
  "/tools/autonomy-roadmate": ["route", "violet"],
};

export function StudioIcon({ name, tone }: { name: Icon; tone?: Tone }) {
  return (
    <svg
      className="studio-icon"
      data-tone={tone}
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}

export function WorkspaceIcon({ href }: { href: string }) {
  const [name, tone] = destinations[href] ?? destinations["/map"];
  return <StudioIcon name={name} tone={tone} />;
}
