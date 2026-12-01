import assert from "node:assert/strict";
import test from "node:test";
import type { OrderSummary } from "../types/index";
import {
  buildBillReceipt,
  buildKotReceipt,
  formatIstDate,
  formatIstTime,
  orderNumbersLabel,
  type ReceiptRestaurant,
} from "../lib/receipt/receipt-model";
import { buildReceiptQrText } from "../lib/receipt/receipt-qr";
import { resolvePublicOrigin } from "../lib/receipt/receipt-origin";
import { createReceiptToken, verifyReceiptToken } from "../lib/receipt/receipt-token";

const restaurant: ReceiptRestaurant = { id: "rest-1", slug: "tronx-demo", name: "Tronx Demo", address: "MG Road", gstin: "36ABCDE1234F1Z5" };

// Paneer: 2 × ₹200 = 400 gross, 10% menu offer → ₹40 item discount → net 360.
// Coupon ₹30 → taxable 330, 5% GST = 16.50 (CGST 8.25 + SGST 8.25) → total 346.50.
const order = {
  id: "order-1",
  orderNumber: 1412,
  tableId: "t4",
  tableNumber: 4,
  locationType: "TABLE",
  status: "SERVED",
  source: "CAPTAIN",
  items: [
    { lineId: "l1", dishId: "d1", dishNameSnapshot: "Paneer Tikka", quantity: 2, unitPriceSnapshot: 200, addons: [], itemDiscountAmount: 40, itemTotal: 360, isVeg: true },
    { lineId: "l2", dishId: "d2", dishNameSnapshot: "Chicken 65", variantNameSnapshot: "Half", quantity: 1, unitPriceSnapshot: 0, addons: [], itemTotal: 0, isVeg: false, cancelledQuantity: 1 },
  ],
  kotLineIds: ["l1"],
  subtotal: 360,
  billDiscountAmount: 30,
  couponCodeSnapshot: "WELCOME30",
  couponDiscountAmount: 30,
  taxRatePercent: 5,
  taxAmount: 16.5,
  cgstAmount: 8.25,
  sgstAmount: 8.25,
  total: 346.5,
  payment: { status: "PAID", method: "UPI", amountPaid: 346.5 },
  captainAuthorization: { status: "CAPTAIN_APPROVED", entrySource: "CAPTAIN_DIRECT", authorizedCaptainName: "Ravi" },
  createdAt: "2026-12-01T12:35:00.000Z",
  updatedAt: "2026-12-01T12:40:00.000Z",
} as unknown as OrderSummary;

test("IST date and time are device-timezone independent", () => {
  assert.equal(formatIstDate("2026-12-01T12:35:00.000Z"), "01 Dec 2026");
  assert.equal(formatIstTime("2026-12-01T12:35:00.000Z"), "06:05 PM");
  assert.equal(formatIstTime("2026-12-01T18:30:00.000Z"), "12:00 AM");
});

test("bill shows offer, coupon, GST split and adds up to the stored total", () => {
  const bill = buildBillReceipt({ orders: [order], restaurant, now: new Date("2026-12-01T12:40:00.000Z") });
  assert.equal(bill.lines.length, 1, "fully cancelled line is not billed");
  assert.equal(bill.lines[0].quantity, 2);
  assert.equal(bill.lines[0].unitPrice, 200);
  assert.equal(bill.lines[0].grossAmount, 400);
  assert.equal(bill.lines[0].offerDiscount, 40);
  assert.equal(bill.totals.itemsGross, 400);
  assert.equal(bill.totals.offerDiscount, 40);
  assert.equal(bill.totals.itemsSubtotal, 360);
  assert.equal(bill.totals.couponDiscount, 30);
  assert.equal(bill.totals.couponCode, "WELCOME30");
  assert.equal(bill.totals.otherDiscount, 0);
  assert.deepEqual(bill.totals.taxLines.map((line) => [line.label, line.amount]), [["CGST @ 2.5%", 8.25], ["SGST @ 2.5%", 8.25]]);
  assert.equal(bill.totals.roundOff, 0);
  assert.equal(bill.totals.total, 346.5);
  assert.equal(bill.payment.status, "PAID");
  assert.equal(bill.payment.method, "UPI");
  assert.equal(bill.captainName, "Ravi");
  assert.equal(bill.location, "Table 4");
  assert.equal(bill.referenceKind, "order");
});

test("round-off is surfaced when stored total differs from the components", () => {
  const rounded = { ...order, total: 347, payment: { status: "UNPAID" } } as unknown as OrderSummary;
  const bill = buildBillReceipt({ orders: [rounded], restaurant });
  assert.equal(bill.totals.roundOff, 0.5);
  assert.equal(bill.totals.roundOffLabel, "Round off");
  assert.equal(bill.payment.status, "UNPAID");
  assert.equal(bill.totals.due, 347);
});

