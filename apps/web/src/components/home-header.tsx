"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

export function HomeHeader({ children }: { children: ReactNode }) {
  return usePathname() === "/" ? children : null;
}
