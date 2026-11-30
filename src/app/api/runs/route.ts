import { listRuns } from "@/lib/engine/run";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const runs = await listRuns(100);
  return json({
    runs: runs.map((r) => ({
      run_id: r.id,
      event_id: r.eventId,
      event_name: r.eventName,
      status: r.status,
      started_at: r.startedAt,
      closes_at: r.closesAt,
    })),
  });
}
