"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Download, FileText, Loader2, Printer, Share2, X } from "lucide-react";
import UpiPaymentQr from "@/components/shared/UpiPaymentQr";
import { renderReceiptCanvas } from "@/lib/receipt/receipt-canvas";
import { buildReceiptQrText } from "@/lib/receipt/receipt-qr";
import { formatReceiptMoney, orderNumbersLabel, type ReceiptModel } from "@/lib/receipt/receipt-model";
import {
  downloadReceiptPdf,
  downloadReceiptPng,
  fetchReceiptLink,
  printReceiptCanvas,
  shareReceipt,
} from "@/lib/receipt/receipt-actions";
import { isValidUpiId } from "@/lib/upi-payment";

export type ReceiptUpiSettings = {
  enabled: boolean;
  upiId: string;
  payeeName: string;
  staticQrUrl?: string;
};

type Props = {
  model: ReceiptModel;
  /** Endpoint that returns the signed public bill URL (captain or admin). Omit for KOT. */
  linkEndpoint?: string;
  /** Public /bill/[token] page: the page URL itself goes into the QR; no close button. */
  publicUrl?: string;
  /** Restaurant UPI for unpaid bills — shown as a large scannable pay QR under the slip. */
  upiSettings?: ReceiptUpiSettings;
  onClose?: () => void;
};

/**
 * Full-screen digital KOT / bill. One big preview (the exact image that is saved/printed/shared)
 * and four big icon buttons. Generates automatically on open — nothing to configure.
 */
