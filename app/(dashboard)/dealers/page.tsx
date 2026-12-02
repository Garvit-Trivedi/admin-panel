"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { db, isFirebaseConfigured } from "@/lib/firebase";
import { getFriendlyFirebaseError } from "@/lib/firebaseErrors";
import {
  firstNonEmptyString,
  formatDateTime,
  parseFirestoreDate,
} from "@/lib/firestoreUtils";
import { ActionBanner, ActionBannerState } from "@/components/ActionBanner";
import { LiveBadge } from "@/components/LiveBadge";

type DealerTab = "Pending" | "Approved" | "Rejected";

interface DealerRecord {
  id: string;
  name: string;
  email: string;
  createdAt: Date | null;
  tabStatus: DealerTab;
}

const DEALER_TABS: DealerTab[] = ["Pending", "Approved", "Rejected"];
const FIREBASE_CONFIG_ERROR =
  "Firebase is not configured. Check NEXT_PUBLIC_FIREBASE_* environment variables.";

const TAB_BADGE_CLASSES: Record<DealerTab, string> = {
  Pending: "bg-amber-50 text-amber-700 ring-amber-200",
  Approved: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  Rejected: "bg-rose-50 text-rose-700 ring-rose-200",
};

function resolveDealerStatus(data: Record<string, unknown>): DealerTab {
  const status =
    typeof data.status === "string" ? data.status.trim().toLowerCase() : "";

  if (status === "rejected") return "Rejected";
  if (status === "approved" || (!status && data.approved === true)) {
    return "Approved";
  }
  return "Pending";
}

/**
 * Real-time Dealers management page querying `users` where `role == "dealer"`.
 */
export default function DealersPage() {
  const [dealers, setDealers] = useState<DealerRecord[]>([]);
  const [activeTab, setActiveTab] = useState<DealerTab>("Pending");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);
  const [error, setError] = useState<string | null>(
    isFirebaseConfigured ? null : FIREBASE_CONFIG_ERROR
  );
  const [updatingIds, setUpdatingIds] = useState<Set<string>>(() => new Set());
  const [banner, setBanner] = useState<ActionBannerState | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured || !db) {
      return;
    }

    const dealersQuery = query(
      collection(db, "users"),
      where("role", "==", "dealer")
    );

    const unsubscribe = onSnapshot(
      dealersQuery,
      (snapshot) => {
        const parsed = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            name:
              firstNonEmptyString(
                data.name,
                data.fullName,
                data.displayName,
                data.businessName,
                data.companyName
              ) ?? "Unnamed Dealer",
            email: firstNonEmptyString(data.email) ?? "—",
            createdAt: parseFirestoreDate(
              data.createdAt ?? data.joinedAt ?? data.date ?? data.updatedAt
            ),
            tabStatus: resolveDealerStatus(data),
          };
        });

        parsed.sort(
          (a, b) =>
            (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)
        );

        setDealers(parsed);
        setError(null);
        setLoading(false);
      },
      (err) => {
        console.error("Dealers onSnapshot error:", err);
        setError(
          getFriendlyFirebaseError(
            err,
            "Unable to load dealers. Please check your connection or Firestore permissions."
          )
        );
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  const countsByTab = useMemo(() => {
    const counts: Record<DealerTab, number> = {
      Pending: 0,
      Approved: 0,
      Rejected: 0,
    };
    dealers.forEach((dealer) => {
      counts[dealer.tabStatus] += 1;
    });
    return counts;
  }, [dealers]);

  const filteredDealers = useMemo(() => {
    const queryText = searchQuery.trim().toLowerCase();
    return dealers.filter((dealer) => {
      if (dealer.tabStatus !== activeTab) return false;
      if (!queryText) return true;
      return (
        dealer.name.toLowerCase().includes(queryText) ||
        dealer.email.toLowerCase().includes(queryText)
      );
    });
  }, [dealers, activeTab, searchQuery]);

  const handleDecision = async (
    dealer: DealerRecord,
    decision: "approved" | "rejected"
  ) => {
    if (!db) return;

    setBanner(null);
    setUpdatingIds((prev) => new Set(prev).add(dealer.id));

    try {
      const isApproved = decision === "approved";
      await updateDoc(doc(db, "users", dealer.id), {
        approved: isApproved,
        status: decision,
        updatedAt: serverTimestamp(),
      });

      setBanner({
        type: "success",
        message: `${dealer.name} has been ${decision}.`,
      });
    } catch (err) {
      console.error("Failed to update dealer status:", err);
      setBanner({
        type: "error",
        message: getFriendlyFirebaseError(
          err,
          `Unable to update ${dealer.name}. Please try again.`
        ),
      });
    } finally {
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        next.delete(dealer.id);
        return next;
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Dealers
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Review dealer registrations and manage approval status in real time.
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <LiveBadge />
          {!loading && (
            <span className="text-xs font-medium text-slate-500">
              {dealers.length} total dealers
            </span>
          )}
        </div>
      </div>

      <ActionBanner banner={banner} onDismiss={() => setBanner(null)} />

      {/* Tabs & Search Bar */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs md:flex-row md:items-center md:justify-between">
        <div
          role="tablist"
          aria-label="Dealer approval status"
          className="inline-flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1"
        >
          {DEALER_TABS.map((tab) => {
            const isActive = activeTab === tab;
            return (
              <button
                key={tab}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span>{tab}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    isActive
                      ? "bg-sky-50 text-sky-700"
                      : "bg-slate-200/80 text-slate-600"
                  }`}
                >
                  {countsByTab[tab]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <svg
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.8}
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
            />
          </svg>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name or email..."
            aria-label="Search dealers by name or email"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
          />
        </div>
      </div>

      {/* Dealers Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {loading ? (
          <div className="space-y-3 p-6" aria-label="Loading dealers">
            {[1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="h-12 animate-pulse rounded-lg bg-slate-100"
              />
            ))}
          </div>
        ) : error ? (
          <div className="p-8 text-center">
            <p className="mx-auto max-w-md rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
              {error}
            </p>
          </div>
        ) : filteredDealers.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-semibold text-slate-800">
              No {activeTab.toLowerCase()} dealers found
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {searchQuery.trim()
                ? "Try adjusting your search query."
                : `Dealers with ${activeTab.toLowerCase()} status will appear here automatically.`}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th scope="col" className="px-5 py-3.5">
                    Name
                  </th>
                  <th scope="col" className="px-5 py-3.5">
                    Email
                  </th>
                  <th scope="col" className="px-5 py-3.5">
                    Date
                  </th>
                  <th scope="col" className="px-5 py-3.5">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredDealers.map((dealer) => {
                  const isUpdating = updatingIds.has(dealer.id);
                  const { dateLabel, timeLabel } = formatDateTime(
                    dealer.createdAt
                  );

                  return (
                    <tr key={dealer.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-5 py-4 font-medium text-slate-900">
                        {dealer.name}
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 text-slate-600">
                        {dealer.email}
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-600">
                        <div>{dateLabel}</div>
                        {timeLabel && (
                          <div className="text-slate-400">{timeLabel}</div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-5 py-4">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                            TAB_BADGE_CLASSES[dealer.tabStatus]
                          }`}
                        >
                          {dealer.tabStatus}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          {dealer.tabStatus !== "Approved" && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleDecision(dealer, "approved")}
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {isUpdating ? "Updating..." : "Approve"}
                            </button>
                          )}
                          {dealer.tabStatus !== "Rejected" && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleDecision(dealer, "rejected")}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {isUpdating ? "Updating..." : "Reject"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
