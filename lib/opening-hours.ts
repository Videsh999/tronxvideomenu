export const WEEK_DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export type Weekday = (typeof WEEK_DAYS)[number];

export type DayHours = {
  closed: boolean;
  open: string;
  close: string;
};

export type WeeklyHours = Record<Weekday, DayHours>;

export const WEEKDAY_LABELS: Record<Weekday, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};

const DEFAULT_OPEN = "08:00";
const DEFAULT_CLOSE = "23:00";

export function emptyWeeklyHours(): WeeklyHours {
  return WEEK_DAYS.reduce((hours, day) => {
    hours[day] = { closed: false, open: DEFAULT_OPEN, close: DEFAULT_CLOSE };
    return hours;
  }, {} as WeeklyHours);
}

export function normalizeWeeklyHours(value: Partial<Record<Weekday, Partial<DayHours>>> | null | undefined): WeeklyHours {
  const base = emptyWeeklyHours();
  if (!value) return base;
  for (const day of WEEK_DAYS) {
    const entry = value[day];
    if (!entry) continue;
    base[day] = {
      closed: Boolean(entry.closed),
      open: entry.open || DEFAULT_OPEN,
      close: entry.close || DEFAULT_CLOSE,
    };
  }
  return base;
}

export function weekdayForDate(date = new Date()): Weekday {
  return WEEK_DAYS[(date.getDay() + 6) % 7];
}

export function formatClock(value: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return value;
  const hours = Number(match[1]);
  const minutes = match[2];
  const period = hours >= 12 ? "PM" : "AM";
  const hour = hours % 12 || 12;
  return `${hour}:${minutes} ${period}`;
}

export function formatDayHours(day: DayHours): string {
  if (day.closed || !day.open || !day.close) return "Closed";
  return `${formatClock(day.open)} – ${formatClock(day.close)}`;
}

export function hasWeeklyHours(value: Partial<Record<Weekday, Partial<DayHours>>> | null | undefined): boolean {
  if (!value) return false;
  return WEEK_DAYS.some((day) => {
    const entry = value[day];
    return Boolean(entry && (entry.closed || entry.open || entry.close));
  });
}

/** One line for older surfaces that still store a single hours string. */
export function summarizeWeeklyHours(hours: WeeklyHours): string {
  const groups: { label: string; text: string }[] = [];
  for (const day of WEEK_DAYS) {
    const text = formatDayHours(hours[day]);
    const previous = groups[groups.length - 1];
    if (previous && previous.text === text) {
      previous.label = `${previous.label.split("–")[0]}–${WEEKDAY_LABELS[day].slice(0, 3)}`;
    } else {
      groups.push({ label: WEEKDAY_LABELS[day].slice(0, 3), text });
    }
  }
  return groups.map((group) => `${group.label} ${group.text}`).join(" · ");
}

export function mapsSearchUrl(name: string, address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${address}`.trim())}`;
}
