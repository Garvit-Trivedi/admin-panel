import React from "react";

export type StatTone = "sky" | "emerald" | "amber" | "indigo" | "rose";

interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: React.ReactNode;
  tone?: StatTone;
  loading?: boolean;
  error?: string | null;
  highlight?: boolean;
}

const TONE_STYLES: Record<StatTone, { iconBg: string; iconText: string; badge: string }> = {
  sky: {
    iconBg: "bg-sky-50",
    iconText: "text-sky-600",
    badge: "bg-sky-50 text-sky-700",
  },
  emerald: {
    iconBg: "bg-emerald-50",
    iconText: "text-emerald-600",
    badge: "bg-emerald-50 text-emerald-700",
  },
  amber: {
    iconBg: "bg-amber-50",
    iconText: "text-amber-600",
    badge: "bg-amber-50 text-amber-700",
  },
  indigo: {
    iconBg: "bg-indigo-50",
    iconText: "text-indigo-600",
    badge: "bg-indigo-50 text-indigo-700",
  },
  rose: {
    iconBg: "bg-rose-50",
    iconText: "text-rose-600",
    badge: "bg-rose-50 text-rose-700",
  },
};

/**
 * Displays a single real-time KPI stat card with loading skeleton and error fallback.
 */
export function StatCard({
  title,
  value,
  subtitle,
  icon,
  tone = "sky",
  loading = false,
  error = null,
  highlight = false,
}: StatCardProps) {
  const styles = TONE_STYLES[tone];

  return (
    <div
      className={`rounded-2xl border bg-white p-5 shadow-xs transition-shadow hover:shadow-sm ${
        highlight ? "border-amber-300 ring-1 ring-amber-200/70" : "border-slate-200"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-600">{title}</p>
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${styles.iconBg} ${styles.iconText}`}
        >
          {icon}
        </div>
      </div>

      <div className="mt-4">
        {loading ? (
          <div className="space-y-2.5" aria-label={`Loading ${title}`}>
            <div className="h-8 w-24 animate-pulse rounded-md bg-slate-200" />
            <div className="h-4 w-32 animate-pulse rounded-md bg-slate-100" />
          </div>
        ) : error ? (
          <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        ) : (
          <>
            <p className="text-3xl font-bold tracking-tight text-slate-900">
              {value}
            </p>
            {subtitle && (
              <p className="mt-1.5 text-xs font-medium text-slate-500">
                {subtitle}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

