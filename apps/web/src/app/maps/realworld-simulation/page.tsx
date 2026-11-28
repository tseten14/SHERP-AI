import { pageMetadata } from "@/lib/site";
import Simulator from "./client";
import "./realworld.css";

export const metadata = pageMetadata(
  "/maps/realworld-simulation",
  "RealWorld Simulation",
  "Explore a 3D geographic reconstruction. Fly, walk, drive, and preview real routes.",
);

export default function RealWorldPage() {
  return <Simulator />;
}
