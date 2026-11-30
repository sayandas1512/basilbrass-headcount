export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

export function clientIp(req: Request): string {
  const xf = req.headers.get("x-forwarded-for");
  return (xf ? xf.split(",")[0] : req.headers.get("x-real-ip") || "unknown").trim();
}

/**
 * Pull the uploaded workbook out of the request, whatever shape the caller used:
 * multipart form (any field name), raw binary body, or JSON with base64 content.
 */
export async function extractFile(req: Request): Promise<{ bytes: Uint8Array; name: string } | { error: string }> {
  const type = (req.headers.get("content-type") || "").toLowerCase();
  try {
    if (type.includes("multipart/form-data")) {
      const form = await req.formData();
      const preferred = ["file", "roster", "guest_list", "upload", "xlsx", "excel"];
      let file: File | null = null;
      for (const k of preferred) {
        const v = form.get(k);
        if (v && typeof v === "object" && "arrayBuffer" in v) {
          file = v as File;
          break;
        }
      }
      if (!file) {
        for (const [, v] of form.entries()) {
          if (v && typeof v === "object" && "arrayBuffer" in v) {
            file = v as File;
            break;
          }
        }
      }
      if (!file) return { error: "No file found in the form upload. Send the .xlsx file in a field named \"file\"." };
      return { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name || "upload.xlsx" };
    }
    if (type.includes("application/json")) {
      const body = (await req.json()) as { file?: string; content?: string; data?: string; filename?: string; name?: string };
      const b64 = body.file ?? body.content ?? body.data;
      if (!b64 || typeof b64 !== "string") return { error: "JSON body must contain the .xlsx as base64 in \"file\"." };
      const clean = b64.replace(/^data:[^,]+,/, "");
      return { bytes: new Uint8Array(Buffer.from(clean, "base64")), name: body.filename ?? body.name ?? "upload.xlsx" };
    }
    const buf = new Uint8Array(await req.arrayBuffer());
    const name = decodeURIComponent(req.headers.get("x-filename") || "upload.xlsx");
    return { bytes: buf, name };
  } catch {
    return { error: "The upload could not be read. Send the .xlsx as multipart/form-data in a field named \"file\"." };
  }
}
