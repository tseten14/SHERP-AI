import type { Quality } from "./render";

export const defaultProfile: Quality = "Reality+";

const key = "sherpai.realworld.graphics";
const profiles: Quality[] = [
  "Low",
  "Balanced",
  "Sharp",
  "Ultra",
  "Reality View",
  "Reality+",
];

export function initialProfile(recovering: boolean): Quality {
  if (recovering) return "Low";
  try {
    const stored = localStorage.getItem(key) as Quality;
    if (profiles.includes(stored)) return stored;
  } catch {
    /* Private browsing may disable preference storage. */
  }
  return defaultProfile;
}

export function saveProfile(profile: Quality) {
  try {
    localStorage.setItem(key, profile);
  } catch {
    /* Session control still works. */
  }
}
