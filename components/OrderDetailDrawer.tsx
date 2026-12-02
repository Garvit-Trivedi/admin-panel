"use client";

import React, { useEffect, useState } from "react";
import {
  ORDER_STATUSES,
  OrderItem,
  OrderRecord,
  OrderStatus,
  formatINR,
  formatOrderDateTime,
} from "@/lib/orders";
import { CustomerRoleBadge, OrderStatusBadge } from "@/components/OrderBadges";

interface OrderDetailDrawerProps {
  order: OrderRecord | null;
  onClose: () => void;
  onStatusChange: (orderId: string, nextStatus: OrderStatus) => Promise<void>;
  updatingStatus: boolean;
}

function ItemThumbnail({ item }: { item: OrderItem }) {
  const [imgFailed, setImgFailed] = useState(false);

  if (!item.imageUrl || imgFailed) {
    return (
      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-400">
        <svg
          className="h-6 w-6"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={1.6}
          stroke="currentColor"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="m21 7.5-9-5.25L3 7.5m18 0-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9"
          />
        </svg>
      </div>
    );
  }

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={item.imageUrl}
      alt={item.name}
      onError={() => setImgFailed(true)}
      className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 bg-white object-cover"
    />
  );
}

/**
 * Slide-over detail drawer displaying full order items, shipping address,
 * payment breakdown, and status controls.
 */
export function OrderDetailDrawer({
  order,
  onClose,
  onStatusChange,
  updatingStatus,
}: OrderDetailDrawerProps) {
  useEffect(() => {
    if (!order) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [order, onClose]);

  if (!order) return null;

  const { dateLabel, timeLabel } = formatOrderDateTime(order.createdAt);
  const addressParts = [
    order.address.line1,
    order.address.line2,
    [order.address.city, order.address.state].filter(Boolean).join(", "),
    order.address.postalCode,
  ].filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-drawer-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      {/* Drawer Panel */}
      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="order-drawer-title"
                className="text-lg font-bold text-slate-900"
              >
                Order #{order.shortId}
              </h3>
              <OrderStatusBadge status={order.status} />
              <CustomerRoleBadge role={order.role} />
            </div>
            <p className="mt-1 font-mono text-xs text-slate-400">
              ID: {order.id}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Placed on {dateLabel}
              {timeLabel ? ` at ${timeLabel}` : ""}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close order details"
          >
            <svg
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.8}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18 18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Status Update Control */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <label
                  htmlFor="drawer-status-select"
                  className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
                >
                  Order Status
                </label>
                <p className="mt-0.5 text-xs text-slate-500">
                  {order.status === "Cancelled"
                    ? "Cancelled orders have restored item stock."
                    : "Changing to Cancelled restores item stock."}
                </p>
              </div>
              <select
                id="drawer-status-select"
                value={order.status}
                disabled={updatingStatus}
                onChange={(e) =>
                  onStatusChange(order.id, e.target.value as OrderStatus)
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 shadow-2xs focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {ORDER_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Items List */}
          <div>
            <h4 className="text-sm font-semibold text-slate-900">
              Order Items ({order.itemsCount})
            </h4>
            {order.items.length === 0 ? (
              <p className="mt-2 rounded-xl border border-dashed border-slate-200 p-4 text-sm text-slate-500">
                No line-item details recorded for this order.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                {order.items.map((item, idx) => (
                  <li
                    key={`${item.productId ?? item.name}-${idx}`}
                    className="flex items-center gap-3.5 p-3.5"
                  >
                    <ItemThumbnail key={item.imageUrl ?? "no-img"} item={item} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {item.name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Qty: {item.quantity}
                        {item.price !== null
                          ? ` × ${formatINR(item.price)}`
                          : ""}
                      </p>
                    </div>
                    {item.price !== null && (
                      <p className="text-sm font-semibold text-slate-900">
                        {formatINR(item.price * item.quantity)}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Delivery Address */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h4 className="text-sm font-semibold text-slate-900">
              Customer &amp; Delivery Address
            </h4>
            <div className="mt-2.5 space-y-1 text-sm text-slate-600">
              <p className="font-medium text-slate-900">
                {order.address.recipientName ?? order.customerName}
              </p>
              {(order.address.phone ?? order.customerPhone) && (
                <p className="text-xs text-slate-500">
                  Phone: {order.address.phone ?? order.customerPhone}
                </p>
              )}
              {order.customerEmail && (
                <p className="text-xs text-slate-500">
                  Email: {order.customerEmail}
                </p>
              )}
              {order.address.formatted ? (
                <p className="pt-1 text-sm text-slate-600">
                  {order.address.formatted}
                </p>
              ) : addressParts.length > 0 ? (
                <div className="pt-1 text-sm text-slate-600">
                  {addressParts.map((part, idx) => (
                    <p key={idx}>{part}</p>
                  ))}
                </div>
              ) : (
                <p className="pt-1 text-xs italic text-slate-400">
                  No shipping address provided.
                </p>
              )}
            </div>
          </div>

          {/* Payment Info */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h4 className="text-sm font-semibold text-slate-900">
              Payment Information
            </h4>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-slate-500">Payment Method</dt>
                <dd className="font-medium text-slate-900">
                  {order.payment.method}
                </dd>
              </div>
              {order.payment.status && (
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Payment Status</dt>
                  <dd className="font-medium text-slate-900">
                    {order.payment.status}
                  </dd>
                </div>
              )}
              {order.payment.transactionId && (
                <div className="flex items-center justify-between gap-4">
                  <dt className="shrink-0 text-slate-500">Transaction ID</dt>
                  <dd className="truncate font-mono text-xs text-slate-700">
                    {order.payment.transactionId}
                  </dd>
                </div>
              )}
              <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-base font-bold text-slate-900">
                <dt>Order Total</dt>
                <dd>{formatINR(order.total)}</dd>
              </div>
            </dl>
          </div>
        </div>
      </aside>
    </div>
  );
}

