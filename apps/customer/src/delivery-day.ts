const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function deliveryDayLabel(isoDate: string): string {
  const day = new Date(`${isoDate}T00:00:00Z`);
  return [
    WEEKDAYS[day.getUTCDay()],
    day.getUTCDate(),
    MONTHS[day.getUTCMonth()],
    day.getUTCFullYear(),
  ].join(" ");
}
