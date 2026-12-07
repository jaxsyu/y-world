export type RecentGroupId = "today" | "week" | "earlier";

/** 0 = Sunday, 1 = Monday. Local calendar only; no Intl weekInfo. */
export function recentGroup(
  openedAtUnix: number,
  now: Date,
  weekStartsOn: 0 | 1,
): RecentGroupId {
  const opened = new Date(openedAtUnix * 1000);
  const openedDay = new Date(
    opened.getFullYear(),
    opened.getMonth(),
    opened.getDate(),
  );
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (openedDay.getTime() >= today.getTime()) {
    return "today";
  }
  const weekStart = new Date(today);
  const delta = (today.getDay() - weekStartsOn + 7) % 7;
  weekStart.setDate(today.getDate() - delta);
  if (openedDay.getTime() >= weekStart.getTime()) {
    return "week";
  }
  return "earlier";
}
