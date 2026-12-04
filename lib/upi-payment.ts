export type UpiPaymentDetails = {
  upiId: string;
  payeeName: string;
  amount: number;
  orderNumber: string | number;
};

/** Display settings for captain / guest / admin / public bill UPI QR surfaces. */
export type RestaurantUpiSettings = {
  enabled: boolean;
  upiId: string;
  payeeName: string;
  staticQrUrl?: string;
};

export function isValidUpiId(value: string) {
  return /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,64}$/.test(value.trim());
}

/** Bundled merchant artwork supplied for Triparna Kitchen; dynamic provider QR remains preferred. */
export function resolveStaticMerchantQrUrl(restaurantName: string, configuredUrl?: string) {
  if (configuredUrl) return configuredUrl;
  return restaurantName.toLowerCase().includes("triparna") ? "/upi/triparna-kitchen-static.png" : undefined;
}

/**
 * Single source for restaurant UPI display. Never invents a VPA — only uses billing.upiId
 * when valid, plus optional static merchant QR from settings / known restaurant artwork.
 */
export function buildRestaurantUpiSettings(restaurant: {
  name: string;
  billing?: {
    upiEnabled?: boolean;
    upiId?: string;
    upiPayeeName?: string;
    upiStaticQrUrl?: string;
  };
}): RestaurantUpiSettings {
  const billing = restaurant.billing;
  const configuredId = (billing?.upiId ?? "").trim();
  const upiId = isValidUpiId(configuredId) ? configuredId : "";
  const staticQrUrl = resolveStaticMerchantQrUrl(restaurant.name, billing?.upiStaticQrUrl);
  const enabled = billing?.upiEnabled === true || Boolean(staticQrUrl);
  return {
    enabled,
    upiId,
    payeeName: (billing?.upiPayeeName || restaurant.name).trim() || restaurant.name,
    staticQrUrl,
  };
}

export function buildUpiPaymentUri(details: UpiPaymentDetails) {
  if (!isValidUpiId(details.upiId)) throw new Error("A valid UPI ID is required.");
  if (!Number.isFinite(details.amount) || details.amount <= 0) throw new Error("Payment amount must be greater than zero.");
  const params = new URLSearchParams({
    pa: details.upiId.trim(),
    pn: details.payeeName.trim() || "Restaurant",
    am: details.amount.toFixed(2),
    cu: "INR",
    tn: `Order #${details.orderNumber}`,
    tr: `TRONX-${details.orderNumber}`.slice(0, 35),
  });
  return `upi://pay?${params.toString()}`;
}
