import React from "react";

export interface ActionBannerState {
  type: "success" | "error";
  message: string;
}

/**
 * Dismissible inline feedback banner for Firestore mutations.
 */
export function ActionBanner({
  banner,
  onDismiss,
}: {
  banner: ActionBannerState | null;
  onDismiss: () => void;
}) {
  if (!banner) return null;

  return (
    <div
      role="status"
      className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
        banner.type === "success"
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : "border-rose-200 bg-rose-50 text-rose-800"
      }`}
    >
      <span className="font-medium">{banner.message}</span>
      <button
        type="button"
        onClick={onDismiss}
        className="text-xs font-semibold opacity-75 hover:opacity-100"
      >
        Dismiss
      </button>
    </div>
  );
}

