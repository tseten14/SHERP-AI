"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

export function HomeHeader({
  children,
  hideOnHome = false,
}: {
  children: ReactNode;
  hideOnHome?: boolean;
}) {
  const path = usePathname();
  return (hideOnHome && path === "/") ||
    path === "/map" ||
    path.startsWith("/maps/") ||
    path.startsWith("/tools/")
    ? null
    : children;
}
