import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";

/** Unknown /api paths return the uniform JSON error body, never the HTML 404 page. */
function notFound() {
  const requestId = randomUUID();
  return NextResponse.json({ error: { code: "not_found", message: "Unknown API endpoint.", requestId } }, { status: 404, headers: { "Cache-Control": "no-store", "x-request-id": requestId } });
}

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
