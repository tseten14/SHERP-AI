/**
 * Defines the labels, order, descriptions, and groups shown by the top navigation and All tools menu.
 *
 * Read the owning guide before changing source, unit, authentication, or availability rules.
 */
import { BookOpen, Briefcase, CircleHelp, ClipboardCheck, Coins, Database, GitBranch, Home, Layers3, Map as MapIcon, MapPinned, Scale, Sparkles, Store, Target, Upload, Workflow } from "lucide-react";

export const PRIMARY_NAV = [
  { title: "Home", url: "/", icon: Home, description: "Your climate workspace", group: "Explore" },
  { title: "Dashboard", url: "/dashboard", icon: Target, description: "Track national NDC progress", group: "Explore" },
  { title: "Emissions Map", url: "/map", icon: MapIcon, description: "See mapped emissions sources", group: "Explore" },
  { title: "District Translator", url: "/district-translator", icon: MapPinned, description: "Turn an area into local insights", group: "Explore" },
  { title: "Sector Classification", url: "/sector-classification", icon: Layers3, description: "Explore Climate TRACE data by reporting category", group: "Explore" },
  { title: "Scenario Analysis", url: "/scenario-analysis", icon: GitBranch, description: "Compare actions, timing and policy evidence", group: "Explore" },
  { title: "AI 2030 Projection", url: "/ai-2030", icon: Sparkles, description: "Explore future emissions scenarios", group: "Plan & deliver" },
  { title: "Policy Impact", url: "/policy-impact", icon: Workflow, description: "Connect policies and outcomes", group: "Plan & deliver" },
  { title: "Climate Finance", url: "/climate-finance", icon: Coins, description: "See known funding records and what a project still needs", group: "Plan & deliver" },
  { title: "Questions", url: "/questions", icon: CircleHelp, description: "Questions we could study later. They are not advice.", group: "Plan & deliver" },
  { title: "Marketplace", url: "/mwp-marketplace", icon: Store, description: "Discover mitigation opportunities", group: "Plan & deliver" },
  { title: "Our data", url: "/our-data", icon: Database, description: "See what information we have, and what we still need.", group: "Manage & learn" },
  { title: "Report from the field", url: "/report", icon: MapPinned, description: "Send what you saw, with a place and a photo.", group: "Manage & learn" },
  { title: "Check this", url: "/check", icon: ClipboardCheck, description: "Review reports sent from the field.", group: "Manage & learn" },
  { title: "Data Ingestion", url: "/ingest", icon: Upload, description: "Import and validate evidence", group: "Manage & learn" },
  { title: "Policy Documents", url: "/documents", icon: Scale, description: "Find the underlying policy evidence", group: "Manage & learn" },
  { title: "Database", url: "/my-work", icon: Briefcase, description: "Manage activities and submissions", group: "Manage & learn" },
  { title: "Documentation", url: "/docs", icon: BookOpen, description: "Methods, sources, and guidance", group: "Manage & learn" },
];
