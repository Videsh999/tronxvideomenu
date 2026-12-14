"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Armchair, ChevronDown, Clock, Gift, MapPin, Phone } from "lucide-react";
import type { MenuOffer, Restaurant } from "@/types";
import SmartImage from "@/components/shared/SmartImage";
import { useI18n } from "./I18nProvider";
import { isMenuOfferLive } from "@/lib/offers/menu-offer";
import {
  WEEK_DAYS,
  WEEKDAY_LABELS,
  formatDayHours,
  hasWeeklyHours,
  mapsSearchUrl,
  normalizeWeeklyHours,
  weekdayForDate,
} from "@/lib/opening-hours";

type RestaurantHeroProps = {
  restaurant: Restaurant;
  tableNumber?: number | null;
  locationType?: "TABLE" | "ROOM";
  activeOffer?: MenuOffer | null;
  extraActions?: ReactNode;
};

export const heroPill = "inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 bg-black/30 px-3.5 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-black/45";

export function directionsUrl(restaurant: Restaurant) {
  return restaurant.address?.trim()
    ? mapsSearchUrl(restaurant.name, restaurant.address)
    : null;
}

export default function RestaurantHero({ restaurant, tableNumber, locationType = "TABLE", activeOffer, extraActions }: RestaurantHeroProps) {
  const { t, tc } = useI18n();
  const [hoursOpen, setHoursOpen] = useState(false);
  const [playCoverVideo, setPlayCoverVideo] = useState(false);
  const hoursRef = useRef<HTMLDivElement>(null);
  const directions = directionsUrl(restaurant);
  const about = restaurant.description?.trim();
  const tagline = restaurant.tagline?.trim();
  const weekly = hasWeeklyHours(restaurant.weeklyHours) ? normalizeWeeklyHours(restaurant.weeklyHours) : null;
  const today = weekdayForDate();
  const liveOffer = activeOffer && isMenuOfferLive(activeOffer) ? activeOffer : null;
  const offerHeadline =
    liveOffer?.presentation.bannerHeadline?.trim() ||
    (liveOffer ? `${liveOffer.name} — ${liveOffer.percentOff}% off` : null);
  const offerSubtext =
    liveOffer?.presentation.bannerSubtext?.trim() ||
    liveOffer?.description?.trim() ||
    null;

  useEffect(() => {
    if (!restaurant.coverVideo) return;
    const start = () => setPlayCoverVideo(true);
    const idle = "requestIdleCallback" in window ? window.requestIdleCallback(start, { timeout: 1500 }) : undefined;
    const timer = window.setTimeout(start, 700);
    return () => {
      if (idle !== undefined) window.cancelIdleCallback(idle);
      window.clearTimeout(timer);
    };
  }, [restaurant.coverVideo]);

  useEffect(() => {
    if (!hoursOpen) return;
    const close = (event: PointerEvent) => {
      if (hoursRef.current && !hoursRef.current.contains(event.target as Node)) setHoursOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [hoursOpen]);

  return (
    <section aria-label={restaurant.name} className="mx-auto max-w-7xl px-3 pt-3 sm:px-6 sm:pt-5 lg:px-8">
      <div className="relative isolate rounded-[1.75rem] bg-neutral-900 text-white shadow-[0_24px_60px_-30px_rgba(0,0,0,0.55)]">
        <div className="absolute inset-0 -z-10 overflow-hidden rounded-[1.75rem]">
          {restaurant.coverUrl || restaurant.coverImage ? (
            <SmartImage src={(restaurant.coverUrl || restaurant.coverImage)!} alt="" sizes="(max-width: 1280px) 100vw, 1280px" priority className="object-cover" />
          ) : null}
          {playCoverVideo && restaurant.coverVideo ? (
            <video
              src={restaurant.coverVideo}
              poster={restaurant.coverUrl || restaurant.coverImage}
              autoPlay
              muted
              loop
              playsInline
              preload="none"
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : null}
          {restaurant.coverUrl || restaurant.coverImage || restaurant.coverVideo ? null : (
            <div className="absolute inset-0 bg-linear-to-br from-[var(--restaurant-primary)] via-[var(--restaurant-secondary)] to-black" />
          )}
          <div className="absolute inset-0 bg-linear-to-t from-black/85 via-black/35 to-black/10" />
        </div>

        <div className="flex min-h-[15rem] flex-col justify-end p-5 sm:min-h-[20rem] sm:p-8 lg:min-h-[23rem] lg:p-10">
          <div className="flex animate-fade-up items-end gap-4">
            <div className="relative hidden h-20 w-20 shrink-0 overflow-hidden rounded-2xl border-2 border-white/80 bg-white shadow-xl sm:block lg:h-24 lg:w-24">
              {restaurant.logoUrl ? (
                <SmartImage src={restaurant.logoUrl} alt={`${restaurant.name} logo`} sizes="96px" className="object-cover" />
              ) : (
                <span className="grid h-full w-full place-items-center text-3xl font-bold text-[var(--restaurant-primary)]">{restaurant.name.charAt(0)}</span>
              )}
            </div>
            <div className="min-w-0">
              <h1 translate="no" className="font-condensed text-5xl uppercase sm:text-6xl lg:text-7xl">{restaurant.name}</h1>
              {tagline && tagline !== about ? (
                <p className="mt-2 max-w-2xl text-sm font-medium text-white/70">{tc(tagline)}</p>
              ) : null}
              <p className="mt-2 max-w-2xl text-sm text-white/85 sm:text-base">
                {tc(about || tagline) || t("digitalMenu")}
              </p>
              {offerHeadline ? (
                <div className="mt-4 max-w-xl animate-fade-up rounded-2xl border border-white/25 bg-black/35 px-4 py-3 backdrop-blur-md">
                  <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-amber-200">
                    <Gift className="h-3.5 w-3.5" />
                    Special offer
                  </p>
                  <p className="mt-1 font-condensed text-2xl uppercase leading-tight text-white sm:text-3xl">
                    {offerHeadline}
                  </p>
                  {offerSubtext ? (
                    <p className="mt-1 text-sm text-white/75">{offerSubtext}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            <div ref={hoursRef} className="relative">
              <button
                type="button"
                onClick={() => setHoursOpen((open) => !open)}
                disabled={!weekly && !restaurant.openingHours}
                aria-expanded={hoursOpen}
                className={`${heroPill} disabled:cursor-default disabled:hover:bg-black/30`}
              >
                <span className={`h-2 w-2 rounded-full ${restaurant.isOpen ? "bg-emerald-400" : "bg-rose-400"}`} />
                {restaurant.isOpen ? t("openNow") : t("closed")}
                {weekly || restaurant.openingHours ? <ChevronDown className={`h-3.5 w-3.5 transition-transform ${hoursOpen ? "rotate-180" : ""}`} /> : null}
              </button>
              {hoursOpen && (weekly || restaurant.openingHours) ? (
                <div role="dialog" aria-label={t("openingHours")} className="absolute left-0 top-[calc(100%+0.5rem)] z-30 w-72 animate-scale-in rounded-2xl bg-white p-4 text-neutral-900 shadow-2xl">
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-neutral-400">{t("openingHours")}</p>
                  {weekly ? (
                    <ul className="mt-2 space-y-1.5">
                      {WEEK_DAYS.map((day) => (
                        <li key={day} className={`flex items-center justify-between gap-3 text-sm ${day === today ? "font-bold" : "text-neutral-700"}`}>
                          <span>{WEEKDAY_LABELS[day]}{day === today ? " · Today" : ""}</span>
                          <span className="tabular-nums">{formatDayHours(weekly[day])}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 flex items-center gap-2 text-sm font-semibold"><Clock className="h-4 w-4 text-neutral-500" />{restaurant.openingHours}</p>
                  )}
                  <p className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${restaurant.isOpen ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${restaurant.isOpen ? "bg-emerald-500" : "bg-rose-500"}`} />
                    {restaurant.isOpen ? t("openNow") : t("closed")}
                  </p>
                </div>
              ) : null}
            </div>
            {tableNumber ? <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-bold text-neutral-900"><Armchair className="h-3.5 w-3.5" />{locationType === "ROOM" ? `Room ${tableNumber}` : t("table", { number: tableNumber })}</span> : null}
            {restaurant.phone ? <a href={`tel:${restaurant.phone.replace(/\s+/g, "")}`} className={heroPill}><Phone className="h-3.5 w-3.5" />{t("call")}</a> : null}
            {directions ? <a href={directions} target="_blank" rel="noopener noreferrer" className={`${heroPill} max-w-full`}><MapPin className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{restaurant.address}</span></a> : null}
            {extraActions}
          </div>
        </div>
      </div>
    </section>
  );
}
