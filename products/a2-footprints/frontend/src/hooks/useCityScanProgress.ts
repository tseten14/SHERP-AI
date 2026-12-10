import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/apiClient";

export interface CityProgress {
  total: number;
  scanned: number;
  failed: number;
  percent: number;
}

export function useCityScanProgress() {
  const [progress, setProgress] = useState<CityProgress | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const refresh = useCallback(() => setRefreshToken((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    const update = async () => {
      if (loading) return;
      loading = true;
      try {
        const response = await apiFetch("/api/city-grid/progress", { signal: controller.signal });
        if (!response.ok) return;
        const value: CityProgress = await response.json();
        if (!controller.signal.aborted) setProgress(value);
      } catch {
        // Keep the last reported progress during a transient outage.
      } finally {
        loading = false;
      }
    };
    void update();
    const timer = window.setInterval(() => void update(), 5000);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [refreshToken]);

  return { progress, refresh };
}
