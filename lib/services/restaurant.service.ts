import { unstable_cache } from "next/cache";
import { cache } from "react";
import { invalidateRestaurantMenus } from "@/lib/cache/restaurant-menu";
import { restaurantRepository } from "@/lib/repositories/restaurant.repository";
import { categoryRepository } from "@/lib/repositories/category.repository";
import { dishRepository } from "@/lib/repositories/dish.repository";
import { addonRepository } from "@/lib/repositories/addon.repository";
import type { Restaurant, RestaurantMenu } from "@/types";
import type {
  CreateRestaurantInput,
  UpdateRestaurantInput,
} from "@/lib/validations";
import { toCustomerDish } from "@/lib/customer-dish-data";
import { normalizeRestaurant } from "@/lib/restaurant-normalize";
import type { RestaurantDeleteResult } from "@/lib/repositories/types";
import { mediaRepository } from "@/lib/repositories/media.repository";
import cloudinary from "@/lib/cloudinary";
import type { RestaurantWifiConfiguration } from "@/types";
import { encryptWifiPassword, decryptWifiPassword } from "@/lib/security/wifi-crypto";
import { getWifiCustomerDetails, resolveWifiConfigurationUpdate } from "@/lib/wifi-configuration";
import { menuOfferRepository } from "@/lib/repositories/menu-offer.repository";
import { stampDishesWithOffer } from "@/lib/offers/menu-offer";
import { hasRestaurantFeature } from "@/lib/features";
import { applyTwentyFourRootPhotos } from "@/lib/menus/24-root-photos";

export type RestaurantWifiAdminView = {
  ssid: string;
  security: RestaurantWifiConfiguration["security"];
  passwordConfigured: boolean;
};

export type RestaurantWifiCustomerView = {
  ssid: string;
  security: RestaurantWifiConfiguration["security"];
  password?: string;
};

function toWifiAdminView(wifi?: RestaurantWifiConfiguration): RestaurantWifiAdminView {
  return {
    ssid: wifi?.ssid ?? "",
    security: wifi?.security ?? "WPA2",
    passwordConfigured: Boolean(wifi?.passwordCiphertext && wifi.passwordIv && wifi.passwordAuthTag),
  };
}

// Per-request dedupe: layout + page + nested components share one DB read.
const getRestaurantByIdCached = cache(async (id: string) => {
  const restaurant = await restaurantRepository.findById(id);
  return restaurant ? normalizeRestaurant(restaurant) : null;
});

const getRestaurantBySlugCached = cache(async (slug: string) => {
  const restaurant = await restaurantRepository.findBySlug(slug);
  return restaurant ? normalizeRestaurant(restaurant) : null;
});

async function loadFullMenu(idOrSlug: string): Promise<RestaurantMenu | null> {
  const restaurant = await restaurantRepository.findByIdOrSlug(idOrSlug);
  if (!restaurant || restaurant.isActive === false) return null;

  const [categories, rawDishes, addonGroups, activeOffer] = await Promise.all([
    categoryRepository.findByRestaurantId(restaurant.id),
    dishRepository.findByRestaurantId(restaurant.id),
    addonRepository.findGroupsByRestaurantId(restaurant.id),
    hasRestaurantFeature(restaurant, "MENU_OFFERS")
      ? menuOfferRepository.findActive(restaurant.id)
      : Promise.resolve(null),
  ]);

  const dishes = applyTwentyFourRootPhotos(
    restaurant,
    stampDishesWithOffer(
      rawDishes
        .map((dish) => toCustomerDish(dish, addonGroups))
        .filter((dish) => dish.isAvailable !== false),
      activeOffer,
    ),
  );
  const normalized = normalizeRestaurant(restaurant);
  normalized.hasGuestWifi = Boolean(restaurant.wifi?.ssid?.trim());

  return {
    restaurant: normalized,
    categories: categories.filter((category) => category.isActive),
    dishes,
    ...(activeOffer ? { activeOffer } : {}),
  };
}

function readFullMenu(idOrSlug: string) {
  const key = idOrSlug.trim();
  return unstable_cache(() => loadFullMenu(key), ["full-menu", key.toLowerCase()], {
    revalidate: 30,
    tags: ["restaurant-menus"],
  })();
}

const readAllRestaurants = unstable_cache(
  async () => (await restaurantRepository.findAll()).map(normalizeRestaurant),
  ["restaurants-all"],
  { revalidate: 60, tags: ["restaurant-menus"] },
);

