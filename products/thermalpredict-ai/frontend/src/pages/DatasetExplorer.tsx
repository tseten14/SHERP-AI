import { Database, Satellite, Cloud, Image, Layers, MapPin } from "lucide-react";
import ScrollReveal from "@/components/ScrollReveal";
import { datasetCards, representativeWeather } from "@/data/projectData";

const cardIcons = [Image, Layers, Cloud, Satellite, MapPin, Database] as const;

export default function DatasetExplorer() {
  return (
    <div className="min-h-screen pt-24 pb-16">
      <div className="container mx-auto px-4">
        <ScrollReveal>
          <div className="text-center mb-16">
            <h1 className="text-3xl sm:text-4xl font-bold mb-3">Dataset Explorer</h1>
            <p className="text-muted-foreground max-w-2xl mx-auto">
              Counts match the repo <code className="text-xs bg-muted/50 px-1 py-0.5 rounded">train_test_split.json</code> and{" "}
              <code className="text-xs bg-muted/50 px-1 py-0.5 rounded">backend/ml/thermalgen_end_to_end.ipynb</code> defaults.
              Update <code className="text-xs bg-muted/50 px-1 py-0.5 rounded">src/data/projectData.ts</code> when those change.
            </p>
          </div>
        </ScrollReveal>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-20">
          {datasetCards.map((stat, i) => {
            const Icon = cardIcons[i];
            return (
              <ScrollReveal key={stat.label} delay={i * 0.07}>
                <div className="stat-card group hover:border-primary/30 transition-all duration-300 hover:shadow-lg hover:shadow-primary/5 h-full">
                  <Icon className="h-8 w-8 text-primary mb-4 transition-transform duration-200 group-hover:scale-110" />
                  <div className="text-2xl font-bold text-foreground">{stat.value}</div>
                  <div className="text-sm font-medium text-foreground mt-1">{stat.label}</div>
                  <p className="text-xs text-muted-foreground mt-2 leading-relaxed">{stat.desc}</p>
                </div>
              </ScrollReveal>
            );
          })}
        </div>

        <ScrollReveal>
          <div className="glass-card p-8">
            <h2 className="section-heading text-xl mb-2">{representativeWeather.title}</h2>
            <p className="text-sm text-muted-foreground mb-6">{representativeWeather.subtitle}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              {representativeWeather.fields.map((w) => (
                <div key={w.label} className="text-center p-3 rounded-lg bg-muted/30 border border-border/30">
                  <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">{w.label}</div>
                  <div className={`text-lg font-bold tabular-nums ${w.accent}`}>{w.value}</div>
                </div>
              ))}
            </div>
          </div>
        </ScrollReveal>
      </div>
    </div>
  );
}
