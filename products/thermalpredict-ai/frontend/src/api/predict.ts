const API_BASE = (import.meta.env.VITE_API_URL ?? import.meta.env.BASE_URL).replace(/\/$/, "");

export interface PredictInput {
  image: string; // base64
  metadata: {
    lat: number;
    lng: number;
    timestamp: string;
    weather: {
      temp: number;
      humidity: number;
      windspeed: number;
      wind_dir: number;
      radiation: number;
      cloud_cover: number;
    };
  };
  satellite_embeddings?: number[];
  ground_truth_thermal?: string;
}

export interface PredictOutput {
  thermal_image: string;
  psnr: number | null;
  ssim: number | null;
  lpips: number | null;
}

export interface EvaluateInput {
  predicted_image: string;
  ground_truth_image: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  status: "available" | "coming_soon";
}

const PREDICT_TIMEOUT_MS = 600_000;

export async function predict(input: PredictInput): Promise<PredictOutput> {
  const url = `${API_BASE}/api/predict`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), PREDICT_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        image: input.image,
        metadata: input.metadata,
        ground_truth_thermal: input.ground_truth_thermal,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = res.statusText;
      try {
        const err = (await res.json()) as { detail?: string };
        if (typeof err.detail === "string") detail = err.detail;
      } catch {
        /* ignore */
      }
      throw new Error(detail || `Request failed (${res.status})`);
    }
    const data = (await res.json()) as PredictOutput;
    return {
      thermal_image: data.thermal_image ?? "",
      psnr: data.psnr ?? null,
      ssim: data.ssim ?? null,
      lpips: data.lpips ?? null,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function evaluate(_input: EvaluateInput): Promise<{ psnr: number; ssim: number; lpips: number }> {
  await new Promise((r) => setTimeout(r, 1000));
  return { psnr: 25.1, ssim: 0.78, lpips: 0.15 };
}

export async function getModels(): Promise<ModelInfo[]> {
  return [{ id: "thermalgen", name: "ThermalGen Baseline", status: "available" }];
}