// Per-request dedupe on top of the 30-second shared cache.
const getFullMenuCached = cache((idOrSlug: string) => readFullMenu(idOrSlug));

export class RestaurantService {
  async getAll(): Promise<Restaurant[]> {
    return readAllRestaurants();
  }

  async getById(id: string): Promise<Restaurant | null> {
    return getRestaurantByIdCached(id);
  }

  async getBySlug(slug: string): Promise<Restaurant | null> {
    return getRestaurantBySlugCached(slug);
  }

  async getWifiAdminConfiguration(id: string): Promise<RestaurantWifiAdminView | null> {
    const restaurant = await restaurantRepository.findWifiById(id);
    return restaurant ? toWifiAdminView(restaurant.wifi) : null;
  }

  async updateWifiAdminConfiguration(
    id: string,
    input: { ssid: string; security: RestaurantWifiConfiguration["security"]; password?: string; clearPassword: boolean },
  ): Promise<RestaurantWifiAdminView | null> {
    const current = await restaurantRepository.findWifiById(id);
    if (!current) return null;

    const wifi = resolveWifiConfigurationUpdate(current.wifi, input, encryptWifiPassword);

    const updated = await restaurantRepository.updateWifiConfiguration(id, wifi);
    return updated ? toWifiAdminView(updated) : null;
  }

  async getWifiCustomerDetails(slug: string): Promise<RestaurantWifiCustomerView | null> {
    const restaurant = await restaurantRepository.findWifiBySlug(slug);
    if (!restaurant || restaurant.isActive === false || !restaurant.wifi?.ssid) return null;
    return getWifiCustomerDetails(restaurant.wifi, decryptWifiPassword);
  }

  /** Feature-safe check: Wi-Fi details exist for guests (SSID configured). Does not decrypt passwords. */
  async hasWifiConfiguredForGuests(slug: string): Promise<boolean> {
    const restaurant = await restaurantRepository.findWifiBySlug(slug);
    if (!restaurant || restaurant.isActive === false) return false;
    return Boolean(restaurant.wifi?.ssid?.trim());
  }

  async create(input: CreateRestaurantInput): Promise<Restaurant> {
    const existing = await restaurantRepository.findBySlug(input.slug);
    if (existing) {
      throw new Error(`A restaurant with slug '${input.slug}' already exists`);
    }
    const created = normalizeRestaurant(await restaurantRepository.create(input));
    invalidateRestaurantMenus();
    return created;
  }

  async update(
    id: string,
    input: UpdateRestaurantInput & Partial<Pick<Restaurant, "billing" | "orderSettings">>,
  ): Promise<Restaurant | null> {
    if (input.slug) {
      const existing = await restaurantRepository.findBySlug(input.slug);
      if (existing && existing.id !== id) {
        throw new Error(
          `Slug '${input.slug}' is already taken by another restaurant`,
        );
      }
    }
    const patch: UpdateRestaurantInput & Partial<Restaurant> = { ...input };
    if (patch.logoUrl !== undefined) patch.logo = patch.logoUrl;
    if (patch.coverUrl !== undefined) patch.coverImage = patch.coverUrl;
    if (patch.logo !== undefined) patch.logoUrl = patch.logo;
    if (patch.coverImage !== undefined) patch.coverUrl = patch.coverImage;

    if (patch.slug && patch.slug !== id) {
      const renamed = await restaurantRepository.renameIdentity(id, patch.slug, patch);
      if (renamed) invalidateRestaurantMenus();
      return renamed ? normalizeRestaurant(renamed) : null;
    }

    const updated = await restaurantRepository.update(id, patch);
    if (updated) invalidateRestaurantMenus();
    return updated ? normalizeRestaurant(updated) : null;
  }

  async delete(id: string): Promise<RestaurantDeleteResult> {
    const restaurant = await restaurantRepository.findById(id);
    if (!restaurant) return { deleted: false, reason: "NOT_FOUND" };

    const media = await mediaRepository.findByRestaurantId(id);
    for (const asset of media) {
      if (asset.isExternal) continue;
      const result = await cloudinary.uploader.destroy(asset.publicId, {
        resource_type: asset.resourceType,
        invalidate: true,
      });
      if (result.result !== "ok" && result.result !== "not found") {
        throw new Error(`Cloudinary deletion failed: ${result.result}`);
      }
    }

    return restaurantRepository.delete(id);
  }

  async getFullMenu(idOrSlug: string): Promise<RestaurantMenu | null> {
    return getFullMenuCached(idOrSlug);
  }
}

export const restaurantService = new RestaurantService();
