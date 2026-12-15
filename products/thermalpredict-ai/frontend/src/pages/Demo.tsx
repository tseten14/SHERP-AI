import { useEffect, useState } from "react";
import { Upload } from "lucide-react";
import { predict, type PredictOutput } from "@/api/predict";
import { RasterInspector } from "@/components/RasterInspector";

function ImagePreview({ file, label }: { file: File; label: string }) {
  const [url, setUrl] = useState("");

  useEffect(() => {
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [file]);

  return url ? (
    <img src={url} alt={label} className="max-h-96 w-full object-contain" />
  ) : null;
}

function readImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () =>
      reject(new Error(`Could not read ${file.name}. Choose the file again.`));
    reader.readAsDataURL(file);
  });
}

export default function Demo() {
  const [display, setDisplay] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [reference, setReference] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PredictOutput | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function selectImage(image: File, setImage: (value: File) => void) {
    if (loading) return;
    if (image.type && !image.type.startsWith("image/")) {
      setError("Choose an image file.");
      return;
    }
    if (setImage === setFile) setReference(null);
    setImage(image);
    setResult(null);
    setError(null);
  }

  async function handlePredict() {
    if (!file || loading) return;
    setLoading(true);
    setDisplay(0);
    setResult(null);
    setError(null);
    try {
      const [image, groundTruth] = await Promise.all([
        readImage(file),
        reference ? readImage(reference) : undefined,
      ]);
      const output = await predict({
        image,
        ground_truth_thermal: groundTruth,
      });
      if (!output.thermal_image.trim()) {
        throw new Error(
          "The model returned an empty image. Try again with a different image.",
        );
      }
      setResult(output);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Prediction failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 pb-12 pt-24 sm:px-6">
      <header className="mb-6 border-b border-border pb-5">
        <p className="mb-2 font-mono text-sm text-primary">
          ThermalPredict AI
        </p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Thermal prediction
        </h1>
        <p className="mt-3 max-w-2xl text-base text-muted-foreground">
          Estimate relative intensity from an RGB capture. Add an aligned thermal image to check accuracy.
        </p>
      </header>

      {error && (
        <p
          role="alert"
          className="mb-5 border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section
          aria-labelledby="rgb-input"
          className="thermal-work-surface min-w-0 p-4 sm:p-5"
        >
          <h2 id="rgb-input" className="mb-3 text-lg font-bold">
            RGB input
          </h2>
          <label
            onDragOver={(event) => {
              event.preventDefault();
              if (!loading) setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragOver(false);
              const image = event.dataTransfer.files[0];
              if (image) selectImage(image, setFile);
            }}
            className={`grid min-h-64 cursor-pointer place-items-center gap-3 border border-dashed p-4 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary ${dragOver ? "border-primary bg-secondary" : "border-border bg-background"}`}
          >
            <input
              id="file-input"
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={loading}
              onChange={(event) => {
                const image = event.currentTarget.files?.[0];
                if (image) selectImage(image, setFile);
                event.currentTarget.value = "";
              }}
            />
            {file && <ImagePreview file={file} label="RGB input preview" />}
            <span className="grid justify-items-center gap-2 text-center text-sm font-semibold text-primary">
              {!file && <Upload className="h-6 w-6" aria-hidden="true" />}
              {file ? "Replace RGB image" : "Choose or drop an RGB image"}
            </span>
            {file && (
              <span className="max-w-full break-all text-center text-sm text-muted-foreground">
                {file.name}
              </span>
            )}
          </label>

          {file && (
            <div className="mt-5 border-t border-border pt-4">
              <label
                htmlFor="reference-thermal"
                className="block text-sm font-semibold"
              >
                Reference thermal image (optional)
              </label>
              <p
                id="reference-note"
                className="my-2 text-sm text-muted-foreground"
              >
                Use a co-registered grayscale reference with the same pixel dimensions and intensity scaling. The service checks dimensions. Spatial alignment requires source documentation.
              </p>
              <input
                id="reference-thermal"
                aria-describedby="reference-note"
                type="file"
                accept="image/*"
                disabled={loading}
                className="block max-w-full text-sm file:mr-3 file:cursor-pointer file:border-0 file:bg-secondary file:px-3 file:py-2 file:font-semibold file:text-foreground"
                onChange={(event) => {
                  const image = event.currentTarget.files?.[0];
                  if (image) selectImage(image, setReference);
                  event.currentTarget.value = "";
                }}
              />
              {reference && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <div className="w-14 shrink-0">
                    <ImagePreview
                      file={reference}
                      label="Reference thermal preview"
                    />
                  </div>
                  <span className="min-w-0 break-all">{reference.name}</span>
                  <button
                    type="button"
                    disabled={loading}
                    className="min-h-10 text-primary underline"
                    onClick={() => {
                      setReference(null);
                      setResult(null);
                      setError(null);
                    }}
                  >
                    Clear reference
                  </button>
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={handlePredict}
            disabled={!file || loading}
            className="mt-5 min-h-11 rounded-[var(--radius)] bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground enabled:hover:bg-primary/90 disabled:opacity-60"
          >
            Generate Thermal Prediction
          </button>
        </section>

        <section
          aria-labelledby="thermal-output"
          className="thermal-work-surface min-w-0 p-4 sm:p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="thermal-output" className="text-lg font-bold">Thermal output</h2>
            {result?.intensity_png && (
              <div role="group" aria-label="Display prediction" className="flex divide-x divide-border rounded border border-border">
                {(result.interval_radius_png ? ["Color", "8-bit intensity", "Uncertainty"] : ["Color", "8-bit intensity"]).map((name, i) => (
                  <button key={name} type="button" aria-pressed={display === i}
                    className="px-3 py-2 text-xs font-medium transition-colors aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                    onClick={() => setDisplay(i)}>{name}</button>
                ))}
              </div>
            )}
          </div>
          <div
            role="status"
            className="thermal-preview grid min-h-64 place-items-center border border-border bg-background p-4 text-center text-sm text-muted-foreground"
          >
            {loading ? (
              <div className="grid gap-2">
                Generating thermal prediction…
                <progress aria-label="Running ThermalGen" className="h-1 w-full" />
              </div>
            ) : result ? (
              <img
                src={`data:image/png;base64,${[result.thermal_image, result.intensity_png, result.interval_radius_png][display]}`}
                alt={["Predicted thermal", "Predicted relative intensity", "Estimated interval radius"][display]}
                className="max-h-96 w-full object-contain"
              />
            ) : (
              <span>{file ? "Ready to generate a prediction." : "Choose an RGB image to begin."}<br />
                Output is relative intensity. Temperature in degrees is unavailable.
              </span>
            )}
          </div>
          {result && (
            <div className="mt-3 flex flex-wrap gap-4 text-sm font-semibold text-primary underline underline-offset-4">
              <a download="thermal-prediction.png" href={`data:image/png;base64,${result.thermal_image}`}>Save color PNG</a>
              {result.intensity_png && <a download="predicted-intensity.png" href={`data:image/png;base64,${result.intensity_png}`}>Save 8-bit PNG</a>}
              {result.interval_radius_png && <a download="interval-radius.png" href={`data:image/png;base64,${result.interval_radius_png}`}>Save uncertainty PNG</a>}
            </div>
          )}
          {result?.interval_radius_png && (
            <p className="mt-2 text-xs text-muted-foreground">
              {result.raster?.training_palette && (
                <span className="block">Training target is {result.raster.training_palette} preview intensity. Match the reference palette and field of view.</span>
              )}
              Brighter uncertainty pixels indicate wider ranges. Calibration targets 90% coverage.
              Other flights may have lower coverage.
              {result.raster?.outside_training_range && (
                <strong className="block">RGB brightness or contrast falls outside the training range. Treat estimates with caution.</strong>
              )}
            </p>
          )}
          {result?.raster && result.intensity_png && (
            <RasterInspector raster={result.raster} encoded={result.intensity_png} radius={result.interval_radius_png} />
          )}
          {result && (
            <p className="mt-2 text-xs text-muted-foreground">
              Color represents relative predicted thermal intensity. Absolute temperatures are unavailable.
            </p>
          )}
        </section>
      </div>

      {result && reference && (
        <section aria-labelledby="thermal-metrics" className="mt-6">
          <h2 id="thermal-metrics" className="mb-3 text-lg font-bold">
            Reference comparison
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              {
                label: "PSNR",
                value: result.psnr,
                suffix: " dB",
                decimals: 2,
                short: "Higher is better",
                detail:
                  "Peak Signal-to-Noise Ratio: relates max signal to RMSE vs the reference. Higher means closer pixel-wise match.",
              },
              {
                label: "SSIM",
                value: result.ssim,
                suffix: "",
                decimals: 4,
                short: "Higher is better",
                detail:
                  "Structural Similarity Index: edges, texture, and layout vs the reference. Higher means more structural agreement.",
              },
              {
                label: "LPIPS",
                value: result.lpips,
                suffix: "",
                decimals: 4,
                short: "Lower is better",
                detail:
                  "Learned Perceptual Patch Similarity (AlexNet): perceptual distance between patches. Lower means more similar to the reference.",
              },
            ].map((m) => (
              <div key={m.label} className="glass-card p-5">
                <div className="text-xs text-muted-foreground uppercase tracking-wider mb-2">
                  {m.label}
                </div>
                <div className="text-2xl font-bold text-primary">
                  {typeof m.value === "number" && Number.isFinite(m.value) ? (
                    <span className="tabular-nums">
                      {m.value.toFixed(m.decimals)}
                      {m.suffix}
                    </span>
                  ) : (
                    <span className="text-muted-foreground font-medium">—</span>
                  )}
                </div>
                <div className="text-sm text-muted-foreground mt-1 font-medium">
                  {m.short}
                </div>
                <div className="text-sm text-muted-foreground mt-2 leading-snug">
                  {m.detail}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
