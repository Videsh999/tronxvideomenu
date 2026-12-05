import type { Dish } from "@/types";
import photoMap from "@/data/24-root-photo-map.json";

const TWENTY_FOUR_ROOT = "24-root";

type PhotoEntry = {
  dishId: string;
  publicPath: string;
};

const publicPathByDishId = new Map<string, string>(
  (photoMap.photos as PhotoEntry[]).map((photo) => [photo.dishId, photo.publicPath]),
);

export function isTwentyFourRoot(restaurantId?: string, restaurantSlug?: string): boolean {
  return restaurantId === TWENTY_FOUR_ROOT || restaurantSlug === TWENTY_FOUR_ROOT;
}

/**
 * Fill 24 Roots dishes that still have no photo with the matched public WebP.
 * A Cloudinary (or any other) imageUrl already stored on the dish is left as-is.
 */
export function applyTwentyFourRootPhotos<T extends Pick<Dish, "id" | "imageUrl" | "videoPosterUrl">>(
  restaurant: { id?: string; slug?: string },
  dishes: T[],
): T[] {
  if (!isTwentyFourRoot(restaurant.id, restaurant.slug)) return dishes;
  return dishes.map((dish) => {
    if (dish.imageUrl) return dish;
    const publicPath = publicPathByDishId.get(dish.id);
    if (!publicPath) return dish;
    return {
      ...dish,
      imageUrl: publicPath,
      videoPosterUrl: dish.videoPosterUrl || publicPath,
    };
  });
}
