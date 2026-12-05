import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import photoMap from "../data/24-root-photo-map.json";
import { applyTwentyFourRootPhotos } from "../lib/menus/24-root-photos";
import type { Dish } from "../types/index";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

function dish(partial: Partial<Dish> & Pick<Dish, "id" | "name">): Dish {
  return {
    categoryId: "cat",
    price: 100,
    isVeg: true,
    isAvailable: true,
    sortOrder: 0,
    ...partial,
  };
}

test("24 Roots photo map files exist and dish ids are unique", () => {
  const ids = photoMap.photos.map((photo) => photo.dishId);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.length > 0);
  for (const photo of photoMap.photos) {
    assert.equal(photo.publicPath.startsWith("/menu-photos/24-root/"), true);
    assert.equal(photo.publicPath.endsWith(".webp"), true);
    assert.equal(existsSync(path.join(root, "public", photo.publicPath.slice(1))), true);
  }
});

test("24 Roots photo fallback fills only this restaurant and only empty image slots", () => {
  const dishes = [
    dish({ id: photoMap.photos[0].dishId, name: photoMap.photos[0].name }),
    dish({
      id: photoMap.photos[1].dishId,
      name: photoMap.photos[1].name,
      imageUrl: "https://res.cloudinary.com/example/existing.jpg",
    }),
    dish({ id: "dish-unmapped", name: "Unmapped" }),
  ];

  const filled = applyTwentyFourRootPhotos({ id: "24-root", slug: "24-root" }, dishes);
  assert.equal(filled[0].imageUrl, photoMap.photos[0].publicPath);
  assert.equal(filled[0].videoPosterUrl, photoMap.photos[0].publicPath);
  assert.equal(filled[1].imageUrl, "https://res.cloudinary.com/example/existing.jpg");
  assert.equal(filled[2].imageUrl, undefined);

  const other = applyTwentyFourRootPhotos({ id: "moai-kitchen", slug: "moai-kitchen" }, dishes);
  assert.equal(other[0].imageUrl, undefined);
  assert.equal(other, dishes);
});
