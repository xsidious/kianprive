/** Acuity returns datetimes like 2026-06-01T10:00:00-0400 — keep this format for booking. */
export function isAcuityDatetimeString(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{4}$/.test(value);
}

/** Format a Date for Acuity reschedule/create (offset without colon). */
export function toAcuityDatetime(date: Date, timeZone = "America/New_York") {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const localAsUtc = Date.UTC(
    Number(get("year")),
    Number(get("month")) - 1,
    Number(get("day")),
    Number(get("hour")),
    Number(get("minute")),
    Number(get("second")),
  );
  const offsetMinutes = Math.round((localAsUtc - date.getTime()) / 60000);
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const oh = String(Math.floor(abs / 60)).padStart(2, "0");
  const om = String(abs % 60).padStart(2, "0");
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}${sign}${oh}${om}`;
}

export function resolveBookingDatetime(slotId: string): { acuityDatetime: string; start: Date } | null {
  const trimmed = slotId.trim();
  if (isAcuityDatetimeString(trimmed)) {
    const start = new Date(trimmed);
    if (Number.isNaN(start.getTime())) return null;
    return { acuityDatetime: trimmed, start };
  }

  const start = new Date(trimmed);
  if (Number.isNaN(start.getTime())) return null;
  return { acuityDatetime: trimmed, start };
}
