// Date labels for history and transcripts.

export function relativeTime(timestamp: number) {
  const elapsed = Math.max(0, Date.now() - timestamp);
  if (elapsed < 60_000) return 'Just now';
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
export const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
export const relativeDayFormat = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
export function localDay(timestamp: number) {
  return new Date(timestamp).setHours(0, 0, 0, 0);
}
export function dayLabel(day: number, today: number) {
  if (day === today) return 'Today';
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  return day === localDay(yesterday.getTime()) ? 'Yesterday' : dayFormat.format(day);
}
export function calendarDayNumber(timestamp: number) {
  const offset = new Date(timestamp).getTimezoneOffset() * 60_000;
  return Math.floor((timestamp - offset) / 86_400_000);
}
