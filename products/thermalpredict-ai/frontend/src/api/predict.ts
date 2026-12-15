const API_BASE = (import.meta.env.VITE_API_URL ?? import.meta.env.BASE_URL).replace(/\/$/, "");

export interface PredictInput {
  image: string; // base64
  metadata?: {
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
  intensity_png?: string;
  interval_radius_png?: string;
  raster?: {
    width: number; height: number; grid_size: number; model: string;
    grid_width?: number; grid_height?: number; outside_training_range?: boolean; training_palette?: string;
    colormap: string; display_stretch: string;
  };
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
      intensity_png: data.intensity_png,
      interval_radius_png: data.interval_radius_png,
      raster: data.raster,
      thermal_image: data.thermal_image ?? "",
      psnr: data.psnr ?? null,
      ssim: data.ssim ?? null,
      lpips: data.lpips ?? null,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function evaluate(input: EvaluateInput): Promise<Pick<PredictOutput, "psnr" | "ssim" | "lpips">> {
  const response = await fetch(`${API_BASE}/api/evaluate`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Reference comparison failed");
  return data;
}

export async function getModels(): Promise<ModelInfo[]> {
  return [{ id: "thermalgen", name: "ThermalGen Baseline", status: "available" }];
}
