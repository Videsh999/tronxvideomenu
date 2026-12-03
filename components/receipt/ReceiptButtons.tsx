"use client";

import { useState } from "react";
import { ChefHat, Loader2, Receipt } from "lucide-react";
import type { MasterBill, OrderSummary } from "@/types";
import ReceiptSheet, { type ReceiptUpiSettings } from "@/components/receipt/ReceiptSheet";
import { buildBillReceipt, buildKotReceipt, type ReceiptModel, type ReceiptRestaurant } from "@/lib/receipt/receipt-model";

export type BillRequestResult = { bill?: MasterBill | null; orders?: OrderSummary[] } | null | void;

type Props = {
  restaurant: ReceiptRestaurant;
  orders: OrderSummary[];
  bill?: MasterBill | null;
  currency?: string;
  captainName?: string;
  /** Captain: "/api/captain/receipts/link". Admin: "/api/admin/receipts/link". */
  linkEndpoint: string;
  /** Large stacked buttons for the captain table screen, compact for lists. */
  size?: "large" | "compact";
  showKot?: boolean;
  showBill?: boolean;
  /** Called before the bill opens so the host can issue / refresh the bill automatically. */
  onRequestBill?: () => Promise<BillRequestResult>;
  /** Hide KOT when the order is not kitchen-eligible yet. */
  kotDisabled?: boolean;
  billDisabled?: boolean;
  /** Unpaid bills show a large UPI pay QR under the slip when configured. */
  upiSettings?: ReceiptUpiSettings;
};

/** Two big, icon-first buttons: KOT (kitchen slip) and Bill (customer bill + QR). */
export default function ReceiptButtons({ restaurant, orders, bill, currency, captainName, linkEndpoint, size = "compact", showKot = true, showBill = true, onRequestBill, kotDisabled, billDisabled, upiSettings }: Props) {
  const [model, setModel] = useState<ReceiptModel | null>(null);
  const [working, setWorking] = useState<"KOT" | "BILL" | null>(null);
  const [error, setError] = useState("");

  async function open(kind: "KOT" | "BILL") {
    setError("");
    setWorking(kind);
    try {
      if (kind === "KOT") {
        setModel(buildKotReceipt({ orders, restaurant, captainName }));
        return;
      }
      let useBill = bill ?? null;
      let useOrders = orders;
      if (onRequestBill) {
        const result = await onRequestBill();
        if (result) {
          if (result.bill !== undefined) useBill = result.bill;
          if (result.orders) useOrders = result.orders;
        }
      }
      if (useBill?.id === "local-bill") useBill = null;
      if (!useBill && useOrders.length > 1) throw new Error("Bill is not ready yet. Please try again.");
      setModel(buildBillReceipt({ orders: useOrders, restaurant, bill: useBill, currency, captainName }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open. Try again.");
    } finally {
      setWorking(null);
    }
  }

  const large = size === "large";
  const base = large
    ? "flex min-h-[4.5rem] flex-1 items-center justify-center gap-3 rounded-2xl text-2xl font-black active:scale-95 disabled:opacity-40"
    : "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 text-base font-black active:scale-95 disabled:opacity-40";
  const icon = large ? "h-9 w-9" : "h-6 w-6";

  return (
    <>
      <div className={large ? "flex gap-3" : "flex flex-wrap gap-2"}>
        {showKot ? (
          <button type="button" disabled={Boolean(working) || kotDisabled || !orders.length} onClick={() => void open("KOT")} className={`${base} bg-amber-400 text-neutral-950`} aria-label="Kitchen ticket">
            {working === "KOT" ? <Loader2 className={`${icon} animate-spin`} /> : <ChefHat className={icon} />} KOT
          </button>
        ) : null}
        {showBill ? (
          <button type="button" disabled={Boolean(working) || billDisabled || !orders.length} onClick={() => void open("BILL")} className={`${base} bg-emerald-600 text-white`} aria-label="Customer bill">
            {working === "BILL" ? <Loader2 className={`${icon} animate-spin`} /> : <Receipt className={icon} />} BILL
          </button>
        ) : null}
      </div>
      {error ? <p role="alert" className="mt-2 rounded-xl bg-rose-100 px-3 py-2 text-base font-bold text-rose-800">{error}</p> : null}
      {model ? (
        <ReceiptSheet
          model={model}
          linkEndpoint={model.kind === "BILL" ? linkEndpoint : undefined}
          upiSettings={model.kind === "BILL" ? upiSettings : undefined}
          onClose={() => setModel(null)}
        />
      ) : null}
    </>
  );
}
