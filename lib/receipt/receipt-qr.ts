import type { ReceiptModel } from "@/lib/receipt/receipt-model";
import { formatIstDate, formatIstTime, orderNumbersLabel } from "@/lib/receipt/receipt-model";

/**
 * Text encoded in the bill QR.
 *
 * Human-readable lines first (any phone scanner shows them even offline): restaurant, order,
 * table, IST date & time, total. The last line is the signed public URL, which phones open as
 * a link; it is omitted only when the link service was unreachable.
 */
export function buildReceiptQrText(model: ReceiptModel, url?: string): string {
  const lines = [
    model.restaurant.name,
    `Order ${orderNumbersLabel(model.orderNumbers)}${model.billNumber ? ` | Bill ${model.billNumber}` : ""}`,
    model.location,
    `${formatIstDate(model.issuedAt)} ${formatIstTime(model.issuedAt)} IST`,
    `Total ${model.currency === "INR" ? "INR" : model.currency} ${model.totals.total.toFixed(2)}`,
  ];
  if (model.restaurant.slug) lines.splice(1, 0, `ID ${model.restaurant.slug}`);
  if (url) lines.push(url);
  return lines.join("\n");
}
