const emailPattern =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

export function studioEmail() {
  const value = process.env.NEXT_PUBLIC_STUDIO_EMAIL?.trim();
  return value && emailPattern.test(value) ? value : "tsherp@umich.edu";
}

export const studioProfile = {
  name: "SherpAI",
  tagline: "Geospatial & energy-data studio",
  location: "Ann Arbor, Michigan",
  scope:
    "Reviewable maps, energy evidence tools, and GIS-ready outputs for public, private and government teams.",
} as const;