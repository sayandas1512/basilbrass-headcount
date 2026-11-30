// Scores the reply reader against the labelled set in src/data/replies.json.
// With GEMINI_API_KEY set it evaluates the full AI path; without, the rule-based fallback.
// Usage: npm run eval   (writes src/data/eval-results.json, shown on /accuracy)
import { writeFileSync } from "node:fs";
import { interpretReply } from "../src/lib/rsvp/interpret";
import { GOLD, score } from "../src/lib/eval";
import { config } from "../src/lib/config";

async function main() {
  const rows = [];
  for (const gold of GOLD) {
    const got = await interpretReply(gold.text);
    rows.push({ gold, got });
    process.stdout.write(got.intent === gold.intent ? "." : "x");
  }
  const ai = Boolean(config.geminiApiKey());
  const report = score(rows, ai ? "ai" : "rules", ai ? config.geminiModel() : "keyword rules");
  writeFileSync("src/data/eval-results.json", JSON.stringify(report, null, 2));
  console.log(`\n${report.source}: intent ${(report.intentAccuracy * 100).toFixed(1)}%, headcount ${(report.headcountAccuracy * 100).toFixed(1)}%, dietary ${(report.dietaryAccuracy * 100).toFixed(1)}%, over-counts ${report.overCounts}`);
}
main();
