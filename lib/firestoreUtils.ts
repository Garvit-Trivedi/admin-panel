/**
 * Shared Firestore value normalization and display formatting helpers.
 */

/**
 * Normalizes a Firestore Timestamp, Date, ISO string, or epoch milliseconds to a Date.
 */
export function parseFirestoreDate(value: unknown): Date | null {
  if (!value) return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (
    typeof value === "object" &&
    value !== null &&
    "toDate" in value &&
    typeof (value as { toDate?: unknown }).toDate === "function"
  ) {
    const converted = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(converted.getTime()) ? null : converted;
  }

  // Handle serialized Firestore timestamp objects ({ seconds } or { _seconds })
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    const seconds =
      typeof record.seconds === "number"
        ? record.seconds
        : typeof record._seconds === "number"
          ? record._seconds
          : null;
    if (seconds !== null) {
      const converted = new Date(seconds * 1000);
      return Number.isNaN(converted.getTime()) ? null : converted;
    }
  }

  if (typeof value === "number" || typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

/**
 * Extracts a finite numeric value from a number or numeric string.
 */
export function toNumericValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Returns the first non-empty string found in the provided candidate values.
 */
export function firstNonEmptyString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim();
    }
  }
  return null;
}

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
});

/**
 * Formats a numeric amount in Indian Rupees (₹).
 */
export function formatINR(amount: number): string {
  return inrFormatter.format(amount);
}

/**
 * Formats a Date into localized Indian date and time strings.
 */
export function formatDateTime(date: Date | null): {
  dateLabel: string;
  timeLabel: string;
} {
  if (!date) {
    return { dateLabel: "—", timeLabel: "" };
  }

  return {
    dateLabel: date.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
    timeLabel: date.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
    }),
  };
}
