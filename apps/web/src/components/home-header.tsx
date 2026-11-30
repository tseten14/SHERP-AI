"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

export function HomeHeader({ children }: { children: ReactNode }) {
  const path = usePathname();
  return path === "/map" ||
    path.startsWith("/maps/") ||
    path.startsWith("/tools/")
    ? null
    : children;
}