export default function ReceiptSheet({ model, linkEndpoint, publicUrl, upiSettings, onClose }: Props) {
  const pageMode = Boolean(publicUrl);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const linkRef = useRef<string | undefined>(undefined);
  const [src, setSrc] = useState("");
  const [state, setState] = useState<"working" | "ready" | "error">("working");
  const [offline, setOffline] = useState(false);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const isBill = model.kind === "BILL";
  const due = Math.max(0, model.totals.due);
  const unpaid = isBill && model.payment.status !== "PAID" && due > 0.009;
  const hasPayQr =
    unpaid &&
    Boolean(upiSettings?.enabled) &&
    (isValidUpiId(upiSettings?.upiId ?? "") || Boolean(upiSettings?.staticQrUrl));
  const needsUpiSetup = unpaid && Boolean(upiSettings?.enabled) && !hasPayQr;

  useEffect(() => {
    if (pageMode) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [pageMode]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setState("working");
    void (async () => {
      let url: string | undefined = publicUrl;
      if (isBill && linkEndpoint && !publicUrl) {
        const timeout = window.setTimeout(() => controller.abort(), 6000);
        const link = await fetchReceiptLink(linkEndpoint, model.referenceKind, model.referenceId, controller.signal);
        window.clearTimeout(timeout);
        url = link?.url;
        if (!cancelled) setOffline(!url);
      }
      if (cancelled) return;
      try {
        linkRef.current = url;
        const { canvas } = renderReceiptCanvas(model, { qrText: isBill ? buildReceiptQrText(model, url) : undefined });
        canvasRef.current = canvas;
        setSrc(canvas.toDataURL("image/png"));
        setState("ready");
      } catch {
        setState("error");
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [model, linkEndpoint, publicUrl, isBill]);

  useEffect(() => {
    if (!onClose) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function run(label: string, action: (canvas: HTMLCanvasElement) => Promise<string | void>) {
    const canvas = canvasRef.current;
    if (!canvas || busy) return;
    setBusy(true);
    try {
      const done = await action(canvas);
      setToast(done || `${label} ✓`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const totals = model.totals;
  const paid = model.payment.status === "PAID";
  const title = isBill ? "BILL" : "KOT";
  const disabled = state !== "ready" || busy;
  const buttonBase =
    "flex min-h-[4.25rem] flex-col items-center justify-center gap-1 rounded-2xl text-sm font-black disabled:opacity-40 active:scale-95 touch-manipulation";

  return (
    <div
      role={pageMode ? undefined : "dialog"}
      aria-modal={pageMode ? undefined : true}
      aria-label={`${title} ${orderNumbersLabel(model.orderNumbers)}`}
      className={`${pageMode ? "min-h-dvh" : "fixed inset-0 z-[100] h-dvh max-h-dvh"} flex flex-col bg-neutral-100 text-neutral-950`}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-neutral-200 bg-white px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-neutral-900 text-white active:scale-95 touch-manipulation"
          >
            <X className="h-8 w-8" />
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="text-2xl font-black leading-none">
            {title} {orderNumbersLabel(model.orderNumbers)}
          </p>
          <p className="mt-1 truncate text-base font-bold text-neutral-600">{model.location}</p>
        </div>
        {isBill ? (
          <div className="text-right">
            <p className="text-3xl font-black tabular-nums leading-none">{formatReceiptMoney(totals.total, model.currency)}</p>
            <p
              className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-sm font-black ${
                paid ? "bg-emerald-600 text-white" : "bg-amber-400 text-neutral-950"
              }`}
            >
              {paid ? <CheckCircle2 className="h-4 w-4" /> : null}
              {paid ? "PAID" : totals.paid > 0 ? `DUE ${formatReceiptMoney(totals.due, model.currency)}` : "TO PAY"}
            </p>
          </div>
        ) : null}
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4">
        {state === "working" ? (
          <div className="flex h-64 flex-col items-center justify-center gap-3 text-neutral-600">
            <Loader2 className="h-12 w-12 animate-spin" />
            <p className="text-lg font-black">Getting ready…</p>
          </div>
        ) : null}
        {state === "error" ? (
          <p className="mx-auto max-w-sm rounded-2xl bg-rose-100 p-4 text-center text-lg font-black text-rose-800">
            Could not make the slip. Close and try again.
          </p>
        ) : null}
        {state === "ready" && src ? (
          // eslint-disable-next-line @next/next/no-img-element -- generated data URL of the receipt canvas
          <img
            src={src}
            alt={`${title} ${orderNumbersLabel(model.orderNumbers)} for ${model.location}`}
            className="mx-auto w-full max-w-[26rem] rounded-lg bg-white shadow-xl"
          />
        ) : null}
        {state === "ready" && isBill && offline ? (
          <p className="mx-auto mt-3 max-w-sm rounded-xl bg-amber-100 px-3 py-2 text-center text-sm font-bold text-amber-900">
            No internet — QR holds the bill details. Link QR will work when online.
          </p>
        ) : null}

        {hasPayQr && upiSettings ? (
          <div id="receipt-pay-qr" className="mx-auto mt-4 max-w-[26rem]">
            <UpiPaymentQr
              upiId={upiSettings.upiId}
              payeeName={upiSettings.payeeName}
              staticQrUrl={upiSettings.staticQrUrl}
              amount={due}
              orderNumber={model.billNumber ?? orderNumbersLabel(model.orderNumbers)}
            />
          </div>
        ) : null}
        {needsUpiSetup ? (
          <p className="mx-auto mt-4 max-w-[26rem] rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-center text-base font-bold text-amber-950">
            Set UPI ID in settings so captains can show a payment QR.
          </p>
        ) : null}
      </main>

      <div className="relative shrink-0 border-t border-neutral-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {toast ? (
          <p
            role="status"
            className="absolute -top-12 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-neutral-900 px-4 py-2 text-base font-black text-white shadow-lg"
          >
            {toast}
          </p>
        ) : null}
        <div className="mx-auto grid max-w-md grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            type="button"
            disabled={disabled}
            onClick={() => void run("Saved", (canvas) => downloadReceiptPng(canvas, model))}
            className={`${buttonBase} bg-blue-700 text-white`}
          >
            <Download className="h-8 w-8" /> Save
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => void run("PDF saved", (canvas) => downloadReceiptPdf(canvas, model))}
            className={`${buttonBase} bg-neutral-800 text-white`}
          >
            <FileText className="h-8 w-8" /> PDF
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void run("Shared", async (canvas) => {
                const outcome = await shareReceipt(canvas, model, linkRef.current);
                if (outcome === "cancelled") return "Cancelled";
                if (outcome === "whatsapp") return "Opening WhatsApp";
              })
            }
            className={`${buttonBase} bg-emerald-600 text-white`}
          >
            <Share2 className="h-8 w-8" /> Share
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void run("Printing", async (canvas) => {
                printReceiptCanvas(canvas);
              })
            }
            className={`${buttonBase} border-2 border-neutral-900 bg-white text-neutral-900`}
          >
            <Printer className="h-8 w-8" /> Print
          </button>
        </div>
        <p className="mx-auto mt-2 max-w-md text-center text-xs font-semibold text-neutral-500">
          Phone tip: use Share or Save if Print is blocked by the browser.
        </p>
      </div>
    </div>
  );
}
