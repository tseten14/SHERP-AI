/**
 * Shared page heading and width.
 *
 * New screens use this so type size, measure, and spacing stay the same
 * as the list of pages grows.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PageFrame({
  title,
  lede,
  note,
  width = "read",
  children,
}: {
  title: string;
  lede?: string;
  note?: string;
  width?: "read" | "wide";
  children: ReactNode;
}) {
  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div className={cn("mx-auto w-full px-4 py-8 sm:px-6 sm:py-12", width === "wide" ? "max-w-6xl" : "max-w-3xl")}>
        <header className="motion-item border-b border-border pb-6" style={{ ["--i" as string]: 0 }}>
          <h1 className="font-display text-[2rem] font-medium leading-tight tracking-tight sm:text-4xl">{title}</h1>
          {lede && <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground">{lede}</p>}
          {note && <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">{note}</p>}
        </header>
        <div className="mt-8">{children}</div>
      </div>
    </div>
  );
}
