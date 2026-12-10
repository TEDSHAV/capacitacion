import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { getSeguimientoPageData } from "@/app/actions/capacitacion-proceso-steps";
import type { OSIFilters } from "@/types";

/**
 * POST /api/capacitacion/seguimiento
 * Authenticated endpoint for fetching paginated seguimiento data (OSIs + steps + sessions).
 * Used by SeguimientoServiciosClient instead of invoking a Server Action directly so that
 * filter/search requests bypass Next.js's sequential Server Action queue and can be truly
 * aborted mid-flight via AbortController when the user types or changes filters.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: claimsData } = await supabase.auth.getClaims();
    if (!claimsData?.claims?.sub) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      filters?: OSIFilters;
      page?: number;
      limit?: number;
    };

    const filters: OSIFilters = body.filters ?? {};
    const page = typeof body.page === "number" && body.page > 0 ? body.page : 1;
    const limit =
      typeof body.limit === "number" && body.limit > 0 && body.limit <= 100
        ? body.limit
        : 10;

    const data = await getSeguimientoPageData(filters, page, limit);
    return NextResponse.json(data);
  } catch (err) {
    console.error("[POST /api/capacitacion/seguimiento] Error:", err);
    return NextResponse.json(
      { error: "Failed to load seguimiento data" },
      { status: 500 },
    );
  }
}
