import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import PublicReceiptView from "@/components/receipt/PublicReceiptView";
import { resolvePublicOrigin } from "@/lib/receipt/receipt-origin";
import { resolvePublicReceipt } from "@/lib/services/receipt.service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your bill",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

/**
 * Public, unguessable bill page. The token is an HMAC-signed, expiring pointer to exactly
 * one order / one table bill; everything else about the restaurant stays private.
 */
export default async function PublicBillPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const receipt = await resolvePublicReceipt(token);
  if (!receipt) notFound();
  const origin = resolvePublicOrigin({ headers: await headers() });
  return (
    <PublicReceiptView
      model={receipt.model}
      superseded={receipt.superseded}
      url={`${origin}/bill/${token}`}
      upiSettings={receipt.upiSettings}
    />
  );
}
