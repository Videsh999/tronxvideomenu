/**
 * Pure (isomorphic) digital KOT + customer bill model.
 *
 * One model feeds every surface — the on-screen preview, PNG/PDF download, share,
 * print and the public /bill/[token] page — so they can never drift apart.
 * Money maths is NOT re-implemented here: it reads the immutable totals that the
 * authoritative billing calculator already stored on each order / master bill.
 */
import type { MasterBill, OrderEvent, OrderSummary, PaymentMethod, Restaurant } from "@/types";
import { roundMoney } from "@/lib/order-pricing";
import { orderLocationName } from "@/lib/service-location";

export type ReceiptRestaurant = {
  id: string;
  slug: string;
  name: string;
  address?: string;
  phone?: string;
  gstin?: string;
};

export type ReceiptLine = {
  key: string;
  name: string;
  variant?: string;
  addons: { name: string; quantity: number }[];
  note?: string;
  quantity: number;
  /** Rate per unit incl. add-ons, before any offer discount. */
  unitPrice: number;
  /** quantity × (unit + add-ons) before offer discount. */
  grossAmount: number;
  /** Menu-offer / item discount on this line. */
  offerDiscount: number;
  /** Net amount charged for the line. */
  amount: number;
  isVeg?: boolean;
  orderNumber?: number;
  /** KOT only: line is part of the batch being sent now (vs already running). */
  isNew?: boolean;
};

export type ReceiptTaxLine = { label: string; amount: number };

export type ReceiptTotals = {
  itemsGross: number;
  offerDiscount: number;
  itemsSubtotal: number;
  couponDiscount: number;
  couponCode?: string;
  otherDiscount: number;
  otherDiscountLabel: string;
  packagingCharge: number;
  serviceCharge: number;
  tip: number;
  taxLines: ReceiptTaxLine[];
  taxTotal: number;
  taxInclusive: boolean;
  /** Signed. Positive adds to the sum, negative subtracts. */
  roundOff: number;
  roundOffLabel: "Round off" | "Adjustment";
  total: number;
  paid: number;
  due: number;
};

export type ReceiptPaymentStatus = "PAID" | "PARTIAL" | "UNPAID";

export type ReceiptModel = {
  kind: "KOT" | "BILL";
  restaurant: ReceiptRestaurant;
  /** Stable internal id of the order (or master bill) the QR/token points at. */
  referenceId: string;
  referenceKind: "order" | "bill";
  orderNumbers: number[];
  billNumber?: string;
  location: string;
  captainName?: string;
  guests?: number;
  channelLabel?: string;
  /** When the order was placed (ISO). */
  placedAt: string;
  /** When this slip was generated (ISO). */
  issuedAt: string;
  lines: ReceiptLine[];
  totals: ReceiptTotals;
  payment: { status: ReceiptPaymentStatus; method?: PaymentMethod };
  orderNote?: string;
  currency: string;
};

export function toReceiptRestaurant(
  restaurant: Pick<Restaurant, "id" | "slug" | "name" | "address" | "phone" | "billing">,
): ReceiptRestaurant {
  return {
    id: restaurant.id,
    slug: restaurant.slug,
    name: restaurant.name,
    address: restaurant.address?.trim() || undefined,
    phone: restaurant.phone?.trim() || undefined,
    gstin: restaurant.billing?.gstin?.trim() || undefined,
  };
}

const IST = "Asia/Kolkata";

/** "01 Dec 2026" in IST regardless of the device timezone. */
export function formatIstDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: IST, day: "2-digit", month: "short", year: "numeric" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("year")}`;
}

/** "06:05 PM" in IST regardless of the device timezone. */
export function formatIstTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: IST, hour: "2-digit", minute: "2-digit", hour12: true }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("hour")}:${get("minute")} ${get("dayPeriod").toUpperCase()}`;
}

export function formatReceiptMoney(value: number, currency = "INR"): string {
  const symbol = currency === "INR" ? "₹" : `${currency} `;
  return `${symbol}${Number(value || 0).toFixed(2)}`;
}

const INACTIVE_ORDER_STATUSES = new Set(["CANCELLED", "REJECTED", "REFUNDED"]);

