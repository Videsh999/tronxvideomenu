import { redirect, notFound } from "next/navigation";
import { requireCaptain } from "@/lib/auth-server";
import { resolveStaticMerchantQrUrl } from "@/lib/upi-payment";
import { tableRepository } from "@/lib/repositories/table.repository";
import { orderService } from "@/lib/services/order.service";
import CaptainTableService from "@/components/captain/CaptainTableService";
import RememberCaptainScreen from "@/components/captain/RememberCaptainScreen";
import { locationName } from "@/lib/service-location";
import { tableSessionService } from "@/lib/services/table-session.service";
import { resolveCaptainPermissions } from "@/lib/captain-permissions";
import { toReceiptRestaurant } from "@/lib/receipt/receipt-model";

export const dynamic = "force-dynamic";

export default async function CaptainTableWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; tableId: string }>;
  searchParams: Promise<{ bill?: string | string[]; tip?: string | string[] }>;
}) {
  const { slug, tableId } = await params;
  const query = await searchParams;
  const openBill = (Array.isArray(query.bill) ? query.bill[0] : query.bill) === "1";
  const tipRaw = Array.isArray(query.tip) ? query.tip[0] : query.tip;
  const tipPercent = tipRaw && Number.isFinite(Number(tipRaw)) ? Math.min(100, Math.max(0, Number(tipRaw))) : undefined;
  const { captain, restaurant, error } = await requireCaptain("ORDER_MANAGEMENT");
  if (error || !captain || !restaurant) redirect(`/captain/${slug}`);
  if (restaurant.slug !== slug) redirect(`/captain/${restaurant.slug}/tables/${tableId}`);

  if (!(captain.assignedTableIds ?? []).includes(tableId)) redirect(`/captain/${slug}/tables`);

  let [table, overview, tableOrders] = await Promise.all([
    tableRepository.findByRestaurantAndId(captain.restaurantId, tableId),
    tableSessionService.overview(captain.restaurantId, tableId),
    orderService.listOpenForTable(captain.restaurantId, tableId),
  ]);
  if (!table) notFound();
  if (!overview.session && tableOrders.some((order) => !["COMPLETED", "CANCELLED", "REJECTED", "REFUNDED"].includes(order.status))) {
    await tableSessionService.ensureActive({ restaurant, table, openedBy: { role: "CAPTAIN", id: captain.id, name: captain.name, email: captain.email } });
    overview = await tableSessionService.overview(captain.restaurantId, table.id);
  }
  const ordersById = new Map([...overview.orders, ...tableOrders].map((order) => [order.id, order]));
  const orders = [...ordersById.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const isTriparna = restaurant.name.toLowerCase().includes("triparna");
  const running = orders.reduce((sum, order) => sum + order.total, 0);
  return (
    <>
    <RememberCaptainScreen path={`/captain/${slug}/tables/${table.id}`} snap={{ kind: "title", title: locationName(table), detail: orders.length ? `₹${running.toFixed(2)} on the table` : "Ready for an order" }} />
    <CaptainTableService
      slug={slug}
      restaurantName={restaurant.name}
      currency={restaurant.currency ?? restaurant.billing?.currency ?? "INR"}
      upiSettings={{
        enabled: restaurant.billing?.upiEnabled === true || isTriparna,
        upiId: restaurant.billing?.upiId || (isTriparna ? "9133110805@okbizaxis" : ""),
        payeeName: restaurant.billing?.upiPayeeName || restaurant.name,
        staticQrUrl: resolveStaticMerchantQrUrl(restaurant.name, restaurant.billing?.upiStaticQrUrl),
      }}
      table={table}
      initialOrders={orders}
      initialSession={overview.session}
      initialBill={overview.bill}
      openBillOnLoad={openBill}
      initialTipPercent={tipPercent}
      receiptRestaurant={toReceiptRestaurant(restaurant)}
      captainName={captain.name}
      canViewBill={resolveCaptainPermissions(captain).viewBill}
    />
    </>
  );
}
