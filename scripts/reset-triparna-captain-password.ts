// Reset a captain password. The password is never stored in this file.
// CAPTAIN_RESET_PASSWORD='...' MONGODB_URI='...' npx tsx scripts/reset-triparna-captain-password.ts
// Optional: CAPTAIN_EMAIL, RESTAURANT_SLUG (default triparna-kitchen), or --email / --slug / --password.
import { connectToDatabase } from "@/lib/db/mongodb";
import { CaptainModel, RestaurantModel } from "@/lib/db/models";
import { hashCaptainPassword } from "@/lib/security/captain-password";

const DEFAULT_SLUG = "triparna-kitchen";
const DEFAULT_EMAIL = "cap1@gmail.com";

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index >= 0) {
    const value = process.argv[index + 1];
    if (value && !value.startsWith("--")) return value;
  }
  const prefixed = process.argv.find((entry) => entry.startsWith(`${flag}=`));
  if (!prefixed) return undefined;
  const value = prefixed.slice(flag.length + 1);
  return value || undefined;
}

function readPassword(): string {
  const password = process.env.CAPTAIN_RESET_PASSWORD || argValue("--password") || "";
  if (!password.trim()) {
    console.error(
      "Missing password. Set CAPTAIN_RESET_PASSWORD or pass --password. Example: CAPTAIN_RESET_PASSWORD='...' MONGODB_URI='...' npx tsx scripts/reset-triparna-captain-password.ts",
    );
    process.exit(1);
  }
  return password;
}

async function main() {
  const password = readPassword();
  const slug = (argValue("--slug") || process.env.RESTAURANT_SLUG || DEFAULT_SLUG).trim();
  const email = (argValue("--email") || process.env.CAPTAIN_EMAIL || DEFAULT_EMAIL).trim().toLowerCase();

  if (!process.env.MONGODB_URI?.trim()) {
    console.error("Missing MONGODB_URI.");
    process.exit(1);
  }
  if (!slug) {
    console.error("Restaurant slug is missing. Set RESTAURANT_SLUG or pass --slug.");
    process.exit(1);
  }
  if (!email.includes("@")) {
    console.error("Captain email is missing or invalid. Set CAPTAIN_EMAIL or pass --email.");
    process.exit(1);
  }

  await connectToDatabase();
  const restaurant = await RestaurantModel.findOne({ slug }).select("id slug").lean();
  if (!restaurant?.id) {
    throw new Error(`Restaurant slug ${slug} not found`);
  }

  const passwordHash = await hashCaptainPassword(password);
  const result = await CaptainModel.updateOne(
    { restaurantId: restaurant.id, email },
    { $set: { passwordHash, updatedAt: new Date().toISOString() } },
  );
  if (result.matchedCount === 0) {
    throw new Error(`Captain ${email} not found for ${slug}`);
  }

  console.log(`${email}: password updated`);
  process.exit(0);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Password reset failed";
  console.error(message);
  process.exit(1);
});
