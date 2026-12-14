import assert from "node:assert/strict";
import test from "node:test";
import {
  emptyWeeklyHours,
  formatDayHours,
  mapsSearchUrl,
  summarizeWeeklyHours,
  weekdayForDate,
} from "../lib/opening-hours";

test("weekly hours format like a maps listing and collapse matching days", () => {
  const hours = emptyWeeklyHours();
  hours.sunday = { closed: true, open: "08:00", close: "23:00" };
  assert.equal(formatDayHours(hours.monday), "8:00 AM – 11:00 PM");
  assert.equal(formatDayHours(hours.sunday), "Closed");
  assert.match(summarizeWeeklyHours(hours), /Mon–Sat 8:00 AM – 11:00 PM/);
  assert.match(summarizeWeeklyHours(hours), /Sun Closed/);
});

test("today follows Monday-first order and maps links include the address", () => {
  assert.equal(weekdayForDate(new Date("2026-12-14T12:00:00+05:30")), "monday");
  assert.equal(
    mapsSearchUrl("24 Roots", "Kokapet, Hyderabad"),
    "https://www.google.com/maps/search/?api=1&query=24%20Roots%20Kokapet%2C%20Hyderabad",
  );
});
