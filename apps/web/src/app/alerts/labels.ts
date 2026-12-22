/** "Dec 22", from a date or a timestamp, in UTC so the server and browser agree. */
export function formatDay(day: string): string {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(day));
}
