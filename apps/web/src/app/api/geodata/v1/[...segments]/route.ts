import type { NextRequest } from "next/server";
import { forwardMappingRequest } from "@/lib/mapping-gateway";

export const runtime = "nodejs";

type Context = { params: Promise<{ segments: string[] }> };

export function GET(request: NextRequest, context: Context) {
  return forwardMappingRequest("geodata", request, context);
}

export function POST(request: NextRequest, context: Context) {
  return forwardMappingRequest("geodata", request, context);
}
