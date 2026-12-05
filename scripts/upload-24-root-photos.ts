/**
 * Copy the matched 24 Roots WebP files into Cloudinary and set dish.imageUrl.
 *
 * The customer menu already shows these files from public/menu-photos/24-root
 * when a dish has no imageUrl. Run this against the live database when
 * Cloudinary and MongoDB credentials are available so the photos also appear
 * in the media library and survive without the public-file fallback.
 *
 * Does not replace a dish that already has imageUrl.
 *
 * Dry run (default):
 *   node --env-file=.env.local --import tsx scripts/upload-24-root-photos.ts
 * Apply:
 *   node --env-file=.env.local --import tsx scripts/upload-24-root-photos.ts --apply
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import cloudinary from "../lib/cloudinary";
import { connectToDatabase } from "../lib/db/mongodb";
import { DishModel, MediaModel } from "../lib/db/models";
import photoMap from "../data/24-root-photo-map.json";

type PhotoEntry = {
  dishId: string;
  name: string;
  category: string;
  publicPath: string;
  sourceFile: string;
};

const apply = process.argv.includes("--apply");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Add it to .env.local before uploading.`);
  return value;
}

async function main() {
  requireEnv("MONGODB_URI");
  requireEnv("CLOUDINARY_CLOUD_NAME");
  requireEnv("CLOUDINARY_API_KEY");
  requireEnv("CLOUDINARY_API_SECRET");

  await connectToDatabase();
  const photos = photoMap.photos as PhotoEntry[];
  let uploaded = 0;
  let skipped = 0;
  let missing = 0;

  for (const photo of photos) {
    const dish = await DishModel.findOne({
      id: photo.dishId,
      restaurantId: photoMap.restaurantId,
    }).lean();
    if (!dish) {
      missing += 1;
      console.log(`MISSING  ${photo.category} / ${photo.name} (${photo.dishId})`);
      continue;
    }
    if (dish.imageUrl) {
      skipped += 1;
      console.log(`SKIP     ${photo.name} already has imageUrl`);
      continue;
    }
    const filePath = path.join(root, "public", photo.publicPath.replace(/^\//, ""));
    if (!apply) {
      console.log(`DRY-RUN  ${photo.name} <- ${filePath}`);
      continue;
    }

    const result = await cloudinary.uploader.upload(filePath, {
      folder: `tronx/${photoMap.restaurantId}/media`,
      resource_type: "image",
    });
    const now = new Date().toISOString();
    await DishModel.updateOne(
      { id: photo.dishId, restaurantId: photoMap.restaurantId },
      { $set: { imageUrl: result.secure_url, image: result.secure_url, updatedAt: now } },
    );
    await MediaModel.create({
      id: `media-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      restaurantId: photoMap.restaurantId,
      type: "IMAGE",
      url: result.secure_url,
      publicId: result.public_id,
      resourceType: "image",
      format: result.format,
      width: result.width,
      height: result.height,
      createdAt: now,
      updatedAt: now,
    });
    uploaded += 1;
    console.log(`UPLOADED ${photo.name}`);
  }

  console.log(
    JSON.stringify({
      mode: apply ? "apply" : "dry-run",
      mapped: photos.length,
      uploaded,
      skippedBecauseImageExists: skipped,
      dishNotFound: missing,
    }),
  );
  if (!apply) {
    console.log("Dry run only. Re-run with --apply to write Cloudinary and MongoDB.");
  }
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
