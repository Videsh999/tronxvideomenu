/**
 * Browser-only renderer: ReceiptModel → crisp 80 mm thermal-style canvas.
 *
 * Drawing straight to <canvas> (no html-to-image / server render) means the screen preview,
 * PNG download, PDF, share and print are the SAME pixels, and it keeps working offline on a phone.
 */
import QRCode from "qrcode";
import {
  formatIstDate,
  formatIstTime,
  formatReceiptMoney,
  orderNumbersLabel,
  type ReceiptLine,
  type ReceiptModel,
} from "@/lib/receipt/receipt-model";

/** 80 mm at ~203 dpi — the width of a standard thermal roll. */
export const RECEIPT_WIDTH = 576;
const MARGIN = 24;
const CONTENT = RECEIPT_WIDTH - MARGIN * 2;
const FONT = '"SF Mono", ui-monospace, Menlo, Consolas, "Liberation Mono", "Courier New", "Noto Sans Telugu", "Noto Sans Devanagari", monospace';
const INK = "#000";
const SOFT = "#444";

type Ctx = CanvasRenderingContext2D;
type Op = (ctx: Ctx) => void;
type Align = "left" | "center" | "right";

class Painter {
  readonly ops: Op[] = [];
  y = 16;

  constructor(private readonly measure: Ctx) {}

  private setFont(ctx: Ctx, size: number, weight: "400" | "700" | "900", italic = false) {
    ctx.font = `${italic ? "italic " : ""}${weight} ${size}px ${FONT}`;
  }

  width(text: string, size: number, weight: "400" | "700" | "900" = "400") {
    this.setFont(this.measure, size, weight);
    return this.measure.measureText(text).width;
  }

