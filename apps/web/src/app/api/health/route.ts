import { getHealth } from "@/lib/health";

export const dynamic = "force-dynamic";

export async function GET() {
  const report = await getHealth();
  return Response.json(report, { status: report.ok ? 200 : 503 });
}