function activeQty(item: OrderSummary["items"][number]) {
  return Math.max(0, item.quantity - (item.cancelledQuantity ?? 0));
}

function orderLines(order: OrderSummary, newLineIds?: Set<string>): ReceiptLine[] {
  const lines: ReceiptLine[] = [];
  order.items.forEach((item, index) => {
    const quantity = activeQty(item);
    if (quantity <= 0 || item.quantity <= 0) return;
    const ratio = quantity / item.quantity;
    const offerDiscount = roundMoney((item.itemDiscountAmount ?? 0) * ratio);
    const amount = roundMoney(item.itemTotal * ratio);
    const gross = roundMoney(amount + offerDiscount);
    const lineId = item.lineId ?? `${item.dishId}-${index}`;
    lines.push({
      key: `${order.id}:${lineId}`,
      name: item.dishNameSnapshot,
      variant: item.variantNameSnapshot || undefined,
      addons: item.addons.map((addon) => ({ name: addon.nameSnapshot, quantity: addon.quantity })),
      note: item.note?.trim() || undefined,
      quantity,
      unitPrice: roundMoney(gross / quantity),
      grossAmount: gross,
      offerDiscount,
      amount,
      isVeg: item.isVeg,
      orderNumber: order.orderNumber,
      isNew: newLineIds ? newLineIds.has(item.lineId ?? lineId) : undefined,
    });
  });
  return lines;
}

function captainFromOrder(order: OrderSummary, fallback?: string): string | undefined {
  const authorized = order.captainAuthorization?.authorizedCaptainName?.trim();
  if (authorized) return authorized;
  const events = (order as { events?: OrderEvent[] }).events;
  const actor = events?.find((event) => event.actor?.role === "CAPTAIN" && event.actor?.name)?.actor?.name;
  return actor?.trim() || fallback?.trim() || undefined;
}

function taxLinesForOrders(orders: OrderSummary[], taxTotal: number): ReceiptTaxLine[] {
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  let rate = 0;
  for (const order of orders) {
    cgst += order.cgstAmount ?? 0;
    sgst += order.sgstAmount ?? 0;
    igst += order.igstAmount ?? 0;
    rate = Math.max(rate, order.taxRatePercent ?? order.billSnapshot?.gstRatePercent ?? 0);
  }
  const lines: ReceiptTaxLine[] = [];
  const half = rate > 0 ? ` @ ${Number((rate / 2).toFixed(2))}%` : "";
  if (cgst > 0.004) lines.push({ label: `CGST${half}`, amount: roundMoney(cgst) });
  if (sgst > 0.004) lines.push({ label: `SGST${half}`, amount: roundMoney(sgst) });
  if (igst > 0.004) lines.push({ label: `IGST${rate > 0 ? ` @ ${Number(rate.toFixed(2))}%` : ""}`, amount: roundMoney(igst) });
  const split = lines.reduce((sum, line) => sum + line.amount, 0);
  if (taxTotal - split > 0.009) lines.push({ label: rate > 0 ? `GST @ ${Number(rate.toFixed(2))}%` : "GST / Tax", amount: roundMoney(taxTotal - split) });
  return lines;
}

function paymentFromOrders(orders: OrderSummary[], total: number, paidOverride?: number, methodOverride?: PaymentMethod) {
  const paid = paidOverride ?? roundMoney(orders.reduce((sum, order) => sum + (order.payment?.status === "PAID" ? (order.payment.amountPaid ?? order.total) : (order.payment?.amountPaid ?? 0)), 0));
  const method = methodOverride ?? orders.map((order) => order.payment?.method).filter(Boolean).at(-1);
  const status: ReceiptPaymentStatus = total > 0 && paid + 0.005 >= total ? "PAID" : paid > 0.004 ? "PARTIAL" : "UNPAID";
  return { paid: Math.min(roundMoney(paid), total), status, method };
}

export type BuildBillInput = {
  orders: OrderSummary[];
  restaurant: ReceiptRestaurant;
  currency?: string;
  /** When the table bill has been issued, its totals/numbers win. */
  bill?: Pick<MasterBill, "id" | "billNumber" | "total" | "tipAmount" | "amountPaid" | "outstandingAmount" | "issuedAt" | "paymentLedger"> | null;
  captainName?: string;
  now?: Date;
};

