import { useState } from "react";
import { Copy, Check, AlertCircle, CheckCircle2 } from "lucide-react";
import ScrollReveal from "@/components/ScrollReveal";

type Endpoint = {
  method: string;
  path: string;
  desc: string;
  notes?: string;
  implemented: boolean;
  input: string | null;
  output: string;
};

const endpoints: Endpoint[] = [
  {
    method: "GET",
    path: "/api/health",
    desc: "Liveness check for load balancers and local dev.",
    implemented: true,
    input: null,
    output: `{
  "status": "ok"
}`,
  },
  {
    method: "POST",
    path: "/api/predict",
    desc: "Run ThermalGen on a base64 RGB image. Returns a base64 PNG of the prediction in RGB false-color (matplotlib colormap; server default inferno).",
    notes:
      "Optional ground_truth_thermal: base64 image of the real thermal for the same scene. When set, psnr, ssim, and lpips are computed (torchmetrics); otherwise they are null. metadata is accepted but not used by inference yet.",
    implemented: true,
    input: `{
  "image": "<base64 RGB, optional data:image/...;base64, prefix>",
  "metadata": {
    "lat": 42.2808,
    "lng": -83.743,
    "timestamp": "2024-08-15T12:00:00Z",
    "weather": {
      "temp": 32.4,
      "humidity": 65,
      "windspeed": 8.2,
      "wind_dir": 180,
      "radiation": 852,
      "cloud_cover": 20
    }
  },
  "ground_truth_thermal": "<optional base64; omit or null for prediction-only>"
}`,
    output: `{
  "thermal_image": "<base64 PNG, RGB false-color>",
  "psnr": 25.37,
  "ssim": 0.7821,
  "lpips": 0.1654
}

// When ground_truth_thermal is omitted:
{
  "thermal_image": "...",
  "psnr": null,
  "ssim": null,
  "lpips": null
}`,
  },
  {
    method: "POST",
    path: "/api/evaluate",
    desc: "Standalone evaluate endpoint (predicted vs ground truth).",
    implemented: false,
    input: `{
  "predicted_image": "base64string",
  "ground_truth_image": "base64string"
}`,
    output: `{ "psnr": number, "ssim": number, "lpips": number }`,
  },
  {
    method: "GET",
    path: "/api/models",
    desc: "List models from the API (not exposed by FastAPI yet; the demo uses a static list in the UI).",
    implemented: false,
    input: null,
    output: `[{ "id": "thermalgen", "name": "ThermalGen Baseline", "status": "available" }]`,
  },
];

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="p-1.5 rounded-md hover:bg-muted/50 transition-colors text-muted-foreground hover:text-foreground active:scale-95"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

export default function ApiReference() {
  return (
    <div className="min-h-screen pt-24 pb-16">
      <div className="container mx-auto px-4 max-w-4xl">
        <ScrollReveal>
          <div className="text-center mb-12">
            <h1 className="text-3xl sm:text-4xl font-bold mb-3">API Reference</h1>
            <p className="text-muted-foreground max-w-xl mx-auto">
              FastAPI backend under <code className="font-mono text-xs bg-muted/50 px-1 py-0.5 rounded">backend/</code>. In dev, the Vite app proxies{" "}
              <code className="font-mono text-xs">/api</code> to <code className="font-mono text-xs">127.0.0.1:8000</code>.
            </p>
          </div>
        </ScrollReveal>

        <div className="space-y-8">
          {endpoints.map((ep, i) => (
            <ScrollReveal key={ep.path + ep.method} delay={i * 0.08}>
              <div className="glass-card p-6">
                <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span
                      className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                        ep.method === "GET" ? "bg-emerald-500/15 text-emerald-400" : "bg-blue-500/15 text-blue-400"
                      }`}
                    >
                      {ep.method}
                    </span>
                    <code className="font-mono text-sm text-foreground">{ep.path}</code>
                  </div>
                  {ep.implemented ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400/90 bg-emerald-500/10 px-2.5 py-1 rounded-md border border-emerald-500/20">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Live in repo
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground bg-muted/30 px-2.5 py-1 rounded-md border border-border/50">
                      <AlertCircle className="h-3.5 w-3.5" /> Not implemented
                    </span>
                  )}
                </div>
                <p className="text-sm text-muted-foreground mb-2">{ep.desc}</p>
                {ep.notes && <p className="text-xs text-muted-foreground/80 mb-4 border-l-2 border-primary/30 pl-3">{ep.notes}</p>}

                {ep.input && (
                  <div className="mb-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Request body</span>
                      <CopyButton text={ep.input} />
                    </div>
                    <pre className="code-block text-xs leading-relaxed overflow-x-auto">
                      <code>{ep.input}</code>
                    </pre>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Response</span>
                    <CopyButton text={ep.output} />
                  </div>
                  <pre className="code-block text-xs leading-relaxed overflow-x-auto">
                    <code>{ep.output}</code>
                  </pre>
                </div>
              </div>
            </ScrollReveal>
          ))}
        </div>
      </div>
    </div>
  );
}
