"use client";

import ReceiptSheet from "@/components/receipt/ReceiptSheet";
import type { ReceiptModel } from "@/lib/receipt/receipt-model";

export default function PublicReceiptView({ model, url, superseded }: { model: ReceiptModel; url: string; superseded: boolean }) {
  return (
    <>
      {superseded ? (
        <p className="bg-amber-100 px-4 py-3 text-center text-base font-black text-amber-900">This bill was updated. Ask the restaurant for the latest copy.</p>
      ) : null}
      <ReceiptSheet model={model} publicUrl={url} />
    </>
  );
}