/** Customer bill for one order or a whole table visit (several orders / master bill). */
export function buildBillReceipt(input: BuildBillInput): ReceiptModel {
  const orders = input.orders
    .filter((order) => !INACTIVE_ORDER_STATUSES.has(order.status))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!orders.length) throw new Error("No billable orders.");
  const first = orders[0];
  const lines = orders.flatMap((order) => orderLines(order));
  const itemsGross = roundMoney(lines.reduce((sum, line) => sum + line.grossAmount, 0));
  const offerDiscount = roundMoney(lines.reduce((sum, line) => sum + line.offerDiscount, 0));
  const itemsSubtotal = roundMoney(lines.reduce((sum, line) => sum + line.amount, 0));
  const billDiscount = roundMoney(orders.reduce((sum, order) => sum + (order.billDiscountAmount ?? 0), 0));
  const couponDiscount = Math.min(billDiscount, roundMoney(orders.reduce((sum, order) => sum + (order.couponDiscountAmount ?? 0), 0)));
  const otherDiscount = roundMoney(billDiscount - couponDiscount);
  const loyaltyPoints = orders.reduce((sum, order) => sum + (order.loyaltyPointsRedeemed ?? 0), 0);
  const couponCode = orders.map((order) => order.couponCodeSnapshot).find(Boolean) || undefined;
  const packagingCharge = roundMoney(orders.reduce((sum, order) => sum + (order.packagingCharge ?? 0), 0));
  const serviceCharge = roundMoney(orders.reduce((sum, order) => sum + (order.serviceCharge ?? 0), 0));
  const taxTotal = roundMoney(orders.reduce((sum, order) => sum + (order.taxAmount ?? 0), 0));
  const tip = roundMoney(input.bill?.tipAmount ?? 0);
  const taxInclusive = orders.some((order) => order.billSnapshot?.priceMode === "INCLUSIVE") && taxTotal > 0;
  const orderTotal = roundMoney(orders.reduce((sum, order) => sum + order.total, 0));
  const total = input.bill ? roundMoney(input.bill.total) : orderTotal;

  const computed = roundMoney(itemsSubtotal - billDiscount + packagingCharge + serviceCharge + (taxInclusive ? 0 : taxTotal) + tip);
  const diff = roundMoney(total - computed);
  const roundOff = Math.abs(diff) < 0.005 ? 0 : diff;

  const ledgerMethod = input.bill?.paymentLedger?.filter((entry) => entry.kind === "CHARGE").at(-1)?.method;
  const pay = paymentFromOrders(orders, total, input.bill?.amountPaid, ledgerMethod);
  const due = input.bill ? roundMoney(input.bill.outstandingAmount) : roundMoney(Math.max(0, total - pay.paid));

  const issuedAt = input.bill?.issuedAt ?? (input.now ?? new Date()).toISOString();
  const orderNumbers = orders.map((order) => order.orderNumber);
  const guests = orders.reduce((max, order) => Math.max(max, order.guestCount ?? 0), 0);
  return {
    kind: "BILL",
    restaurant: input.restaurant,
    referenceId: input.bill?.id ?? first.id,
    referenceKind: input.bill ? "bill" : "order",
    orderNumbers,
    billNumber: input.bill?.billNumber,
    location: orderLocationName(first),
    captainName: orders.map((order) => captainFromOrder(order)).find(Boolean) ?? input.captainName?.trim() ?? undefined,
    guests: guests || undefined,
    channelLabel: (first.source ?? first.channel ?? "").toString().replace(/_/g, " ") || undefined,
    placedAt: first.createdAt,
    issuedAt,
    lines,
    totals: {
      itemsGross,
      offerDiscount,
      itemsSubtotal,
      couponDiscount,
      couponCode,
      otherDiscount,
      otherDiscountLabel: loyaltyPoints > 0 ? `Loyalty (${loyaltyPoints} pts)` : "Discount",
      packagingCharge,
      serviceCharge,
      tip,
      taxLines: taxLinesForOrders(orders, taxTotal),
      taxTotal,
      taxInclusive,
      roundOff,
      roundOffLabel: Math.abs(roundOff) >= 1 ? "Adjustment" : "Round off",
      total,
      paid: pay.paid,
      due,
    },
    payment: { status: due <= 0.004 && total > 0 ? "PAID" : pay.status, method: pay.method },
    orderNote: orders.map((order) => order.orderNote?.trim()).filter(Boolean).join(" · ") || undefined,
    currency: input.currency ?? "INR",
  };
}

