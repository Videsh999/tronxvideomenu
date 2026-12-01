import { NextResponse } from "next/server";
import { z } from "zod";
import { requireCaptain } from "@/lib/auth-server";
import { resolveCaptainPermissions } from "@/lib/captain-permissions";
import { captainService } from "@/lib/services/captain.service";
import { issueReceiptToken, loadReceiptTarget, ReceiptServiceError } from "@/lib/services/receipt.service";
import { resolvePublicOrigin } from "@/lib/receipt/receipt-origin";
import { RECEIPT_TOKEN_TTL_SECONDS } from "@/lib/receipt/receipt-token";

const bodySchema = z.object({ kind: z.enum(["order", "bill"]), id: z.string().trim().min(1).max(120) }).strict();

/** Signed public link for a bill the captain is allowed to show the customer. */
export async function POST(request: Request) {
  const { captain, error } = await requireCaptain("ORDER_MANAGEMENT");
  if (error || !captain) return error;
  try {
    if (!resolveCaptainPermissions(captain).viewBill) {
      return NextResponse.json({ success: false, error: "You are not allowed to show bills." }, { status: 403 });
    }
    const { kind, id } = bodySchema.parse(await request.json());
    const target = await loadReceiptTarget(captain.restaurantId, kind, id);
    const tableId = target.kind === "order" ? target.order.tableId : target.bill.serviceLocationId;
    if (tableId) {
      await captainService.assertCaptainMayServeTable(captain.id, captain.restaurantId, tableId);
      if (!(captain.assignedTableIds ?? []).includes(tableId)) {
        return NextResponse.json({ success: false, error: "Not your table." }, { status: 403 });
      }
    }
    const token = issueReceiptToken(captain.restaurantId, kind, id);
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