  wrap(text: string, maxWidth: number, size: number, weight: "400" | "700" | "900" = "400"): string[] {
    this.setFont(this.measure, size, weight);
    const out: string[] = [];
    for (const paragraph of text.split(/\r?\n/)) {
      let line = "";
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const candidate = line ? `${line} ${word}` : word;
        if (this.measure.measureText(candidate).width <= maxWidth) {
          line = candidate;
          continue;
        }
        if (line) out.push(line);
        // Break very long words by characters so nothing is ever clipped.
        let chunk = "";
        for (const char of word) {
          if (this.measure.measureText(chunk + char).width > maxWidth && chunk) {
            out.push(chunk);
            chunk = char;
          } else chunk += char;
        }
        line = chunk;
      }
      out.push(line);
    }
    return out.length ? out : [""];
  }

  gap(height: number) {
    this.y += height;
  }

  text(text: string, opts: { size?: number; weight?: "400" | "700" | "900"; align?: Align; x?: number; maxWidth?: number; color?: string; italic?: boolean; lineGap?: number } = {}) {
    const size = opts.size ?? 26;
    const weight = opts.weight ?? "400";
    const align = opts.align ?? "left";
    const maxWidth = opts.maxWidth ?? CONTENT;
    const x0 = opts.x ?? (align === "center" ? RECEIPT_WIDTH / 2 : align === "right" ? RECEIPT_WIDTH - MARGIN : MARGIN);
    const lines = this.wrap(text, maxWidth, size, weight);
    const lh = Math.round(size * 1.28) + (opts.lineGap ?? 0);
    for (const line of lines) {
      const y = this.y;
      this.ops.push((ctx) => {
        this.setFont(ctx, size, weight, opts.italic);
        ctx.fillStyle = opts.color ?? INK;
        ctx.textAlign = align;
        ctx.textBaseline = "top";
        ctx.fillText(line, x0, y);
      });
      this.y += lh;
    }
    return lines.length;
  }

  /** Left label (wraps) + right-aligned value on the first line. */
  row(left: string, right: string, opts: { size?: number; weight?: "400" | "700" | "900"; color?: string; indent?: number } = {}) {
    const size = opts.size ?? 26;
    const weight = opts.weight ?? "400";
    const indent = opts.indent ?? 0;
    const rightWidth = right ? this.width(right, size, weight) + 12 : 0;
    const lines = this.wrap(left, CONTENT - indent - rightWidth, size, weight);
    const lh = Math.round(size * 1.28);
    lines.forEach((line, index) => {
      const y = this.y;
      this.ops.push((ctx) => {
        this.setFont(ctx, size, weight);
        ctx.fillStyle = opts.color ?? INK;
        ctx.textBaseline = "top";
        ctx.textAlign = "left";
        ctx.fillText(line, MARGIN + indent, y);
        if (index === 0 && right) {
          ctx.textAlign = "right";
          ctx.fillText(right, RECEIPT_WIDTH - MARGIN, y);
        }
      });
      this.y += lh;
    });
  }

  rule(style: "dash" | "solid" | "double" = "dash") {
    const y = this.y + 8;
    this.ops.push((ctx) => {
      ctx.strokeStyle = INK;
      ctx.lineWidth = style === "solid" ? 3 : 2;
      ctx.setLineDash(style === "dash" ? [8, 6] : []);
      ctx.beginPath();
      ctx.moveTo(MARGIN, y);
      ctx.lineTo(RECEIPT_WIDTH - MARGIN, y);
      ctx.stroke();
      if (style === "double") {
        ctx.beginPath();
        ctx.moveTo(MARGIN, y + 6);
        ctx.lineTo(RECEIPT_WIDTH - MARGIN, y + 6);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    });
    this.y += style === "double" ? 22 : 16;
  }

  /** Full-width black bar with centered white text. */
  bar(text: string, size: number, height: number) {
    const y = this.y;
    this.ops.push((ctx) => {
      ctx.fillStyle = INK;
      ctx.fillRect(MARGIN, y, CONTENT, height);
      this.setFont(ctx, size, "900");
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, RECEIPT_WIDTH / 2, y + height / 2 + 2);
    });
    this.y += height;
  }

  /** Bordered note box. */
  note(text: string, size: number, x = MARGIN, maxWidth = CONTENT) {
    const lines = this.wrap(text, maxWidth - 20, size, "700");
    const lh = Math.round(size * 1.28);
    const height = lines.length * lh + 14;
    const y = this.y;
    this.ops.push((ctx) => {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, maxWidth, height);
      this.setFont(ctx, size, "700");
      ctx.fillStyle = INK;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      lines.forEach((line, index) => ctx.fillText(line, x + 10, y + 7 + index * lh));
    });
    this.y += height + 4;
  }

  vegMark(isVeg: boolean | undefined, x: number, y: number, size: number) {
    if (isVeg === undefined) return;
    this.ops.push((ctx) => {
      const color = isVeg ? "#15803d" : "#b91c1c";
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x, y, size, size);
      ctx.fillStyle = color;
      ctx.beginPath();
      if (isVeg) ctx.arc(x + size / 2, y + size / 2, size * 0.27, 0, Math.PI * 2);
      else {
        ctx.moveTo(x + size / 2, y + size * 0.2);
        ctx.lineTo(x + size * 0.8, y + size * 0.78);
        ctx.lineTo(x + size * 0.2, y + size * 0.78);
        ctx.closePath();
      }
      ctx.fill();
    });
  }

  qr(text: string, size: number) {
    const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
    const count = qr.modules.size;
    const quiet = 4;
    const cell = Math.max(2, Math.floor(size / (count + quiet * 2)));
    const pixel = cell * (count + quiet * 2);
    const x = Math.round((RECEIPT_WIDTH - pixel) / 2);
    const y = this.y;
    const data = qr.modules.data;
    this.ops.push((ctx) => {
      ctx.fillStyle = "#fff";
      ctx.fillRect(x, y, pixel, pixel);
      ctx.fillStyle = "#000";
      for (let row = 0; row < count; row += 1) {
        for (let col = 0; col < count; col += 1) {
          if (data[row * count + col]) ctx.fillRect(x + (col + quiet) * cell, y + (row + quiet) * cell, cell, cell);
        }
      }
    });
    this.y += pixel;
  }

  stamp(text: string, filled: boolean, size = 34) {
    const w = Math.min(CONTENT, this.width(text, size, "900") + 48);
    const h = Math.round(size * 1.6);
    const x = Math.round((RECEIPT_WIDTH - w) / 2);
    const y = this.y;
    this.ops.push((ctx) => {
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      if (filled) {
        ctx.fillStyle = INK;
        ctx.fillRect(x, y, w, h);
      } else ctx.strokeRect(x, y, w, h);
      this.setFont(ctx, size, "900");
      ctx.fillStyle = filled ? "#fff" : INK;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, RECEIPT_WIDTH / 2, y + h / 2 + 2);
    });
    this.y += h;
  }
}

