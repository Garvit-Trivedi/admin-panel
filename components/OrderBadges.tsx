import React from "react";
import { CustomerRole, OrderStatus } from "@/lib/orders";

const STATUS_BADGE_CLASSES: Record<OrderStatus, string> = {
  Placed: "bg-sky-50 text-sky-700 ring-sky-200",
  Confirmed: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  Shipped: "bg-amber-50 text-amber-700 ring-amber-200",
  Delivered: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  Cancelled: "bg-rose-50 text-rose-700 ring-rose-200",
};

const ROLE_BADGE_CLASSES: Record<CustomerRole, string> = {
  Customer: "bg-slate-100 text-slate-700 ring-slate-200",
  Dealer: "bg-violet-50 text-violet-700 ring-violet-200",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${STATUS_BADGE_CLASSES[status]}`}
    >
      {status}
    </span>
  );
}

export function CustomerRoleBadge({ role }: { role: CustomerRole }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${ROLE_BADGE_CLASSES[role]}`}
    >
      {role}
    </span>
  );
}

