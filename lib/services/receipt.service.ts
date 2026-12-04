import type { MasterBill, OrderSummary } from "@/types";
import { orderRepository } from "@/lib/repositories/order.repository";
import { restaurantRepository } from "@/lib/repositories/restaurant.repository";
import { tableSessionRepository } from "@/lib/repositories/table-session.repository";
import { buildBillReceipt, toReceiptRestaurant, type ReceiptModel } from "@/lib/receipt/receipt-model";
import { createReceiptToken, verifyReceiptToken, type ReceiptTokenKind } from "@/lib/receipt/receipt-token";
import { buildRestaurantUpiSettings, type RestaurantUpiSettings } from "@/lib/upi-payment";

export type ReceiptTarget =
  | { kind: "order"; order: OrderSummary }
  | { kind: "bill"; bill: MasterBill; orders: OrderSummary[] };

export class ReceiptServiceError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
  }
}

/** Loads the order / master bill a staff member asked to share, scoped to their restaurant. */
export async function loadReceiptTarget(restaurantId: string, kind: "order" | "bill", id: string): Promise<ReceiptTarget> {
  if (kind === "order") {
    const order = await orderRepository.findByRestaurantAndId(restaurantId, id);
    if (!order) throw new ReceiptServiceError("Order not found.", 404);
    return { kind: "order", order };
  }
  const bill = await tableSessionRepository.findBillById(restaurantId, id);
  if (!bill) throw new ReceiptServiceError("Bill not found.", 404);
  const orders = (await Promise.all(bill.orderIds.map((orderId) => orderRepository.findByRestaurantAndId(restaurantId, orderId)))).filter((order): order is NonNullable<typeof order> => Boolean(order));
  return { kind: "bill", bill, orders };
}

export function issueReceiptToken(restaurantId: string, kind: "order" | "bill", id: string) {
  const tokenKind: ReceiptTokenKind = kind === "order" ? "o" : "b";
  return createReceiptToken({ kind: tokenKind, restaurantId, id });
}

export type PublicReceipt = {
  model: ReceiptModel;
  superseded: boolean;
  /** Restaurant UPI so unpaid public bills can show the same pay QR as captain screens. */
  upiSettings: RestaurantUpiSettings;
};

/** Public lookup: token → exactly one order/bill → sanitized display model. */
export async function resolvePublicReceipt(token: string): Promise<PublicReceipt | null> {
  const payload = verifyReceiptToken(token);
  if (!payload) return null;
  const restaurant = await restaurantRepository.findById(payload.r);
  if (!restaurant || restaurant.isActive === false) return null;
  const receiptRestaurant = toReceiptRestaurant(restaurant);
  const currency = restaurant.currency ?? restaurant.billing?.currency ?? "INR";
  const upiSettings = buildRestaurantUpiSettings(restaurant);
  try {
    const target = await loadReceiptTarget(payload.r, payload.k === "o" ? "order" : "bill", payload.i);
    if (target.kind === "order") {
      return {
        model: buildBillReceipt({ orders: [target.order], restaurant: receiptRestaurant, currency }),
        superseded: false,
        upiSettings,
      };
    }
    const latest = await tableSessionRepository.latestBill(payload.r, target.bill.tableSessionId);
    return {
      model: buildBillReceipt({ orders: target.orders, restaurant: receiptRestaurant, currency, bill: target.bill }),
      superseded: Boolean(latest && latest.id !== target.bill.id),
      upiSettings,
    };
  } catch {
    return null;
  }
}
