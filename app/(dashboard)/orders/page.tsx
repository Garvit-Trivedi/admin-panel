"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { collection, onSnapshot, orderBy, query } from "firebase/firestore";
import { db, isFirebaseConfigured } from "@/lib/firebase";
import { getFriendlyFirebaseError } from "@/lib/firebaseErrors";
import {
  CustomerRole,
  ORDER_STATUSES,
  OrderRecord,
  OrderStatus,
  formatINR,
  formatOrderDateTime,
  normalizeOrder,
  updateOrderStatus,
} from "@/lib/orders";
import { ActionBanner, ActionBannerState } from "@/components/ActionBanner";
import { LiveBadge } from "@/components/LiveBadge";
import { CustomerRoleBadge, OrderStatusBadge } from "@/components/OrderBadges";
import { OrderDetailDrawer } from "@/components/OrderDetailDrawer";

const NEW_ORDER_HIGHLIGHT_MS = 5000;
const FIREBASE_CONFIG_ERROR =
  "Firebase is not configured. Check NEXT_PUBLIC_FIREBASE_* environment variables.";

type StatusFilter = "All" | OrderStatus;
type RoleFilter = "All" | CustomerRole;

/**
 * Real-time Orders management page backed by Firestore onSnapshot.
 */
export default function OrdersPage() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);
  const [error, setError] = useState<string | null>(
    isFirebaseConfigured ? null : FIREBASE_CONFIG_ERROR
  );

  // Filters & search
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("All");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("All");

  // Drawer & status mutation feedback
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [updatingOrderIds, setUpdatingOrderIds] = useState<Set<string>>(
    () => new Set()
  );
  const [actionBanner, setActionBanner] = useState<ActionBannerState | null>(
    null
  );

  // Newly arrived order row highlight tracking
  const [highlightedOrderIds, setHighlightedOrderIds] = useState<Set<string>>(
    () => new Set()
  );
  const isInitialSnapshotRef = useRef(true);
  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const highlightTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  useEffect(() => {
    if (!isFirebaseConfigured || !db) {
      return;
    }

    const timers = highlightTimersRef.current;

    const ordersQuery = query(
      collection(db, "orders"),
      orderBy("createdAt", "desc")
    );

    const unsubscribe = onSnapshot(
      ordersQuery,
      (snapshot) => {
        const parsedOrders = snapshot.docs.map((docSnap) =>
          normalizeOrder(docSnap.id, docSnap.data())
        );

        if (isInitialSnapshotRef.current) {
          knownOrderIdsRef.current = new Set(parsedOrders.map((o) => o.id));
          isInitialSnapshotRef.current = false;
        } else {
          const newlyAddedIds: string[] = [];

          snapshot.docChanges().forEach((change) => {
            if (
              change.type === "added" &&
              !knownOrderIdsRef.current.has(change.doc.id)
            ) {
              knownOrderIdsRef.current.add(change.doc.id);
              newlyAddedIds.push(change.doc.id);
            }
          });

          if (newlyAddedIds.length > 0) {
            setHighlightedOrderIds((prev) => {
              const next = new Set(prev);
              newlyAddedIds.forEach((id) => next.add(id));
              return next;
            });

            newlyAddedIds.forEach((id) => {
              const existingTimer = timers.get(id);
              if (existingTimer) clearTimeout(existingTimer);

              const timer = setTimeout(() => {
                setHighlightedOrderIds((prev) => {
                  const next = new Set(prev);
                  next.delete(id);
                  return next;
                });
                timers.delete(id);
              }, NEW_ORDER_HIGHLIGHT_MS);

              timers.set(id, timer);
            });
          }
        }

        setOrders(parsedOrders);
        setError(null);
        setLoading(false);
      },
      (err) => {
        console.error("Orders onSnapshot error:", err);
        setError(
          getFriendlyFirebaseError(
            err,
            "Unable to load live orders. Please check your connection or Firestore permissions."
          )
        );
        setLoading(false);
      }
    );

    return () => {
      unsubscribe();
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const filteredOrders = useMemo(() => {
    const queryText = searchQuery.trim().toLowerCase();

    return orders.filter((order) => {
      if (statusFilter !== "All" && order.status !== statusFilter) {
        return false;
      }
      if (roleFilter !== "All" && order.role !== roleFilter) {
        return false;
      }
      if (queryText) {
        const matchesId =
          order.id.toLowerCase().includes(queryText) ||
          order.shortId.toLowerCase().includes(queryText);
        const matchesCustomer = order.customerName
          .toLowerCase()
          .includes(queryText);
        if (!matchesId && !matchesCustomer) {
          return false;
        }
      }
      return true;
    });
  }, [orders, statusFilter, roleFilter, searchQuery]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId]
  );

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    statusFilter !== "All" ||
    roleFilter !== "All";

  const handleStatusChange = async (
    orderId: string,
    nextStatus: OrderStatus
  ) => {
    const currentOrder = orders.find((o) => o.id === orderId);
    if (!currentOrder || currentOrder.status === nextStatus) {
      return;
    }

    setActionBanner(null);
    setUpdatingOrderIds((prev) => new Set(prev).add(orderId));

    try {
      await updateOrderStatus(orderId, nextStatus);
      setActionBanner({
        type: "success",
        message:
          nextStatus === "Cancelled"
            ? `Order #${currentOrder.shortId} cancelled and item stock restored.`
            : `Order #${currentOrder.shortId} updated to ${nextStatus}.`,
      });
    } catch (err) {
      console.error("Failed to update order status:", err);
      setActionBanner({
        type: "error",
        message: getFriendlyFirebaseError(
          err,
          `Could not update order #${currentOrder.shortId}. Please try again.`
        ),
      });
    } finally {
      setUpdatingOrderIds((prev) => {
        const next = new Set(prev);
        next.delete(orderId);
        return next;
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header & Live Indicator */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Orders
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Real-time customer and dealer orders synced from the mobile app.
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <LiveBadge />
          {!loading && (
            <span className="text-xs font-medium text-slate-500">
              {filteredOrders.length} of {orders.length} orders
            </span>
          )}
        </div>
      </div>

      <ActionBanner banner={actionBanner} onDismiss={() => setActionBanner(null)} />

      {/* Search & Filter Controls */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          {/* Search Input */}
          <div className="relative md:col-span-6">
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
              placeholder="Search by order ID or customer name..."
              aria-label="Search by order ID or customer name"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>

          {/* Status Filter */}
          <div className="md:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              aria-label="Filter by status"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            >
              <option value="All">All Statuses</option>
              {ORDER_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>

          {/* Role Filter */}
          <div className="flex gap-2 md:col-span-3">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}
              aria-label="Filter by role"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            >
              <option value="All">All Roles</option>
              <option value="Customer">Customer</option>
              <option value="Dealer">Dealer</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("All");
                  setRoleFilter("All");
                }}
                className="shrink-0 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Orders Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {loading ? (
          <div className="space-y-3 p-6" aria-label="Loading orders">
            {[1, 2, 3, 4, 5].map((row) => (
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
        ) : filteredOrders.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-semibold text-slate-800">
              {hasActiveFilters
                ? "No orders match your current filters"
                : "No orders placed yet"}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {hasActiveFilters
                ? "Try clearing your search or changing the status/role filter."
                : "New orders from the mobile app will appear here automatically."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3.5">
                    Order ID
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Customer
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Role
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Items
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Total
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Payment
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Date &amp; Time
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Update Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredOrders.map((order) => {
                  const isHighlighted = highlightedOrderIds.has(order.id);
                  const isUpdating = updatingOrderIds.has(order.id);
                  const { dateLabel, timeLabel } = formatOrderDateTime(
                    order.createdAt
                  );

                  return (
                    <tr
                      key={order.id}
                      onClick={() => setSelectedOrderId(order.id)}
                      className={`cursor-pointer transition-colors duration-500 ${
                        isHighlighted
                          ? "bg-emerald-50/90 hover:bg-emerald-100/70"
                          : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs font-semibold text-slate-900">
                        <div className="flex items-center gap-2">
                          <span>#{order.shortId}</span>
                          {isHighlighted && (
                            <span className="rounded bg-emerald-600 px-1.5 py-0.5 font-sans text-[10px] font-bold uppercase tracking-wide text-white">
                              New
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-medium text-slate-900">
                        {order.customerName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <CustomerRoleBadge role={order.role} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">
                        {order.itemsCount}{" "}
                        {order.itemsCount === 1 ? "item" : "items"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-slate-900">
                        {formatINR(order.total)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">
                        {order.payment.method}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <OrderStatusBadge status={order.status} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-600">
                        <div>{dateLabel}</div>
                        {timeLabel && (
                          <div className="text-slate-400">{timeLabel}</div>
                        )}
                      </td>
                      <td
                        className="whitespace-nowrap px-4 py-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <select
                          value={order.status}
                          disabled={isUpdating}
                          aria-label={`Update status for order ${order.shortId}`}
                          onChange={(e) =>
                            handleStatusChange(
                              order.id,
                              e.target.value as OrderStatus
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 shadow-2xs focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {ORDER_STATUSES.map((status) => (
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

      {/* Order Detail Drawer */}
      <OrderDetailDrawer
        order={selectedOrder}
        onClose={() => setSelectedOrderId(null)}
        onStatusChange={handleStatusChange}
        updatingStatus={
          selectedOrder ? updatingOrderIds.has(selectedOrder.id) : false
        }
      />
    </div>
  );
}
