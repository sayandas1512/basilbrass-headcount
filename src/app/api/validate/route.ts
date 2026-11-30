import { handleUpload, uploadHelp } from "@/lib/upload";

export const dynamic = "force-dynamic";

// Check-only: validates the file and previews what would be sent. Never emails anyone.
export async function POST(req: Request) {
  return handleUpload(req, { dryRun: true });
}

export async function GET() {
  return uploadHelp();
}