function paymentLabel(model: ReceiptModel) {
  const method = model.payment.method ? ` · ${model.payment.method}` : "";
  if (model.payment.status === "PAID") return `PAID${method}`;
  if (model.payment.status === "PARTIAL") return `PART PAID${method}`;
  return "UNPAID";
}

function layoutBill(p: Painter, model: ReceiptModel, qrText: string) {
  const { restaurant, totals } = model;
  const money = (value: number) => formatReceiptMoney(value, model.currency);
  p.text(restaurant.name.toUpperCase(), { size: 36, weight: "900", align: "center" });
  if (restaurant.address) p.text(restaurant.address, { size: 22, align: "center", color: SOFT });
  if (restaurant.phone) p.text(`Ph: ${restaurant.phone}`, { size: 22, align: "center", color: SOFT });
  if (restaurant.gstin) p.text(`GSTIN: ${restaurant.gstin}`, { size: 22, weight: "700", align: "center" });
  p.gap(6);
  p.text(totals.taxTotal > 0 && restaurant.gstin ? "TAX INVOICE" : "BILL", { size: 28, weight: "900", align: "center" });
  p.rule("dash");

  p.row(`Order ${orderNumbersLabel(model.orderNumbers)}`, model.location, { size: 28, weight: "900" });
  if (model.billNumber) p.row("Bill no", model.billNumber, { size: 24 });
  p.row("Date", formatIstDate(model.issuedAt), { size: 24 });
  p.row("Time", `${formatIstTime(model.issuedAt)} IST`, { size: 24 });
  if (model.captainName) p.row("Captain", model.captainName, { size: 24 });
  if (model.guests) p.row("Guests", String(model.guests), { size: 24 });
  p.rule("dash");

  p.row("ITEM", "AMOUNT", { size: 22, weight: "700", color: SOFT });
  p.gap(2);
  for (const line of model.lines) {
    const nameX = line.isVeg === undefined ? 0 : 30;
    const top = p.y + 5;
    p.vegMark(line.isVeg, MARGIN, top, 20);
    p.text(line.name + (line.variant ? ` (${line.variant})` : ""), { size: 26, weight: "700", x: MARGIN + nameX, maxWidth: CONTENT - nameX });
    p.row(`${line.quantity} × ${money(line.unitPrice)}`, money(line.grossAmount), { size: 25, indent: nameX });
    for (const addon of line.addons) p.text(`+ ${addon.name}${addon.quantity > 1 ? ` × ${addon.quantity}` : ""}`, { size: 21, color: SOFT, x: MARGIN + nameX + 8, maxWidth: CONTENT - nameX - 8 });
    if (line.offerDiscount > 0.004) p.row("Offer discount", `-${money(line.offerDiscount)}`, { size: 22, indent: nameX, color: SOFT });
    p.gap(6);
  }
  p.rule("dash");

  p.row("Items total", money(totals.itemsGross), { size: 26 });
  if (totals.offerDiscount > 0.004) p.row("Menu offer", `-${money(totals.offerDiscount)}`, { size: 26 });
  if (totals.offerDiscount > 0.004) p.row("Subtotal", money(totals.itemsSubtotal), { size: 26, weight: "700" });
  if (totals.couponDiscount > 0.004) p.row(`Coupon${totals.couponCode ? ` ${totals.couponCode}` : ""}`, `-${money(totals.couponDiscount)}`, { size: 26 });
  if (totals.otherDiscount > 0.004) p.row(totals.otherDiscountLabel, `-${money(totals.otherDiscount)}`, { size: 26 });
  if (totals.packagingCharge > 0.004) p.row("Packaging", money(totals.packagingCharge), { size: 26 });
  if (totals.serviceCharge > 0.004) p.row("Service charge", money(totals.serviceCharge), { size: 26 });
  for (const tax of totals.taxLines) p.row(totals.taxInclusive ? `${tax.label} (incl.)` : tax.label, money(tax.amount), { size: 26 });
  if (totals.tip > 0.004) p.row("Tip (voluntary)", money(totals.tip), { size: 26 });
  if (Math.abs(totals.roundOff) >= 0.005) p.row(totals.roundOffLabel, `${totals.roundOff > 0 ? "+" : "-"}${money(Math.abs(totals.roundOff))}`, { size: 26 });
  p.rule("double");
  p.row("TOTAL", money(totals.total), { size: 40, weight: "900" });
  p.gap(10);
  if (model.payment.status !== "PAID" && totals.paid > 0.004) {
    p.row("Paid", money(totals.paid), { size: 26 });
    p.row("Balance due", money(totals.due), { size: 28, weight: "900" });
    p.gap(8);
  }
  p.stamp(paymentLabel(model), model.payment.status === "PAID");
  p.gap(10);
  if (model.orderNote) p.text(`Note: ${model.orderNote}`, { size: 21, color: SOFT, align: "center" });
  p.rule("dash");

  p.gap(4);
  p.qr(qrText, 340);
  p.gap(6);
  p.text("Scan to view & verify this bill", { size: 22, weight: "700", align: "center" });
  p.text(`${orderNumbersLabel(model.orderNumbers)} · ${formatIstDate(model.issuedAt)} · ${formatIstTime(model.issuedAt)} · ${money(totals.total)}`, { size: 20, align: "center", color: SOFT });
  p.gap(10);
  p.text("Thank you! Please visit again.", { size: 26, weight: "700", align: "center" });
  p.text("Powered by TRONX", { size: 18, align: "center", color: SOFT });
  p.gap(18);
}

