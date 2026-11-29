import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, Satellite, Thermometer, Cloud, Maximize2 } from "lucide-react";
import ScrollReveal from "@/components/ScrollReveal";
import { heroThermalTileColors, landingStats } from "@/data/projectData";

const landingStatIcons = [Thermometer, Satellite, Cloud, Maximize2] as const;

export default function Landing() {
  return (
    <div className="min-h-screen">
      {/* Hero */}
      <section className="relative min-h-screen flex items-center overflow-hidden">
        {/* Animated background */}
        <div className="absolute inset-0 hero-shimmer" />
        <div className="absolute top-1/4 -left-32 w-96 h-96 rounded-full bg-thermal-purple/10 blur-3xl animate-float" />
        <div className="absolute bottom-1/4 -right-32 w-96 h-96 rounded-full bg-thermal-orange/10 blur-3xl animate-float" style={{ animationDelay: "1.5s" }} />

        <div className="container mx-auto px-4 pt-24 pb-16 relative z-10">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            {/* Left - Text */}
            <div className="space-y-8">
              <motion.div
                initial={{ opacity: 0, y: 20, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
              >
                <span className="badge-yellow text-xs uppercase tracking-wider">
                  UMich × AWS Hackathon 2026
                </span>
              </motion.div>

              <motion.h1
                className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.05] tracking-tight"
                initial={{ opacity: 0, y: 24, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                transition={{ duration: 0.7, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
              >
                Predicting Urban Heat{" "}
                <span className="thermal-gradient-text">from the Sky</span>
              </motion.h1>

              <motion.p
                className="text-lg text-muted-foreground max-w-lg leading-relaxed"
                initial={{ opacity: 0, y: 20, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                transition={{ duration: 0.7, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
                Translating standard RGB drone imagery into thermal maps using AI — enabling scalable, 
                cost-effective urban heat resilience research without expensive thermal sensors.
              </motion.p>

              <motion.div
                className="flex flex-wrap gap-4"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.35, ease: [0.16, 1, 0.3, 1] }}
              >
                <Link
                  to="/demo"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-primary text-primary-foreground font-semibold text-sm transition-all duration-200 hover:shadow-lg hover:shadow-primary/25 active:scale-[0.97]"
                >
                  Try the Demo <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/docs"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg border border-border text-foreground font-semibold text-sm transition-all duration-200 hover:bg-muted/30 active:scale-[0.97]"
                >
                  Read the Docs
                </Link>
              </motion.div>
            </div>

            {/* Right - Thermal split visualization */}
            <motion.div
              className="relative"
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.8, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="relative aspect-[4/3] rounded-2xl overflow-hidden border border-border/50 shadow-2xl shadow-black/30">
                {/* RGB side */}
                <div className="absolute inset-0 bg-gradient-to-br from-emerald-800/80 via-emerald-600/60 to-emerald-900/80">
                  <div className="absolute inset-0 grid grid-cols-6 grid-rows-4 gap-px opacity-30">
                    {Array.from({ length: 24 }).map((_, i) => (
                      <div key={i} className="bg-emerald-500/20 rounded-sm" />
                    ))}
                  </div>
                  <div className="absolute top-4 left-4 badge-yellow text-[10px]">RGB Input</div>
                </div>

                {/* Thermal overlay with animated reveal */}
                <motion.div
                  className="absolute inset-0 thermal-gradient-bg"
                  initial={{ clipPath: "inset(0 100% 0 0)" }}
                  animate={{ clipPath: "inset(0 0% 0 0)" }}
                  transition={{ duration: 2.5, delay: 1, ease: [0.16, 1, 0.3, 1] }}
                >
                  <div className="absolute inset-0 grid grid-cols-8 grid-rows-6 gap-px opacity-25">
                    {heroThermalTileColors.map((color, i) => (
                      <div
                        key={i}
                        className="rounded-sm"
                        style={{ background: color, opacity: 0.45 + (i % 5) * 0.08 }}
                      />
                    ))}
                  </div>
                  <div className="absolute top-4 right-4 badge-yellow text-[10px]">Thermal Output</div>
                </motion.div>

                {/* Sweep line */}
                <motion.div
                  className="absolute top-0 bottom-0 w-0.5 bg-primary/80 shadow-lg shadow-primary/50"
                  initial={{ left: "0%" }}
                  animate={{ left: "100%" }}
                  transition={{ duration: 2.5, delay: 1, ease: [0.16, 1, 0.3, 1] }}
                />
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Stats */}
      <section className="py-24 border-t border-border/30">
        <div className="container mx-auto px-4">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {landingStats.map((stat, i) => {
              const Icon = landingStatIcons[i];
              return (
                <ScrollReveal key={stat.key} delay={i * 0.08}>
                  <div className="stat-card group hover:border-primary/30 transition-all duration-300 hover:shadow-lg hover:shadow-primary/5">
                    <Icon className="h-8 w-8 text-primary mb-4 transition-transform duration-200 group-hover:scale-110" />
                    <div className="text-3xl font-bold text-foreground tabular-nums">{stat.value}</div>
                    <div className="text-sm font-medium text-foreground mt-1">{stat.label}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">{stat.desc}</div>
                  </div>
                </ScrollReveal>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
