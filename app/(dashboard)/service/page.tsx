"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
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

const SERVICE_STATUSES = ["Pending", "In Progress", "Completed"] as const;
type ServiceStatus = (typeof SERVICE_STATUSES)[number];
type StatusFilter = "All" | ServiceStatus;

interface ServiceTicket {
  id: string;
  userId: string;
  userName: string;
  productName: string;
  issue: string;
  date: Date | null;
  status: ServiceStatus;
}

const FIREBASE_CONFIG_ERROR =
  "Firebase is not configured. Check NEXT_PUBLIC_FIREBASE_* environment variables.";

const SERVICE_STATUS_CLASSES: Record<ServiceStatus, string> = {
  Pending: "bg-amber-50 text-amber-700 ring-amber-200",
  "In Progress": "bg-sky-50 text-sky-700 ring-sky-200",
  Completed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

function normalizeServiceStatus(rawStatus: unknown): ServiceStatus {
  if (typeof rawStatus === "string") {
    const lower = rawStatus.trim().toLowerCase();
    const matched = SERVICE_STATUSES.find((s) => s.toLowerCase() === lower);
    if (matched) return matched;
  }
  return "Pending";
}

/**
 * Real-time Service Desk page synced with the Firestore `services` collection.
 */
export default function ServiceDeskPage() {
  const [tickets, setTickets] = useState<ServiceTicket[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("All");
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

    const unsubscribe = onSnapshot(
      collection(db, "services"),
      (snapshot) => {
        const parsed = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            userId:
              firstNonEmptyString(data.userId, data.uid, data.customerId) ??
              "—",
            userName:
              firstNonEmptyString(
                data.userName,
                data.customerName,
                data.name
              ) ?? "Unknown User",
            productName:
              firstNonEmptyString(
                data.productName,
                data.product,
                data.modelName
              ) ?? "—",
            issue:
              firstNonEmptyString(
                data.issue,
                data.description,
                data.problem,
                data.complaint
              ) ?? "No issue description provided.",
            date: parseFirestoreDate(
              data.date ?? data.createdAt ?? data.requestedAt ?? data.timestamp
            ),
            status: normalizeServiceStatus(data.status),
          };
        });

        parsed.sort(
          (a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0)
        );

        setTickets(parsed);
        setError(null);
        setLoading(false);
      },
      (err) => {
        console.error("Services onSnapshot error:", err);
        setError(
          getFriendlyFirebaseError(
            err,
            "Unable to load service requests. Please check your connection or permissions."
          )
        );
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  const filteredTickets = useMemo(() => {
    const queryText = searchQuery.trim().toLowerCase();

    return tickets.filter((ticket) => {
      if (statusFilter !== "All" && ticket.status !== statusFilter) {
        return false;
      }
      if (!queryText) return true;
      return (
        ticket.userName.toLowerCase().includes(queryText) ||
        ticket.userId.toLowerCase().includes(queryText) ||
        ticket.productName.toLowerCase().includes(queryText) ||
        ticket.issue.toLowerCase().includes(queryText)
      );
    });
  }, [tickets, statusFilter, searchQuery]);

  const handleStatusChange = async (
    ticket: ServiceTicket,
    nextStatus: ServiceStatus
  ) => {
    if (!db || ticket.status === nextStatus) return;

    setBanner(null);
    setUpdatingIds((prev) => new Set(prev).add(ticket.id));

    try {
      await updateDoc(doc(db, "services", ticket.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      setBanner({
        type: "success",
        message: `Service request for ${ticket.userName} updated to ${nextStatus}.`,
      });
    } catch (err) {
      console.error("Failed to update service status:", err);
      setBanner({
        type: "error",
        message: getFriendlyFirebaseError(
          err,
          "Could not update service ticket status. Please try again."
        ),
      });
    } finally {
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        next.delete(ticket.id);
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
            Service Desk
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Track customer service requests and update resolution status in real time.
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <LiveBadge />
          {!loading && (
            <span className="text-xs font-medium text-slate-500">
              {filteredTickets.length} of {tickets.length} requests
            </span>
          )}
        </div>
      </div>

      <ActionBanner banner={banner} onDismiss={() => setBanner(null)} />

      {/* Search & Filter */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-8">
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
              placeholder="Search by user, user ID, product, or issue..."
              aria-label="Search service requests"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>

          <div className="md:col-span-4">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              aria-label="Filter by service status"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            >
              <option value="All">All Statuses</option>
              {SERVICE_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Services Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {loading ? (
          <div className="space-y-3 p-6" aria-label="Loading service requests">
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
        ) : filteredTickets.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-semibold text-slate-800">
              No service requests found
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {searchQuery.trim() || statusFilter !== "All"
                ? "Try clearing your search or status filter."
                : "Submitted service tickets from the mobile app will appear here automatically."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3.5">
                    User
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    User ID
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Product
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Issue
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Date
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Update Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredTickets.map((ticket) => {
                  const isUpdating = updatingIds.has(ticket.id);
                  const { dateLabel, timeLabel } = formatDateTime(ticket.date);

                  return (
                    <tr key={ticket.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-4 font-medium text-slate-900">
                        {ticket.userName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 font-mono text-xs text-slate-500">
                        {ticket.userId}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 font-medium text-slate-800">
                        {ticket.productName}
                      </td>
                      <td className="max-w-xs px-4 py-4 text-slate-600">
                        <p className="line-clamp-2">{ticket.issue}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-xs text-slate-600">
                        <div>{dateLabel}</div>
                        {timeLabel && (
                          <div className="text-slate-400">{timeLabel}</div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                            SERVICE_STATUS_CLASSES[ticket.status]
                          }`}
                        >
                          {ticket.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4">
                        <select
                          value={ticket.status}
                          disabled={isUpdating}
                          aria-label={`Update status for service request ${ticket.id}`}
                          onChange={(e) =>
                            handleStatusChange(
                              ticket,
                              e.target.value as ServiceStatus
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 shadow-2xs focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {SERVICE_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {status}
                            </option>
                          ))}
                        </select>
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