function itemBlock(p: Painter, line: ReceiptLine, emphasis: boolean) {
  const qtySize = emphasis ? 54 : 34;
  const nameSize = emphasis ? 34 : 27;
  const nameX = 124;
  const top = p.y;
  const qtyText = `${line.quantity}×`;
  p.ops.push((ctx) => {
    ctx.font = `900 ${qtySize}px ${FONT}`;
    ctx.fillStyle = emphasis ? INK : SOFT;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(qtyText, MARGIN, top);
  });
  const vegOffset = line.isVeg === undefined ? 0 : 30;
  p.vegMark(line.isVeg, nameX, top + 8, 20);
  const before = p.y;
  p.text(line.name, { size: nameSize, weight: emphasis ? "900" : "700", x: nameX + vegOffset, maxWidth: RECEIPT_WIDTH - MARGIN - nameX - vegOffset, color: emphasis ? INK : SOFT });
  if (line.variant) p.text(`Size: ${line.variant}`, { size: 24, weight: "700", x: nameX, maxWidth: RECEIPT_WIDTH - MARGIN - nameX });
  for (const addon of line.addons) p.text(`+ ${addon.name}${addon.quantity > 1 ? ` × ${addon.quantity}` : ""}`, { size: 24, x: nameX, maxWidth: RECEIPT_WIDTH - MARGIN - nameX });
  if (line.note) p.note(`NOTE: ${line.note}`, 24, nameX, RECEIPT_WIDTH - MARGIN - nameX);
  p.y = Math.max(p.y, before + qtySize * 1.2);
  p.gap(8);
  const dividerY = p.y;
  p.ops.push((ctx) => {
    ctx.strokeStyle = "#999";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([2, 5]);
    ctx.beginPath();
    ctx.moveTo(MARGIN, dividerY);
    ctx.lineTo(RECEIPT_WIDTH - MARGIN, dividerY);
    ctx.stroke();
    ctx.setLineDash([]);
  });
  p.gap(10);
}

