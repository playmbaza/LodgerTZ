// Input validation helpers shared by LodgeLedger TZ edge functions.

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_PATTERN.test(value);

export const boundedString = (
  value: unknown,
  min: number,
  max: number,
): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length >= min && trimmed.length <= max ? trimmed : null;
};

export const optionalBoundedString = (
  value: unknown,
  min: number,
  max: number,
): string | null | undefined => {
  if (value === null || value === undefined || value === "") return null;
  return boundedString(value, min, max);
};

export const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value)) && value.length >= 10;

export const isMonthStart = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-01$/.test(value);

export const positiveInteger = (value: unknown, max = Number.MAX_SAFE_INTEGER): number | null => {
  const parsed = typeof value === "number"
    ? value
    : typeof value === "string"
    ? Number(value)
    : NaN;
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > max) return null;
  return parsed;
};