export type BuildKotInput = {
  orders: OrderSummary[];
  restaurant: ReceiptRestaurant;
  captainName?: string;
  /**
   * Line ids that belong to the batch being sent now. When omitted, lines not yet in
   * `kotLineIds` are NEW and the rest are RUNNING. Pass "ALL" to mark everything new
   * (first KOT / explicit batch where items were pre-filtered).
   */
  newLineIds?: Set<string> | "ALL";
  now?: Date;
};

/** Kitchen ticket. Prices are intentionally omitted — the kitchen needs qty, name and notes. */
export function buildKotReceipt(input: BuildKotInput): ReceiptModel {
  const orders = input.orders
    .filter((order) => !INACTIVE_ORDER_STATUSES.has(order.status))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!orders.length) throw new Error("No orders for this KOT.");
  const first = orders[0];
  const lines = orders.flatMap((order) => {
    const sent = new Set(order.kotLineIds ?? []);
    const newIds = input.newLineIds === "ALL"
      ? new Set(order.items.map((item, index) => item.lineId ?? `${item.dishId}-${index}`))
      : input.newLineIds ?? new Set(order.items.map((item, index) => item.lineId ?? `${item.dishId}-${index}`).filter((id) => !sent.has(id)));
    return orderLines(order, newIds);
  });
  const empty: ReceiptTotals = {
    itemsGross: 0, offerDiscount: 0, itemsSubtotal: 0, couponDiscount: 0, otherDiscount: 0, otherDiscountLabel: "Discount",
    packagingCharge: 0, serviceCharge: 0, tip: 0, taxLines: [], taxTotal: 0, taxInclusive: false, roundOff: 0, roundOffLabel: "Round off",
    total: 0, paid: 0, due: 0,
  };
  return {
    kind: "KOT",
    restaurant: input.restaurant,
    referenceId: first.id,
    referenceKind: "order",
    orderNumbers: orders.map((order) => order.orderNumber),
    location: orderLocationName(first),
    captainName: orders.map((order) => captainFromOrder(order)).find(Boolean) ?? input.captainName?.trim() ?? undefined,
    guests: orders.reduce((max, order) => Math.max(max, order.guestCount ?? 0), 0) || undefined,
    channelLabel: (first.source ?? first.channel ?? "").toString().replace(/_/g, " ") || undefined,
    placedAt: first.createdAt,
    issuedAt: (input.now ?? new Date()).toISOString(),
    lines,
    totals: empty,
    payment: { status: "UNPAID" },
    orderNote: orders.map((order) => order.orderNote?.trim()).filter(Boolean).join(" · ") || undefined,
    currency: "INR",
  };
}

/** "#412" or "#412, #413" — keeps the header readable when several orders are grouped. */
export function orderNumbersLabel(numbers: number[]): string {
  if (!numbers.length) return "";
  if (numbers.length <= 3) return numbers.map((n) => `#${n}`).join(", ");
  return `#${numbers[0]} – #${numbers[numbers.length - 1]}`;
}

export function receiptShareText(model: ReceiptModel, url?: string): string {
  const lines = [
    `${model.restaurant.name} — ${model.kind === "BILL" ? "Bill" : "KOT"} ${orderNumbersLabel(model.orderNumbers)}`,
    `${model.location} · ${formatIstDate(model.issuedAt)} ${formatIstTime(model.issuedAt)}`,
  ];
  if (model.kind === "BILL") lines.push(`Total ${formatReceiptMoney(model.totals.total, model.currency)}${model.payment.status === "PAID" ? " (Paid)" : ""}`);
  if (url) lines.push(url);
  return lines.join("\n");
}
