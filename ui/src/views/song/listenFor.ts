/* How long a listen link stays open: the choices, and the time they come to (epoch seconds, 0 = forever). */
export const LISTEN_CHOICES = [
  { value: "hour", label: "1 hour", seconds: 3600 },
  { value: "day", label: "1 day", seconds: 86400 },
  { value: "week", label: "1 week", seconds: 7 * 86400 },
  { value: "month", label: "30 days", seconds: 30 * 86400 },
  { value: "year", label: "1 year", seconds: 365 * 86400 },
  { value: "forever", label: "Forever", seconds: 0 },
  { value: "date", label: "Until a date…", seconds: 0 },
];

/** `date` is "YYYY-MM-DD" and means the end of that day, local time. Null when a date is chosen but empty or past. */
export function listenExpiry(choice: string, date: string): number | null {
  if (choice === "forever") return 0;
  if (choice === "date") {
    const [y, m, d] = date.split("-").map(Number);
    if (!y || !m || !d) return null;
    const at = new Date(y, m - 1, d, 23, 59, 59).getTime() / 1000;
    return at > Date.now() / 1000 ? at : null;
  }
  const c = LISTEN_CHOICES.find((x) => x.value === choice);
  return c ? Date.now() / 1000 + c.seconds : null;
}

export function listenEnds(at: number): string {
  return at ? new Date(at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
}
