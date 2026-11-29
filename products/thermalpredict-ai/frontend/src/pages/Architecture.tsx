import ScrollReveal from "@/components/ScrollReveal";

const stages = [
  { id: "input", label: "RGB Input", desc: "512×512 aerial drone image", color: "border-emerald-500/50 bg-emerald-500/10" },
  { id: "encoder", label: "Image Encoder", desc: "Extract visual features", color: "border-blue-500/50 bg-blue-500/10" },
  { id: "satellite", label: "AlphaEarth Embeddings", desc: "64-dim satellite features", color: "border-purple-500/50 bg-purple-500/10", aux: true },
  { id: "weather", label: "Weather Features", desc: "Temp, humidity, wind, radiation", color: "border-sky-500/50 bg-sky-500/10", aux: true },
  { id: "conditioning", label: "Conditioning Module", desc: "Fuse auxiliary signals", color: "border-primary/50 bg-primary/10", hookPoint: true },
  { id: "generator", label: "Flow-Based Generative Model", desc: "SIT blocks + ODE sampler", color: "border-primary/50 bg-primary/10", hookPoint: true },
  { id: "output", label: "Thermal Output", desc: "Predicted thermal image", color: "border-thermal-orange/50 bg-thermal-orange/10" },
];

export default function Architecture() {
  return (
    <div className="min-h-screen pt-24 pb-16">
      <div className="container mx-auto px-4 max-w-4xl">
        <ScrollReveal>
          <div className="text-center mb-16">
            <h1 className="text-3xl sm:text-4xl font-bold mb-3">Model Architecture</h1>
            <p className="text-muted-foreground max-w-2xl mx-auto">Full pipeline from RGB input through conditioning and generation to thermal output.</p>
          </div>
        </ScrollReveal>

        {/* Pipeline diagram */}
        <div className="relative">
          {/* Main flow */}
          <div className="flex flex-col items-center gap-4">
            {stages.filter(s => !s.aux).map((stage, i) => (
              <ScrollReveal key={stage.id} delay={i * 0.08} className="w-full max-w-md">
                <div className={`relative rounded-xl border-2 p-5 text-center transition-all duration-200 hover:shadow-lg ${stage.color} ${stage.hookPoint ? "border-dashed" : ""}`}>
                  <div className="font-semibold text-foreground text-sm">{stage.label}</div>
                  <div className="text-xs text-muted-foreground mt-1">{stage.desc}</div>
                  {stage.hookPoint && (
                    <div className="absolute -right-2 top-1/2 -translate-y-1/2 translate-x-full">
                      <div className="border-2 border-dashed border-primary rounded-lg px-3 py-2 text-[10px] font-semibold text-primary whitespace-nowrap bg-primary/5">
                        ⚡ Your Model Plugs In Here
                      </div>
                    </div>
                  )}
                </div>
                {/* Arrow */}
                {i < stages.filter(s => !s.aux).length - 1 && (
                  <div className="flex justify-center py-1">
                    <div className="w-px h-6 bg-border/60" />
                    <div className="absolute w-2 h-2 border-r-2 border-b-2 border-border/60 rotate-45 translate-y-4" />
                  </div>
                )}
              </ScrollReveal>
            ))}
          </div>

          {/* Auxiliary inputs (positioned alongside) */}
          <div className="hidden lg:block absolute left-0 top-[35%] -translate-x-[120%] space-y-4 w-56">
            {stages.filter(s => s.aux).map((stage, i) => (
              <ScrollReveal key={stage.id} delay={0.3 + i * 0.1} direction="left">
                <div className={`rounded-xl border-2 p-4 text-center ${stage.color}`}>
                  <div className="font-semibold text-foreground text-xs">{stage.label}</div>
                  <div className="text-[10px] text-muted-foreground mt-1">{stage.desc}</div>
                </div>
              </ScrollReveal>
            ))}
          </div>

          {/* Mobile aux inputs */}
          <div className="lg:hidden mt-8">
            <ScrollReveal>
              <h3 className="section-heading text-sm mb-4 text-center">Auxiliary Inputs</h3>
              <div className="grid grid-cols-2 gap-4">
                {stages.filter(s => s.aux).map((stage) => (
                  <div key={stage.id} className={`rounded-xl border-2 p-4 text-center ${stage.color}`}>
                    <div className="font-semibold text-foreground text-xs">{stage.label}</div>
                    <div className="text-[10px] text-muted-foreground mt-1">{stage.desc}</div>
                  </div>
                ))}
              </div>
            </ScrollReveal>
          </div>
        </div>
      </div>
    </div>
  );
}
