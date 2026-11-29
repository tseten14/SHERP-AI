"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function RetryLocalService() {
  const router = useRouter();

  useEffect(() => {
    const retry = window.setInterval(() => router.refresh(), 4_000);
    const expire = window.setTimeout(() => window.clearInterval(retry), 60_000);
    return () => {
      window.clearInterval(retry);
      window.clearTimeout(expire);
    };
  }, [router]);

  return null;
}