test("master bill totals, tip and partial payment win over order totals", () => {
  const bill = buildBillReceipt({
    orders: [order],
    restaurant,
    bill: { id: "bill-1", billNumber: "B-77", total: 366.5, tipAmount: 20, amountPaid: 100, outstandingAmount: 266.5, issuedAt: "2026-12-01T12:50:00.000Z", paymentLedger: [{ id: "p1", kind: "CHARGE", method: "CASH", amount: 100, recordedAt: "2026-12-01T12:51:00.000Z", recordedBy: { role: "CAPTAIN", id: "c1" } }] },
  });
  assert.equal(bill.referenceKind, "bill");
  assert.equal(bill.referenceId, "bill-1");
  assert.equal(bill.billNumber, "B-77");
  assert.equal(bill.totals.tip, 20);
  assert.equal(bill.totals.total, 366.5);
  assert.equal(bill.totals.roundOff, 0);
  assert.equal(bill.payment.status, "PARTIAL");
  assert.equal(bill.totals.due, 266.5);
  assert.equal(bill.payment.method, "CASH");
});

test("cancelled orders are never billed", () => {
  assert.throws(() => buildBillReceipt({ orders: [{ ...order, status: "CANCELLED" } as OrderSummary], restaurant }));
});

test("KOT marks only unsent lines as NEW and omits prices from the model totals", () => {
  const twoLines = {
    ...order,
    items: [
      { ...order.items[0], lineId: "l1" },
      { ...order.items[0], lineId: "l3", dishNameSnapshot: "Dal Fry", quantity: 1, itemTotal: 150, itemDiscountAmount: 0, note: "No onion" },
    ],
    kotLineIds: ["l1"],
  } as unknown as OrderSummary;
  const kot = buildKotReceipt({ orders: [twoLines], restaurant });
  assert.equal(kot.kind, "KOT");
  assert.deepEqual(kot.lines.map((line) => [line.name, line.isNew]), [["Paneer Tikka", false], ["Dal Fry", true]]);
  assert.equal(kot.lines[1].note, "No onion");
  assert.equal(kot.totals.total, 0);
  const all = buildKotReceipt({ orders: [twoLines], restaurant, newLineIds: "ALL" });
  assert.ok(all.lines.every((line) => line.isNew === true));
});

test("QR text carries restaurant, order, table, IST date-time, total and the signed link", () => {
  const bill = buildBillReceipt({ orders: [order], restaurant, now: new Date("2026-12-01T12:40:00.000Z") });
  const text = buildReceiptQrText(bill, "https://menu.example.com/bill/abc.def");
  for (const expected of ["Tronx Demo", "tronx-demo", "Order #1412", "Table 4", "01 Dec 2026 06:10 PM IST", "INR 346.50", "https://menu.example.com/bill/abc.def"]) {
    assert.ok(text.includes(expected), `missing ${expected}\n${text}`);
  }
  assert.ok(!buildReceiptQrText(bill).includes("http"), "offline fallback has no URL");
  assert.equal(orderNumbersLabel([1, 2, 3, 4]), "#1 – #4");
});

test("receipt token round-trips, expires and rejects tampering or another secret", () => {
  const key = Buffer.alloc(32, 7);
  const now = Date.UTC(2026, 11, 1);
  const token = createReceiptToken({ kind: "o", restaurantId: "rest-1", id: "order-1" }, { key, now });
  const payload = verifyReceiptToken(token, { key, now: now + 1000 });
  assert.deepEqual(payload && { k: payload.k, r: payload.r, i: payload.i }, { k: "o", r: "rest-1", i: "order-1" });
  assert.equal(verifyReceiptToken(token, { key: Buffer.alloc(32, 8), now }), null, "different secret");
  assert.equal(verifyReceiptToken(token, { key, now: now + 181 * 24 * 3600 * 1000 }), null, "expired");
  const [part, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(part, "base64url").toString()), i: "order-2" })).toString("base64url");
  assert.equal(verifyReceiptToken(`${forged}.${sig}`, { key, now }), null, "tampered payload");
  assert.equal(verifyReceiptToken("garbage", { key, now }), null);
  assert.equal(verifyReceiptToken(undefined, { key, now }), null);
  assert.ok(token.length < 260, `token should stay QR-friendly (${token.length})`);
});

test("public origin prefers APP_URL then forwarded headers", () => {
  const headers = new Headers({ "x-forwarded-host": "menu.tronx.co.in", "x-forwarded-proto": "https" });
  assert.equal(resolvePublicOrigin({ headers }, {}), "https://menu.tronx.co.in");
  assert.equal(resolvePublicOrigin({ headers }, { APP_URL: "https://pay.example.com/x" }), "https://pay.example.com");
  assert.equal(resolvePublicOrigin({ headers: new Headers({ host: "localhost:3000" }) }, {}), "http://localhost:3000");
});
