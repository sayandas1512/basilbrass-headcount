import { getRunView } from "@/lib/engine/run";
import { catererCsv, catererPdf } from "@/lib/insights";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

// Caterer pack for the HOST to forward. The system itself never contacts the caterer.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const v = await getRunView(id);
  if (!v) return json({ ok: false, error: "not found" }, 404);
  const format = new URL(req.url).searchParams.get("format") ?? "pdf";
  const base = `${v.run.eventId}-catering${v.run.status === "closed" ? "" : "-provisional"}`;
  if (format === "csv") {
    return new Response(catererCsv(v.run, v.guests), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${base}.csv"` },
    });
  }
  const pdf = await catererPdf(v.run, v.guests);
  return new Response(Buffer.from(pdf), {
    headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${base}.pdf"` },
  });
}
