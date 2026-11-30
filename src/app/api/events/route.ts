// Alias of /api/upload, for callers that expect a REST-style "create event" endpoint.
import { handleUpload, uploadHelp } from "@/lib/upload";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  return handleUpload(req);
}

export async function GET() {
  return uploadHelp();
}
