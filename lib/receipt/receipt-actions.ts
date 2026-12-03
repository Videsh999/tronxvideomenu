/** Browser-only helpers: download / share / print the rendered receipt canvas. */
import { canvasToBlob, RECEIPT_WIDTH } from "@/lib/receipt/receipt-canvas";
import { receiptShareText, type ReceiptModel } from "@/lib/receipt/receipt-model";

export type ReceiptLinkResult = { url: string; token: string } | null;

/** Ask the server for the signed public link. Returns null when offline / not allowed (QR falls back to text). */
export async function fetchReceiptLink(endpoint: string, kind: "order" | "bill", id: string, signal?: AbortSignal): Promise<ReceiptLinkResult> {
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, id }),
      signal,
    });
    const json = (await response.json()) as { success: boolean; data?: { url: string; token: string } };
    if (!response.ok || !json.success || !json.data?.url) return null;
    return json.data;
  } catch {
    return null;
  }
}

export function receiptFileBase(model: ReceiptModel): string {
  const slug = (model.restaurant.slug || model.restaurant.name).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "restaurant";
  const ref = model.billNumber ?? String(model.orderNumbers[0] ?? "order");
  return `${slug}-${model.kind === "BILL" ? "bill" : "kot"}-${ref}`.replace(/[^a-z0-9._-]+/gi, "-");
}

function isIosLike() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

async function triggerDownload(blob: Blob, filename: string, mime: string) {
  // iOS Safari often ignores <a download>. Prefer the native share sheet so captains can Save Image.
  if (isIosLike() && typeof navigator !== "undefined" && typeof navigator.share === "function") {
    const file = new File([blob], filename, { type: mime });
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
    try {
      if (!nav.canShare || nav.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return "shared";
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return "downloaded";
}

export async function downloadReceiptPng(canvas: HTMLCanvasElement, model: ReceiptModel) {
  const outcome = await triggerDownload(await canvasToBlob(canvas, "image/png"), `${receiptFileBase(model)}.png`, "image/png");
  if (outcome === "cancelled") throw new Error("Save cancelled");
  if (outcome === "shared") return "Shared — tap Save Image";
}

/** One continuous 80 mm-wide page — the same pixels as the screen. */
export async function downloadReceiptPdf(canvas: HTMLCanvasElement, model: ReceiptModel) {
  const { jsPDF } = await import("jspdf");
  const widthMm = 80;
  const heightMm = Math.max(40, (canvas.height / canvas.width) * widthMm);
  const doc = new jsPDF({ unit: "mm", format: [widthMm, heightMm], orientation: heightMm > widthMm ? "portrait" : "landscape" });
  doc.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, widthMm, heightMm, undefined, "FAST");
  const outcome = await triggerDownload(doc.output("blob"), `${receiptFileBase(model)}.pdf`, "application/pdf");
  if (outcome === "cancelled") throw new Error("Save cancelled");
  if (outcome === "shared") return "Shared — save the PDF";
}

export type ShareOutcome = "shared" | "whatsapp" | "cancelled";

/** Native share sheet with the PNG when supported (WhatsApp appears there); wa.me text link otherwise. */
export async function shareReceipt(canvas: HTMLCanvasElement, model: ReceiptModel, url?: string): Promise<ShareOutcome> {
  const text = receiptShareText(model, url);
  const blob = await canvasToBlob(canvas, "image/png");
  const file = new File([blob], `${receiptFileBase(model)}.png`, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  try {
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], text, title: `${model.restaurant.name} ${model.kind === "BILL" ? "bill" : "KOT"}` });
      return "shared";
    }
    if (nav.share) {
      await nav.share({ text, title: model.restaurant.name, url });
      return "shared";
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  return "whatsapp";
}

/** Print the receipt image on the current page (popup/iframe printing is unreliable on phones). */
export function printReceiptCanvas(canvas: HTMLCanvasElement) {
  document.getElementById("tronx-receipt-print-root")?.remove();
  document.getElementById("tronx-receipt-print-style")?.remove();
  const style = document.createElement("style");
  style.id = "tronx-receipt-print-style";
  // Keep the print root in the layout (visually off-screen) so WebKit still paints it for print.
  style.textContent = `#tronx-receipt-print-root{position:fixed;left:-10000px;top:0;width:80mm;background:#fff;z-index:-1}@page{margin:0;size:80mm auto}@media print{html,body{margin:0!important;padding:0!important;background:#fff!important;height:auto!important}body>*:not(#tronx-receipt-print-root){display:none!important;visibility:hidden!important}#tronx-receipt-print-root{position:static!important;left:auto!important;top:auto!important;display:block!important;visibility:visible!important;width:80mm;max-width:100%;z-index:auto!important}#tronx-receipt-print-root img{display:block;width:80mm;max-width:100%;height:auto}}`;
  const root = document.createElement("div");
  root.id = "tronx-receipt-print-root";
  const image = new Image();
  image.alt = "Receipt";
  image.width = RECEIPT_WIDTH;
  image.src = canvas.toDataURL("image/png");
  root.appendChild(image);
  document.head.appendChild(style);
  document.body.appendChild(root);
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.removeEventListener("afterprint", cleanup);
    root.remove();
    style.remove();
  };
  window.addEventListener("afterprint", cleanup, { once: true });
  const go = () => window.setTimeout(() => window.print(), 120);
  if (image.complete) go();
  else image.addEventListener("load", go, { once: true });
  window.setTimeout(cleanup, 60_000);
}
