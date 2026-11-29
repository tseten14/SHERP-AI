import { useState, useCallback } from "react";
import { Upload, Loader2, AlertCircle, ChevronDown } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { predict, type PredictOutput, type ModelInfo } from "@/api/predict";
import AnimatedCounter from "@/components/AnimatedCounter";
import ScrollReveal from "@/components/ScrollReveal";
import { demoApiMetadata } from "@/data/projectData";

export default function Demo() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [refThermalFile, setRefThermalFile] = useState<File | null>(null);
  const [refThermalPreview, setRefThermalPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PredictOutput | null>(null);
  const [selectedModel, setSelectedModel] = useState("thermalgen");
  const [models] = useState<ModelInfo[]>([
    { id: "thermalgen", name: "ThermalGen Baseline", status: "available" },
  ]);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = useCallback((f: File) => {
    setFile(f);
    const reader = new FileReader();
    reader.onload = (e) => setPreview(e.target?.result as string);
    reader.readAsDataURL(f);
    setResult(null);
    setError(null);
  }, []);

  const handleRefThermal = useCallback((f: File) => {
    setRefThermalFile(f);
    const reader = new FileReader();
    reader.onload = (e) => setRefThermalPreview(e.target?.result as string);
    reader.readAsDataURL(f);
    setResult(null);
    setError(null);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f && f.type.startsWith("image/")) handleFile(f);
  }, [handleFile]);

  const handlePredict = async () => {
    if (!preview) return;
    setLoading(true);
    setError(null);
    try {
      const refB64 =
        refThermalPreview != null
          ? refThermalPreview.split(",")[1] || refThermalPreview
          : undefined;
      const res = await predict({
        image: preview.split(",")[1] || preview,
        metadata: {
          lat: demoApiMetadata.lat,
          lng: demoApiMetadata.lng,
          timestamp: new Date().toISOString(),
          weather: { ...demoApiMetadata.weather },
        },
        ground_truth_thermal: refB64,
      });
      if (!res.thermal_image || !res.thermal_image.trim()) {
        throw new Error("Backend returned an empty thermal output. Check backend logs and retry with a different image.");
      }
      setResult(res);
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : "Prediction failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen pt-24 pb-16">
      <div className="container mx-auto px-4">
        <ScrollReveal>
          <div className="text-center mb-12">
            <h1 className="text-3xl sm:text-4xl font-bold mb-3">Live Demo</h1>
            <p className="text-muted-foreground max-w-xl mx-auto">
              Upload an RGB aerial image to generate a thermal prediction. Optionally add a <strong className="text-foreground/90">reference thermal</strong> of the
              same scene (e.g. paired <code className="text-xs">0.JPG</code>) so the API can return PSNR, SSIM, and LPIPS vs that ground truth.
            </p>
          </div>
        </ScrollReveal>

        {/* Model selector */}
        <ScrollReveal delay={0.1}>
          <div className="flex justify-center mb-8">
            <div className="relative">
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="appearance-none glass-card px-4 py-2.5 pr-10 text-sm font-medium bg-card border border-border/60 rounded-lg cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/50 text-foreground"
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            </div>
          </div>
        </ScrollReveal>

        {error && (
          <ScrollReveal delay={0.05}>
            <div className="max-w-2xl mx-auto mb-6 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          </ScrollReveal>
        )}

        {/* Upload & Result panels */}
        <div className="grid lg:grid-cols-2 gap-6 mb-12">
          {/* Upload */}
          <ScrollReveal direction="left">
            <div
              onDrop={handleDrop}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              className={`dashed-panel min-h-[360px] transition-all duration-200 cursor-pointer ${
                dragOver ? "border-primary bg-primary/5" : "hover:border-muted-foreground/40"
              }`}
              onClick={() => document.getElementById("file-input")?.click()}
            >
              <input
                id="file-input"
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
              />
              {preview ? (
                <div className="relative w-full h-full p-4">
                  <img src={preview} alt="Upload" className="w-full h-full object-contain rounded-lg" />
                  <div className="absolute top-6 left-6 badge-yellow text-[10px]">RGB Input</div>
                </div>
              ) : (
                <div className="text-center p-8">
                  <Upload className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                  <p className="text-sm font-medium text-foreground">Drag & drop an aerial RGB image</p>
                  <p className="text-xs text-muted-foreground mt-1">or click to browse</p>
                </div>
              )}
            </div>
            {preview && (
              <div className="mt-4 rounded-lg border border-border/50 bg-card/40 px-4 py-3">
                <p className="text-xs font-medium text-foreground mb-2">Reference thermal (optional — for metrics)</p>
                <p className="text-[11px] text-muted-foreground mb-2">
                  Same alignment/size as the RGB if possible. PSNR / SSIM / LPIPS compare the prediction to this image.
                </p>
                <input
                  type="file"
                  accept="image/*"
                  className="text-xs text-muted-foreground file:mr-2 file:rounded-md file:border file:border-yellow-300/70 file:bg-yellow-300 file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-black file:shadow-sm hover:file:bg-yellow-200"
                  onChange={(e) => e.target.files?.[0] && handleRefThermal(e.target.files[0])}
                />
                {refThermalPreview && (
                  <div className="mt-2 flex items-center gap-3">
                    <img src={refThermalPreview} alt="Reference thermal" className="h-14 w-auto rounded border border-border/40 object-contain" />
                    <button
                      type="button"
                      onClick={() => {
                        setRefThermalFile(null);
                        setRefThermalPreview(null);
                      }}
                      className="text-[11px] text-muted-foreground underline hover:text-foreground"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
            )}
          </ScrollReveal>

          {/* Thermal Output */}
          <ScrollReveal direction="right">
            <div className="dashed-panel min-h-[360px] relative">
              <AnimatePresence mode="wait">
                {loading ? (
                  <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-center">
                    <Loader2 className="h-10 w-10 text-primary animate-spin mx-auto mb-3" />
                    <p className="text-sm text-muted-foreground">Generating thermal prediction...</p>
                  </motion.div>
                ) : result?.thermal_image ? (
                  <motion.div
                    key="result"
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="relative w-full h-full min-h-[360px] p-4"
                  >
                    <img
                      src={`data:image/png;base64,${result.thermal_image}`}
                      alt="Predicted thermal"
                      className="w-full h-full object-contain rounded-lg"
                    />
                    <div className="absolute top-6 right-6 badge-yellow text-[10px]">Thermal Output</div>
                  </motion.div>
                ) : (
                  <motion.div key="empty" className="text-center p-8">
                    <div className="w-16 h-16 rounded-xl border-2 border-dashed border-border/50 mx-auto mb-4 flex items-center justify-center">
                      <div className="w-6 h-6 rounded thermal-gradient-bg opacity-40" />
                    </div>
                    <p className="text-sm font-medium text-muted-foreground">Thermal Output</p>
                    <p className="text-xs text-muted-foreground/70 mt-1">ML Model Response Will Render Here</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </ScrollReveal>
        </div>

        {/* Predict button */}
        {preview && !loading && (
          <ScrollReveal>
            <div className="flex justify-center mb-12">
              <button
                onClick={handlePredict}
                className="px-8 py-3 rounded-lg bg-primary text-primary-foreground font-semibold text-sm transition-all duration-200 hover:shadow-lg hover:shadow-primary/25 active:scale-[0.97]"
              >
                Generate Thermal Prediction
              </button>
            </div>
          </ScrollReveal>
        )}

        {/* Metrics only when a reference thermal was uploaded (optional) */}
        <AnimatePresence>
          {result && refThermalFile && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-3xl mx-auto space-y-6"
            >
              <div className="grid sm:grid-cols-3 gap-6">
                {[
                  {
                    label: "PSNR",
                    value: result.psnr,
                    suffix: " dB",
                    short: "Higher is better",
                    detail:
                      "Peak Signal-to-Noise Ratio: relates max signal to RMSE vs the reference. Higher means closer pixel-wise match.",
                  },
                  {
                    label: "SSIM",
                    value: result.ssim,
                    suffix: "",
                    short: "Higher is better",
                    detail:
                      "Structural Similarity Index: edges, texture, and layout vs the reference. Higher means more structural agreement.",
                  },
                  {
                    label: "LPIPS",
                    value: result.lpips,
                    suffix: "",
                    short: "Lower is better",
                    detail:
                      "Learned Perceptual Patch Similarity (AlexNet): perceptual distance between patches. Lower means more similar to the reference.",
                  },
                ].map((m) => (
                  <div key={m.label} className="metric-card text-left">
                    <div className="text-xs text-muted-foreground uppercase tracking-wider mb-2">{m.label}</div>
                    <div className="text-2xl font-bold text-primary">
                      {typeof m.value === "number" && Number.isFinite(m.value) ? (
                        <AnimatedCounter end={m.value} suffix={m.suffix} decimals={m.label === "SSIM" || m.label === "LPIPS" ? 4 : 2} />
                      ) : (
                        <span className="text-muted-foreground font-medium">—</span>
                      )}
                    </div>
                    <div className="text-[10px] text-muted-foreground/80 mt-1 font-medium">{m.short}</div>
                    <div className="text-[10px] text-muted-foreground/60 mt-2 leading-snug">{m.detail}</div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
