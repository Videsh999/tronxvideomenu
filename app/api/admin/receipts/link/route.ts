import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRestaurantAdmin } from "@/lib/auth-server";
import { requireRestaurantFeature } from "@/lib/feature-access";
import { restaurantService } from "@/lib/services/restaurant.service";
import { issueReceiptToken, loadReceiptTarget, ReceiptServiceError } from "@/lib/services/receipt.service";
import { resolvePublicOrigin } from "@/lib/receipt/receipt-origin";
import { RECEIPT_TOKEN_TTL_SECONDS } from "@/lib/receipt/receipt-token";

const bodySchema = z.object({ kind: z.enum(["order", "bill"]), id: z.string().trim().min(1).max(120) }).strict();

/** Signed public link for admin/POS bill reprint and download. */
export async function POST(request: Request) {
  const { admin, error } = await requireRestaurantAdmin();
  if (error || !admin) return error;
  try {
    const restaurant = await restaurantService.getById(admin.restaurantId);
    if (!restaurant) return NextResponse.json({ success: false, error: "Restaurant not found" }, { status: 404 });
    const feature = requireRestaurantFeature(restaurant, "ORDER_MANAGEMENT");
    if (!feature.allowed) return NextResponse.json({ success: false, error: feature.reason }, { status: 403 });
    const { kind, id } = bodySchema.parse(await request.json());
    await loadReceiptTarget(admin.restaurantId, kind, id);
    const token = issueReceiptToken(admin.restaurantId, kind, id);
    return NextResponse.json({
      success: true,
      data: { token, url: `${resolvePublicOrigin(request)}/bill/${token}`, expiresAt: new Date(Date.now() + RECEIPT_TOKEN_TTL_SECONDS * 1000).toISOString() },
    });
  } catch (cause) {
    if (cause instanceof ReceiptServiceError) return NextResponse.json({ success: false, error: cause.message }, { status: cause.statusCode });
    if (cause && typeof cause === "object" && "issues" in cause) return NextResponse.json({ success: false, error: "Invalid request." }, { status: 400 });
    return NextResponse.json({ success: false, error: cause instanceof Error ? cause.message : "Could not create the bill link." }, { status: 500 });
  }
}
