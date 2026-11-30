import { useState, useEffect, useRef } from "react";
import { Link as LinkIcon, Menu, X, Copy, Check } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import ScrollReveal from "@/components/ScrollReveal";

const sections = [
  { id: "overview", title: "Overview" },
  { id: "repository", title: "Repository & live stack" },
  { id: "problem", title: "Problem Statement" },
  { id: "dataset", title: "Dataset" },
  { id: "approach", title: "Approach & Methodology" },
  { id: "baseline", title: "Baseline Model: ThermalGen" },
  { id: "satellite", title: "Satellite Embeddings" },
  { id: "metrics", title: "Evaluation Metrics" },
  { id: "integration", title: "ML integration (as implemented)" },
  { id: "aws", title: "AWS Infrastructure" },
  { id: "team", title: "Team & Credits" },
  { id: "references", title: "References" },
];

function CopyAnchor({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(`${window.location.origin}${import.meta.env.BASE_URL}docs#${id}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button onClick={copy} className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-muted/30 active:scale-95">
      {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <LinkIcon className="h-4 w-4 text-muted-foreground" />}
    </button>
  );
}

function CopyBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="code-block text-xs leading-relaxed overflow-x-auto"><code>{code}</code></pre>
      <button
        onClick={() => { navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
        className="absolute top-2 right-2 p-1.5 rounded-md bg-muted/50 hover:bg-muted transition-colors active:scale-95"
      >
        {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3 text-muted-foreground" />}
      </button>
    </div>
  );
}

function SectionHeader({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="section-heading text-2xl group flex items-center gap-2 scroll-mt-24 mb-6 pt-8">
      {children}
      <CopyAnchor id={id} />
    </h2>
  );
}

export default function Documentation() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("overview");
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    observerRef.current = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) setActiveSection(visible[0].target.id);
      },
      { rootMargin: "-20% 0px -60% 0px" }
    );
    sections.forEach(s => {
      const el = document.getElementById(s.id);
      if (el) observerRef.current?.observe(el);
    });
    return () => observerRef.current?.disconnect();
  }, []);

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
    setSidebarOpen(false);
  };

  return (
    <div className="min-h-screen pt-20">
      <div className="container mx-auto px-4">
        <div className="flex gap-8">
          {/* Desktop sidebar */}
          <aside className="hidden lg:block w-56 shrink-0">
            <nav className="sticky top-24 space-y-0.5">
              {sections.map(s => (
                <button
                  key={s.id}
                  onClick={() => scrollTo(s.id)}
                  className={`block w-full text-left text-sm px-3 py-2 rounded-lg transition-colors duration-150 ${
                    activeSection === s.id ? "text-primary bg-primary/10 font-medium" : "text-muted-foreground hover:text-foreground hover:bg-muted/20"
                  }`}
                >
                  {s.title}
                </button>
              ))}
            </nav>
          </aside>

          {/* Mobile sidebar toggle */}
          <button
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden fixed bottom-6 right-6 z-40 p-3 rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/25 active:scale-95 transition-transform"
          >
            <Menu className="h-5 w-5" />
          </button>

          {/* Mobile sidebar */}
          <AnimatePresence>
            {sidebarOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm lg:hidden"
                onClick={() => setSidebarOpen(false)}
              >
                <motion.aside
                  initial={{ x: -280 }}
                  animate={{ x: 0 }}
                  exit={{ x: -280 }}
                  transition={{ type: "spring", damping: 25 }}
                  className="w-72 h-full bg-background border-r border-border p-6 overflow-y-auto"
                  onClick={e => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between mb-6">
                    <span className="font-bold text-foreground">Documentation</span>
                    <button onClick={() => setSidebarOpen(false)} className="text-muted-foreground hover:text-foreground active:scale-95"><X className="h-5 w-5" /></button>
                  </div>
                  <nav className="space-y-1">
                    {sections.map(s => (
                      <button
                        key={s.id}
                        onClick={() => scrollTo(s.id)}
                        className={`block w-full text-left text-sm px-3 py-2.5 rounded-lg transition-colors ${
                          activeSection === s.id ? "text-primary bg-primary/10 font-medium" : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {s.title}
                      </button>
                    ))}
                  </nav>
                </motion.aside>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Content */}
          <main className="flex-1 min-w-0 pb-24 max-w-3xl">
            <ScrollReveal>
              <h1 className="text-3xl sm:text-4xl font-bold mb-2 pt-4">Documentation</h1>
              <p className="text-muted-foreground mb-8">
                Hackathon context, metrics, and how the repo is wired today. For run commands and env vars, see the project{" "}
                <strong className="text-foreground">README.md</strong> and <strong className="text-foreground">DOCUMENTATION.md</strong>.
              </p>
            </ScrollReveal>

            {/* Overview */}
            <SectionHeader id="overview">Overview</SectionHeader>
            <div className="prose-dark space-y-4 text-sm leading-relaxed text-foreground/85">
              <p>GEO-Heat-AI is an AI-powered system that translates RGB drone imagery into thermal images to support urban heat resilience research. The project is conducted in Ann Arbor, Michigan, and organized by the University of Michigan Center for Global Health Equity, MIDAS (Michigan Institute for Data and AI in Society), and AWS Cloud.</p>
              <p>The broader goal is to enable scalable, cost-effective thermal mapping of urban environments without requiring expensive thermal cameras on every flight. This repository includes a <strong className="text-foreground">working path</strong>: a FastAPI service runs <strong className="text-foreground">ThermalGen</strong> (flow-based RGB→thermal), and the <strong className="text-foreground">/demo</strong> page calls it end to end. Weather metadata and satellite embeddings are passed from the client for future conditioning; the current baseline inference uses RGB only.</p>
            </div>

            {/* Repository */}
            <SectionHeader id="repository">Repository &amp; live stack</SectionHeader>
            <div className="space-y-4 text-sm leading-relaxed text-foreground/85">
              <p>The monorepo is organized as follows:</p>
              <ul className="list-disc list-inside space-y-2 text-muted-foreground">
                <li><strong className="text-foreground">frontend/</strong> — Vite + React + TypeScript. Live demo uploads RGB (and optionally a reference thermal for metrics). Vite proxies <code className="font-mono text-xs bg-muted/50 px-1 rounded">/api</code> to the backend during development.</li>
                <li><strong className="text-foreground">backend/</strong> — FastAPI app: <code className="font-mono text-xs bg-muted/50 px-1 rounded">GET /api/health</code>, <code className="font-mono text-xs bg-muted/50 px-1 rounded">POST /api/predict</code>. Loads <code className="font-mono text-xs bg-muted/50 px-1 rounded">thermalgen_demo.ThermalGenSIT</code> from <code className="font-mono text-xs bg-muted/50 px-1 rounded">backend/ml/ThermalGen/</code>.</li>
                <li><strong className="text-foreground">backend/ml/ThermalGen/</strong> — Model code, configs, and SiT + flow-matching training stack (upstream ThermalGen style).</li>
                <li><strong className="text-foreground">backend/ml/thermalgen_end_to_end.ipynb</strong> — Main notebook (competition pipeline + Section 12): same letterbox geometry as the API, false-color saves, SiT fine-tune with <code className="font-mono text-xs bg-muted/50 px-1 rounded">save_pretrained</code> to <code className="font-mono text-xs bg-muted/50 px-1 rounded">backend/ml/checkpoints/thermalgen_finetuned</code>, and eval helpers.</li>
                <li><strong className="text-foreground">backend/Dataset/RGB</strong> and <strong className="text-foreground">.../Thermal</strong> — Paired training files with matching names (e.g. <code className="font-mono text-xs">0.JPG</code> on both sides).</li>
              </ul>
              <p className="text-xs text-muted-foreground">See the repo <strong className="text-foreground">README.md</strong> and <strong className="text-foreground">DOCUMENTATION.md</strong> for environment variables, run commands, and API fields.</p>
            </div>

            {/* Problem Statement */}
            <SectionHeader id="problem">Problem Statement</SectionHeader>
            <div className="space-y-4 text-sm leading-relaxed text-foreground/85">
              <p>Urban heat islands disproportionately affect vulnerable populations — elderly residents, outdoor workers, and under-resourced communities. Thermal imaging can identify heat-vulnerable buildings, surfaces, and neighborhoods, enabling targeted interventions like cool roof programs, tree planting, and emergency cooling centers.</p>
              <p>However, thermal drone sensors are expensive (often $10,000+) and rarely deployed at scale. Standard RGB cameras are ubiquitous and cheap. This project asks: <strong className="text-foreground">can we predict thermal signatures directly from standard RGB drone images, augmented with satellite embeddings and weather data?</strong></p>
            </div>

            {/* Dataset */}
            <SectionHeader id="dataset">Dataset</SectionHeader>
            <div className="space-y-4 text-sm leading-relaxed text-foreground/85">
              <ul className="space-y-2 list-none">
                <li className="flex gap-2"><span className="text-primary font-bold">468</span> paired RGB + Thermal training images, drone-acquired in Ann Arbor in August 2024 at solar noon</li>
                <li className="flex gap-2"><span className="text-primary font-bold">202</span> test images (thermal ground truth hidden for evaluation)</li>
                <li>Metadata includes lat/long coordinates and timestamps for each image</li>
                <li>Weather features: temperature, relative humidity, wind speed, wind direction, solar radiation, cloud cover (sourced from Open-Meteo API)</li>
                <li>Satellite embeddings: 64-dimensional Google AlphaEarth Foundation model embeddings encoding multi-satellite, multi-band, elevation, climate, landcover, and text data</li>
              </ul>
              <div className="glass-card p-4 text-xs text-muted-foreground border-l-2 border-primary/50">
                <strong className="text-foreground">Image Credit:</strong> Keenan Gibbons and SmithGroup, Inc.
              </div>
            </div>

            {/* Approach */}
            <SectionHeader id="approach">Approach & Methodology</SectionHeader>
            <div className="space-y-4 text-sm leading-relaxed text-foreground/85">
              <p>This is an image-to-image translation problem: given an RGB aerial photograph, predict the corresponding thermal image. Three main AI strategy families are relevant:</p>
              <div className="space-y-3">
                <div className="glass-card p-4">
                  <h4 className="font-semibold text-foreground text-sm mb-1">Generative Adversarial Networks</h4>
                  <p className="text-xs text-muted-foreground">Pix2Pix for paired translation, CycleGAN for unpaired settings. Train a generator to fool a discriminator while minimizing reconstruction loss.</p>
                </div>
                <div className="glass-card p-4">
                  <h4 className="font-semibold text-foreground text-sm mb-1">Diffusion-Based Approaches</h4>
                  <p className="text-xs text-muted-foreground">Iterative denoising process that gradually transforms noise into thermal images, conditioned on the RGB input. Strong perceptual quality.</p>
                </div>
                <div className="glass-card p-4">
                  <h4 className="font-semibold text-foreground text-sm mb-1">Flow-Based Generative Models</h4>
                  <p className="text-xs text-muted-foreground">Learn invertible transformations between distributions. ThermalGen baseline uses this approach with style-disentangled architecture.</p>
                </div>
              </div>
              <p>Auxiliary data (weather conditions, satellite embeddings) can be fused as conditioning signals into any of these generative models to improve thermal prediction accuracy by providing environmental context.</p>
            </div>

            {/* Baseline */}
            <SectionHeader id="baseline">Baseline Model: ThermalGen</SectionHeader>
            <div className="space-y-4 text-sm leading-relaxed text-foreground/85">
              <p>ThermalGen is a flow-based generative model for RGB-to-thermal translation (SiT backbone, KL-VAE latents, flow matching + ODE sampling). It is the hackathon baseline. In this repo, the API defaults to Hugging Face <code className="font-mono text-xs bg-muted/50 px-1 rounded">xjh19972/ThermalGen-L-2-concat</code>, matching <strong className="text-foreground">backend/ml/thermalgen_end_to_end.ipynb</strong> Section 12.</p>
              <p><strong className="text-foreground">Inference in production (backend):</strong> RGB is letterboxed to 256×256 (preserving aspect ratio), the model samples a thermal latent conditioned on RGB latents and a dataset index, then output is uncropped to the original resolution. The PNG returned to the browser is a <strong className="text-foreground">false-color</strong> RGB image (matplotlib colormap, default inferno) so the demo matches colored thermal displays—not raw grayscale.</p>
              <p><strong className="text-foreground">Fine-tuning:</strong> Use the v2 notebook to train on your pairs; save with <code className="font-mono text-xs bg-muted/50 px-1 rounded">save_pretrained</code> and point <code className="font-mono text-xs bg-muted/50 px-1 rounded">THERMALGEN_CHECKPOINT</code> at that directory when starting uvicorn.</p>
              <p>Key components (high level):</p>
              <ul className="list-disc list-inside space-y-1 text-muted-foreground">
                <li><strong className="text-foreground">RGB &amp; thermal KL-VAEs</strong> — encode/decode images to latent space</li>
                <li><strong className="text-foreground">SiT + flow transport</strong> — velocity prediction and ODE sampler for generation</li>
                <li><strong className="text-foreground">Dataset index conditioning</strong> — <code className="font-mono text-xs bg-muted/50 px-1 rounded">THERMALGEN_DATASET_IDX</code> (e.g. M3FD-style vs FLIR YAML indices in configs)</li>
              </ul>
            </div>

            {/* Satellite */}
            <SectionHeader id="satellite">Satellite Embeddings: AlphaEarth</SectionHeader>
            <div className="space-y-4 text-sm leading-relaxed text-foreground/85">
              <p className="text-xs text-muted-foreground border-l-2 border-primary/40 pl-3 py-1">The live <code className="font-mono">POST /api/predict</code> handler does <strong className="text-foreground">not</strong> read satellite embeddings yet; the demo still sends a placeholder shape for forward compatibility.</p>
              <p>Google DeepMind's AlphaEarth Foundations model produces a 64-dimensional embedding field representing the Earth's surface. It integrates data from multiple sources:</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 my-4">
                {["Sentinel-2", "Landsat-8/9", "SAR (Sentinel-1)", "LiDAR (GEDI)", "Copernicus DEM", "ERA5 Climate", "GRACE Gravity", "NLCD Landcover", "Wikipedia Text", "GBIF Species"].map(s => (
                  <div key={s} className="text-xs px-3 py-2 rounded-lg bg-muted/30 border border-border/30 text-center text-muted-foreground">{s}</div>
                ))}
              </div>
              <p>These embeddings encode rich geospatial context that helps the model understand what types of surfaces are likely to retain or radiate heat — pavement vs vegetation, building density, elevation, and microclimate patterns.</p>
            </div>

            {/* Metrics */}
            <SectionHeader id="metrics">Evaluation Metrics</SectionHeader>
            <div className="space-y-6 text-sm leading-relaxed text-foreground/85">
              <div className="glass-card p-5">
                <h4 className="font-semibold text-foreground mb-2">PSNR — Peak Signal-to-Noise Ratio</h4>
                <p className="text-muted-foreground text-xs mb-3">Measures pixel-level fidelity between predicted and ground truth thermal images. Higher is better.</p>
                <code className="font-mono text-xs text-primary">PSNR = 10 · log₁₀(MAX² / MSE)</code>
              </div>
              <div className="glass-card p-5">
                <h4 className="font-semibold text-foreground mb-2">SSIM — Structural Similarity Index</h4>
                <p className="text-muted-foreground text-xs mb-3">Evaluates structural and texture similarity, accounting for luminance, contrast, and structure. Higher is better.</p>
                <code className="font-mono text-xs text-primary">SSIM(x,y) = f(luminance, contrast, structure)</code>
              </div>
              <div className="glass-card p-5">
                <h4 className="font-semibold text-foreground mb-2">LPIPS — Learned Perceptual Image Patch Similarity</h4>
                <p className="text-muted-foreground text-xs mb-3">Uses deep network activations to measure perceptual similarity. Lower is better.</p>
                <code className="font-mono text-xs text-primary">LPIPS = Σ wₗ · ‖φₗ(x) - φₗ(y)‖²</code>
              </div>
              <p className="text-xs text-muted-foreground"><strong className="text-foreground">Live demo:</strong> PSNR, SSIM, and LPIPS appear only when you upload a <strong className="text-foreground">reference thermal</strong> and the API compares prediction to that image (same scene, similar alignment). Without a reference, prediction still succeeds; metrics are omitted because there is no ground truth.</p>
              <p className="text-xs text-muted-foreground">Hackathon scoring may use the mean of these metrics over a held-out test set; see organizer materials.</p>
            </div>

            {/* Integration */}
            <SectionHeader id="integration">ML integration (as implemented)</SectionHeader>
            <div className="space-y-4 text-sm leading-relaxed text-foreground/85">
              <p>The ML backend is already wired. Typical workflow:</p>
              <ol className="list-decimal list-inside space-y-3 text-muted-foreground">
                <li><strong className="text-foreground">Install &amp; run FastAPI</strong> — <code className="font-mono text-xs bg-muted/50 px-1 py-0.5 rounded">cd backend &amp;&amp; pip install -r requirements.txt &amp;&amp; uvicorn main:app --reload --port 8000</code></li>
                <li><strong className="text-foreground">Run the frontend</strong> — <code className="font-mono text-xs bg-muted/50 px-1 py-0.5 rounded">cd frontend &amp;&amp; npm run dev</code>; Vite proxies <code className="font-mono text-xs">/api</code> to port 8000.</li>
                <li><strong className="text-foreground">Optional production URL</strong> — set <code className="font-mono text-xs bg-muted/50 px-1 py-0.5 rounded">VITE_API_URL</code> to your deployed API origin (no trailing slash).</li>
                <li><strong className="text-foreground">Fine-tune</strong> — run <code className="font-mono text-xs bg-muted/50 px-1 py-0.5 rounded">backend/ml/thermalgen_end_to_end.ipynb</code> Section 12 (or set <code className="font-mono text-xs">THERMALGEN_CHECKPOINT</code> to the <code className="font-mono text-xs">save_pretrained</code> folder).</li>
              </ol>
              <h4 className="font-semibold text-foreground mt-6 mb-3">Request body — <code className="font-mono text-sm">POST /api/predict</code></h4>
              <CopyBlock code={`fetch("/api/predict", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    image: base64RgbWithoutDataUrlPrefix,
    metadata: {
      lat: 42.2808,
      lng: -83.743,
      timestamp: "2024-08-15T12:00:00Z",
      weather: {
        temp: 32.4,
        humidity: 65,
        windspeed: 8.2,
        wind_dir: 180,
        radiation: 852,
        cloud_cover: 20,
      },
    },
    ground_truth_thermal: optionalBase64ForMetrics,
  }),
});`} />
              <p className="text-xs text-muted-foreground">Response: <code className="font-mono text-xs">thermal_image</code> (base64 PNG, RGB false-color), and <code className="font-mono text-xs">psnr</code> / <code className="font-mono text-xs">ssim</code> / <code className="font-mono text-xs">lpips</code> as numbers or <code className="font-mono text-xs">null</code> if <code className="font-mono text-xs">ground_truth_thermal</code> was omitted.</p>
            </div>

            {/* AWS */}
            <SectionHeader id="aws">AWS Infrastructure</SectionHeader>
            <div className="space-y-4 text-sm text-muted-foreground">
              <div className="glass-card p-5 border-l-2 border-primary/50">
                <p className="font-medium text-foreground mb-2">Details to be filled in after AWS team briefing.</p>
                <p className="text-xs">Subsection stubs prepared for the infrastructure setup.</p>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                {["S3 Data Storage", "SageMaker Training Environment", "EC2/Lambda Inference Endpoint", "IAM Roles & Access"].map(s => (
                  <div key={s} className="glass-card p-4 text-center border-dashed">
                    <span className="text-xs font-medium text-muted-foreground">{s}</span>
                    <div className="badge-not-implemented text-[10px] mt-2 mx-auto w-fit">Pending</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Team */}
            <SectionHeader id="team">Team & Credits</SectionHeader>
            <div className="space-y-6 text-sm text-foreground/85">
              {[
                { group: "Organizers — UMich", people: "Verrah Otiende, Kristina Rice, Matthew Dennis, Geoffrey Siwo" },
                { group: "Organizers — Arcknow", people: "Haoyun Feng" },
                { group: "Organizers — AWS", people: "Anoor Rifkhan, Chris Edwards" },
                { group: "Data Providers", people: "Keenan Gibbons, SmithGroup, Inc." },
                { group: "Mentors — Elevance Health", people: "Ayush Mathur, Jahnavi Patro" },
                { group: "Mentors — UMich", people: "Yide Hao, Shreya Jain" },
                { group: "Sponsors", people: "Center for Global Health Equity, MIDAS, AWS Cloud" },
              ].map(g => (
                <div key={g.group}>
                  <h4 className="font-semibold text-foreground text-xs uppercase tracking-wider mb-1">{g.group}</h4>
                  <p className="text-sm text-muted-foreground">{g.people}</p>
                </div>
              ))}
            </div>

            {/* References */}
            <SectionHeader id="references">References</SectionHeader>
            <div className="space-y-3">
              {[
                { title: "ThermalGen", authors: "Xiao et al.", affiliation: "NYU / Technology Innovation Institute / UC Berkeley", desc: "Style-disentangled flow-based generative model for RGB-to-thermal translation" },
                { title: "Pix2Pix", authors: "Isola et al.", affiliation: "UC Berkeley BAIR", desc: "Image-to-image translation with conditional adversarial networks" },
                { title: "CycleGAN", authors: "Zhu et al.", affiliation: "UC Berkeley BAIR", desc: "Unpaired image-to-image translation using cycle-consistent adversarial networks" },
                { title: "AlphaEarth Foundations", authors: "Brown, Kazmierski et al.", affiliation: "Google DeepMind, 2025", desc: "Foundation model for geospatial understanding" },
                { title: "Open-Meteo", authors: "", affiliation: "Weather API", desc: "Free, open-source weather API for historical and real-time data" },
              ].map(r => (
                <div key={r.title} className="glass-card p-4">
                  <div className="font-semibold text-foreground text-sm">{r.title}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">{r.authors}{r.authors && " — "}{r.affiliation}</div>
                  <p className="text-xs text-muted-foreground/70 mt-1">{r.desc}</p>
                </div>
              ))}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
