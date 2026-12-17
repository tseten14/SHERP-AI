import { useState } from "react";
import { ArrowUpDown, Trophy } from "lucide-react";
import { motion } from "framer-motion";
import ScrollReveal from "@/components/ScrollReveal";
import { leaderboardRows, type LeaderboardRow } from "@/data/projectData";

const rankColors = ["text-yellow-400", "text-gray-300", "text-amber-600"];

type MetricKey = "psnr" | "ssim" | "lpips";

export default function Results() {
  const [entries] = useState<LeaderboardRow[]>(() => [...leaderboardRows]);
  const [sortKey, setSortKey] = useState<MetricKey>("psnr");
  const [sortAsc, setSortAsc] = useState(false);

  const sorted = [...entries].sort((a, b) => {
    const av = a[sortKey];
    const bv = b[sortKey];
    if (sortKey === "lpips") return sortAsc ? bv - av : av - bv;
    return sortAsc ? av - bv : bv - av;
  });

  const toggleSort = (key: MetricKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const note = entries[0]?.note;

  return (
    <div className="min-h-screen pt-24 pb-16">
      <div className="container mx-auto px-4 max-w-4xl">
        <ScrollReveal>
          <div className="mb-12">
            <h1 className="text-3xl sm:text-4xl font-bold">Evaluation</h1>
            <p className="text-muted-foreground mt-2">
              Historical benchmark values recorded in this project. The original evaluation outputs and sample-level predictions are unavailable for independent verification.
            </p>
            {note && <p className="text-sm text-muted-foreground/90 mt-3 border-l-2 border-primary/40 pl-3">{note}</p>}
          </div>
        </ScrollReveal>

        <ScrollReveal delay={0.1}>
          <div className="glass-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border/50">
                    <th className="text-left p-4 text-muted-foreground font-medium">#</th>
                    <th className="text-left p-4 text-muted-foreground font-medium">Model / run</th>
                    {(["psnr", "ssim", "lpips"] as const).map((k) => (
                      <th key={k} className="text-right p-4">
                        <button
                          type="button"
                          onClick={() => toggleSort(k)}
                          className="inline-flex items-center gap-1 text-muted-foreground font-medium hover:text-foreground transition-colors"
                        >
                          {k.toUpperCase()} <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                    ))}
                    <th className="text-right p-4 text-muted-foreground font-medium">Bar</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((entry, i) => (
                    <tr key={entry.team_name} className="border-b border-border/20 hover:bg-muted/20 transition-colors">
                      <td className="p-4">
                        {i < 3 ? (
                          <Trophy className={`h-4 w-4 ${rankColors[i]}`} />
                        ) : (
                          <span className="text-muted-foreground">{i + 1}</span>
                        )}
                      </td>
                      <td className="p-4 font-medium text-foreground">{entry.team_name}</td>
                      <td className="p-4 text-right tabular-nums">{entry.psnr.toFixed(2)}</td>
                      <td className="p-4 text-right tabular-nums">{entry.ssim.toFixed(3)}</td>
                      <td className="p-4 text-right tabular-nums">{entry.lpips.toFixed(3)}</td>
                      <td className="p-4 text-right w-32">
                        <div className="h-2 rounded-full bg-muted/30 overflow-hidden">
                          <motion.div
                            className="h-full rounded-full thermal-gradient-bg"
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.min((entry.psnr / 30) * 100, 100)}%` }}
                            transition={{ duration: 0.8, delay: i * 0.1, ease: [0.16, 1, 0.3, 1] }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </ScrollReveal>
      </div>
    </div>
  );
}
