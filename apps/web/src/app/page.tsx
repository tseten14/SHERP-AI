import Link from "next/link";
import { MapReveal } from "@/components/map-reveal";
const audiences = [
  { title: "Development organizations", text: "Reviewable geospatial and climate evidence for program decisions.", href: "/audiences/development" },
  { title: "Mapping and technology teams", text: "Data quality workflows that connect to existing GIS systems.", href: "/audiences/mapping" },
  { title: "Government and energy agencies", text: "Traceable analysis for infrastructure, climate, and energy work.", href: "/audiences/government" }
];
const work = [
  { title: "Climate policy data explorer", category: "Policy data and emissions", status: "Prototype", href: "/work/ndc-data-explorer", text: "A climate dashboard with an emissions map, finance module, and a policy assistant that cites its sources." },
  { title: "Building-footprint gap review", category: "Computer vision and GIS", status: "Research collaboration", href: "/work/molokai-footprints", text: "A human review workflow for model-found building candidates that are missing from a reference layer." },
  { title: "RGB-to-thermal research", category: "Energy and machine learning", status: "Research", href: "/work/thermalpredict-ai", text: "A research model that estimates thermal imagery from drone RGB images, with clear limits." }
];
export default function Home() { return <>
  <section className="hero wrap"><div className="hero-copy"><p className="eyebrow">Geospatial AI · climate data · evidence</p><h1>Find the gaps.<br /><span>Review the evidence.</span><br />Put data to work.</h1><p className="lede">SHERP-AI builds geospatial tools that help teams discover missing information, assess it with people in the loop, and use it in decisions.</p><div className="hero-actions"><Link className="button primary" href="/contact">Request a pilot</Link><Link className="text-link" href="/work">Explore selected work</Link></div></div><MapReveal /><div className="audience-paths" aria-label="Choose your audience">{audiences.map((item) => <Link className="audience-path" href={item.href} key={item.href}><span>{item.title}</span><small>{item.text}</small></Link>)}</div></section>
  <section className="section wrap" aria-labelledby="work-title"><div className="section-head"><div><p className="eyebrow">Selected work</p><h2 id="work-title">Built to make complex data usable</h2></div><Link className="text-link" href="/work">View all work</Link></div><div className="work-grid">{work.map((item, index) => <article className={`work-item work-item-${index + 1}`} key={item.href}><p className="eyebrow">{item.category}</p><h3><Link href={item.href}>{item.title}</Link></h3><p>{item.text}</p><small>{item.status}</small></article>)}</div></section>
  <section className="capability-band"><div className="wrap capability-layout"><div><p className="eyebrow">One workspace, connected methods</p><h2>From raw signal to a layer someone can review.</h2><p>Computer vision, climate datasets, routing, energy analysis, and policy documents can share a common path for provenance, human review, and export.</p></div><div className="capability-list"><Link href="/capabilities">Explore capabilities <span>↗</span></Link><Link href="/approach">How review and evidence work <span>↗</span></Link><Link href="/about">Meet the practice <span>↗</span></Link></div></div></section>
  <section className="closing wrap"><p className="eyebrow">Start with a clear question</p><h2>What do you need to map, measure, or decide?</h2><Link className="button primary" href="/contact">Request a pilot</Link></section>
</>;
}
