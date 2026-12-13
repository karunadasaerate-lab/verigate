import { connection } from "next/server";
import { getDistilledIntelligence, recordWorldContextSummary } from "@/lib/memory";

export async function GET() {
  await connection();
  const updatedAt = new Date().toISOString();
  const summary =
    `Privacy-safe snapshot refreshed at ${updatedAt}. ` +
    "Age-segmented feeds are disabled; challenges use neutral, age-independent scenarios.";

  await recordWorldContextSummary(summary);
  const intelligence = await getDistilledIntelligence();

  return Response.json(
    {
      status: "safe_demo",
      snapshot: intelligence.worldContextSummary,
      updatedAt: intelligence.updatedAt,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
