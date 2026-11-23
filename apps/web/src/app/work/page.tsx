import Link from "next/link";
const items=[
 ["Computer vision and GIS","Building-footprint gap review","A review workflow for candidate buildings that a reference layer may not include.","/work/molokai-footprints","Research collaboration"],
 ["Policy data and emissions","Climate policy data explorer","An emissions map, finance module, and citation-grounded policy assistant.","/work/ndc-data-explorer","Prototype"],
 ["Energy and machine learning","RGB-to-thermal research","A research model that estimates thermal imagery from drone RGB images.","/work/thermalpredict-ai","Research"],
 ["Computer vision tools","Satellite scanning engine","An image-segmentation interface with map interaction and export workflows.","/work/cv-scan-satellite","Capability"],
 ["Repeatable workflows","Ann Arbor footprint workflow","A new geography integration of the building detection and review workflow.","/work/ann-arbor-footprints","In development"],
 ["Traffic and routing","Geotraffic AI","Traffic analytics and route comparisons with explicit simulation limits.","/work/traffic-routing","Project reference · status not confirmed"],
 ["Energy and solar","SolarTrace","Solar detection and modeled photovoltaic end-of-life analysis.","/work/solartrace","Project reference · status not confirmed"]
];
export default function WorkPage(){return <section className="page wrap"><p className="eyebrow">Selected work</p><h1>Methods built around real workflows</h1><p className="page-lede">These projects show how geospatial analysis, model outputs, and human review can work together. Status and limits are stated on each page.</p><div className="work-list">{items.map(([tag,title,text,href,status])=><article key={href}><p className="eyebrow">{tag}</p><h2><Link href={href}>{title}</Link></h2><p>{text}</p><small>{status}</small></article>)}</div></section>}
