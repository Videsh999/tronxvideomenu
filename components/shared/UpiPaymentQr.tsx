"use client";

import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import Image from "next/image";
import { Copy, ExternalLink } from "lucide-react";
import { buildUpiPaymentUri, isValidUpiId } from "@/lib/upi-payment";

export default function UpiPaymentQr({
  upiId,
  payeeName,
  amount,
  orderNumber,
  compact = false,
  staticQrUrl,
  emptyMessage,
}: {
  upiId: string;
  payeeName: string;
  amount: number;
  orderNumber: string | number;
  compact?: boolean;
  staticQrUrl?: string;
  /** Shown when UPI is expected but not configured (never invent a VPA). */
  emptyMessage?: string;
}) {
  const [src, setSrc] = useState("");
  const [copied, setCopied] = useState(false);
  const validUpi = isValidUpiId(upiId);
  const uri = useMemo(() => {
    if (!validUpi || amount <= 0) return "";
    return buildUpiPaymentUri({ upiId, payeeName, amount, orderNumber });
  }, [amount, orderNumber, payeeName, upiId, validUpi]);

  useEffect(() => {
    let active = true;
    if (!uri) {
      setSrc("");
      return;
    }
    const width = compact ? 280 : 420;
    void QRCode.toDataURL(uri, { width, margin: 2, errorCorrectionLevel: "M" })
      .then((value) => {
        if (active) setSrc(value);
      })
      .catch(() => {
        if (active) setSrc("");
      });
    return () => {
      active = false;
    };
  }, [compact, uri]);

  if (!uri && !staticQrUrl) {
    if (!emptyMessage) return null;
    return (
      <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-center text-amber-950">
        <p className="text-base font-black">{emptyMessage}</p>
      </section>
    );
  }

  const size = compact ? 220 : 280;

  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-4 text-center text-neutral-900">
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-neutral-500">Scan and pay via UPI</p>
      <p className="mt-1 text-2xl font-black tabular-nums sm:text-3xl">₹{amount.toFixed(2)}</p>
      <p className="text-sm font-semibold text-neutral-600">
        Order #{orderNumber} · {payeeName}
      </p>
      {src ? (
        <Image
          src={src}
          alt={`UPI payment QR for order ${orderNumber}`}
          width={size}
          height={size}
          unoptimized
          className="mx-auto mt-3 h-auto w-[min(100%,18rem)] max-w-full"
        />
      ) : staticQrUrl ? (
        <Image
          src={staticQrUrl}
          alt="Static merchant UPI QR"
          width={size}
          height={size}
          unoptimized
          className="mx-auto mt-3 h-auto w-[min(100%,18rem)] max-w-full"
        />
      ) : (
        <div className="mx-auto mt-3 h-56 w-56 animate-pulse rounded-xl bg-neutral-100" />
      )}
      {validUpi ? <p className="mt-2 break-all font-mono text-xs text-neutral-600">{upiId}</p> : null}
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        {uri ? (
          <a
            href={uri}
            className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-neutral-900 px-4 text-sm font-bold text-white"
          >
            <ExternalLink className="h-4 w-4" /> Open UPI app
          </a>
        ) : (
          <span className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
            STATIC MERCHANT QR · amount not locked
          </span>
        )}
        {validUpi ? (
          <button
            type="button"
            onClick={() =>
              void navigator.clipboard.writeText(upiId).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              })
            }
            className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-neutral-300 px-4 text-sm font-semibold"
          >
            <Copy className="h-4 w-4" /> {copied ? "Copied" : "Copy UPI ID"}
          </button>
        ) : null}
      </div>
      <p className="mt-3 text-[11px] text-amber-700">
        Payment is marked paid only after restaurant staff verifies it.
        {!uri ? " Static QR payments do not lock the amount." : ""}
      </p>
    </section>
  );
}