function layoutKot(p: Painter, model: ReceiptModel) {
  p.text(model.restaurant.name.toUpperCase(), { size: 28, weight: "900", align: "center" });
  p.text("KITCHEN ORDER TICKET", { size: 24, weight: "700", align: "center" });
  p.gap(6);
  p.bar(model.location.toUpperCase(), 56, 84);
  p.gap(8);
  p.text(`KOT ${orderNumbersLabel(model.orderNumbers)}`, { size: 44, weight: "900", align: "center" });
  p.gap(2);
  p.row("Date", formatIstDate(model.issuedAt), { size: 25 });
  p.row("Time", `${formatIstTime(model.issuedAt)} IST`, { size: 25, weight: "700" });
  if (model.captainName) p.row("Captain", model.captainName, { size: 25 });
  if (model.guests) p.row("Guests", String(model.guests), { size: 25 });
  if (model.channelLabel) p.row("Via", model.channelLabel, { size: 25 });
  p.rule("solid");

  const fresh = model.lines.filter((line) => line.isNew !== false);
  const running = model.lines.filter((line) => line.isNew === false);
  if (running.length) {
    p.bar("NEW ITEMS", 28, 44);
    p.gap(10);
  }
  for (const line of fresh) itemBlock(p, line, true);
  if (running.length) {
    p.gap(4);
    p.text("ALREADY IN KITCHEN", { size: 24, weight: "900", align: "center", color: SOFT });
    p.rule("dash");
    for (const line of running) itemBlock(p, line, false);
  }
  if (model.orderNote) {
    p.gap(4);
    p.note(`ORDER NOTE: ${model.orderNote}`, 26);
  }
  p.rule("solid");
  const count = fresh.reduce((sum, line) => sum + line.quantity, 0);
  p.text(`TOTAL NEW ITEMS: ${count}`, { size: 30, weight: "900", align: "center" });
  p.text(`Printed ${formatIstDate(model.issuedAt)} ${formatIstTime(model.issuedAt)}`, { size: 20, align: "center", color: SOFT });
  p.text("Powered by TRONX", { size: 18, align: "center", color: SOFT });
  p.gap(18);
}

export type RenderedReceipt = { canvas: HTMLCanvasElement; width: number; height: number };

/** Render at 2× by default so phone screens and saved PNGs stay sharp. */
export function renderReceiptCanvas(model: ReceiptModel, options: { qrText?: string; scale?: number } = {}): RenderedReceipt {
  const scale = options.scale ?? 2;
  const measureCanvas = document.createElement("canvas");
  const measure = measureCanvas.getContext("2d");
  if (!measure) throw new Error("Canvas is not supported on this device.");
  const painter = new Painter(measure);
  if (model.kind === "KOT") layoutKot(painter, model);
  else layoutBill(painter, model, options.qrText ?? "");
  const height = Math.ceil(painter.y + 8);
  const canvas = document.createElement("canvas");
  canvas.width = RECEIPT_WIDTH * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not supported on this device.");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, RECEIPT_WIDTH, height);
  for (const op of painter.ops) op(ctx);
  return { canvas, width: RECEIPT_WIDTH, height };
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = "image/png"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not create the image."))), type);
  });
}
