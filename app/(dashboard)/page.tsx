"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db, isFirebaseConfigured } from "@/lib/firebase";
import { getFriendlyFirebaseError } from "@/lib/firebaseErrors";
import {
  formatINR,
  parseFirestoreDate,
  toNumericValue,
} from "@/lib/firestoreUtils";
import { StatCard } from "@/components/StatCard";

const LOW_STOCK_THRESHOLD = 15;

interface OrdersMetrics {
  totalOrders: number;
  todaysOrders: number;
  totalRevenue: number;
}

interface DealersMetrics {
  pendingDealers: number;
  totalDealers: number;
}

interface LowStockProduct {
  id: string;
  name: string;
  stock: number;
}

interface ProductsMetrics {
  lowStockCount: number;
  totalProducts: number;
  lowStockItems: LowStockProduct[];
}

/**
 * Checks whether a given date falls on the current local calendar day.
 */
function isToday(date: Date): boolean {
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

const numberFormatter = new Intl.NumberFormat("en-IN");

const FIREBASE_CONFIG_ERROR =
  "Firebase is not configured. Check NEXT_PUBLIC_FIREBASE_* environment variables.";

/**
 * Main admin dashboard displaying real-time operational KPIs via Firestore onSnapshot.
 */
export default function DashboardPage() {
  const [ordersMetrics, setOrdersMetrics] = useState<OrdersMetrics>({
    totalOrders: 0,
    todaysOrders: 0,
    totalRevenue: 0,
  });
  const [ordersLoading, setOrdersLoading] = useState(isFirebaseConfigured);
  const [ordersError, setOrdersError] = useState<string | null>(
    isFirebaseConfigured ? null : FIREBASE_CONFIG_ERROR
  );

  const [dealersMetrics, setDealersMetrics] = useState<DealersMetrics>({
    pendingDealers: 0,
    totalDealers: 0,
  });
  const [dealersLoading, setDealersLoading] = useState(isFirebaseConfigured);
  const [dealersError, setDealersError] = useState<string | null>(
    isFirebaseConfigured ? null : FIREBASE_CONFIG_ERROR
  );

  const [productsMetrics, setProductsMetrics] = useState<ProductsMetrics>({
    lowStockCount: 0,
    totalProducts: 0,
    lowStockItems: [],
  });
  const [productsLoading, setProductsLoading] = useState(isFirebaseConfigured);
  const [productsError, setProductsError] = useState<string | null>(
    isFirebaseConfigured ? null : FIREBASE_CONFIG_ERROR
  );

  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured || !db) {
      return;
    }

    // 1. Real-time listener for Orders (total orders, today's orders, total revenue)
    const unsubscribeOrders = onSnapshot(
      collection(db, "orders"),
      (snapshot) => {
        let todaysOrders = 0;
        let totalRevenue = 0;

        snapshot.forEach((docSnap) => {
          const data = docSnap.data();

          const createdAt = parseFirestoreDate(
            data.createdAt ?? data.orderDate ?? data.timestamp ?? data.date
          );
          if (createdAt && isToday(createdAt)) {
            todaysOrders += 1;
          }

          const amount =
            toNumericValue(
              data.totalAmount ??
                data.total ??
                data.amount ??
                data.grandTotal ??
                data.price
            ) ?? 0;
          totalRevenue += amount;
        });

        setOrdersMetrics({
          totalOrders: snapshot.size,
          todaysOrders,
          totalRevenue,
        });
        setOrdersError(null);
        setOrdersLoading(false);
        setLastUpdated(new Date());
      },
      (err) => {
        console.error("Orders snapshot error:", err);
        setOrdersError(
          getFriendlyFirebaseError(err, "Unable to load order metrics.")
        );
        setOrdersLoading(false);
      }
    );

    // 2. Real-time listener for Dealers (`users` where `role == "dealer"`)
    const dealersQuery = query(
      collection(db, "users"),
      where("role", "==", "dealer")
    );
    const unsubscribeDealers = onSnapshot(
      dealersQuery,
      (snapshot) => {
        let pendingDealers = 0;

        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const status =
            typeof data.status === "string"
              ? data.status.trim().toLowerCase()
              : "";

          const isApproved =
            status === "approved" || (!status && data.approved === true);
          const isRejected = status === "rejected";

          if (status === "pending" || (!isApproved && !isRejected)) {
            pendingDealers += 1;
          }
        });

        setDealersMetrics({
          pendingDealers,
          totalDealers: snapshot.size,
        });
        setDealersError(null);
        setDealersLoading(false);
        setLastUpdated(new Date());
      },
      (err) => {
        console.error("Dealers snapshot error:", err);
        setDealersError(
          getFriendlyFirebaseError(err, "Unable to load dealer metrics.")
        );
        setDealersLoading(false);
      }
    );

    // 3. Real-time listener for Products (low stock products where stock < 15)
    const unsubscribeProducts = onSnapshot(
      collection(db, "products"),
      (snapshot) => {
        const lowStockItems: LowStockProduct[] = [];

        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const stock = toNumericValue(data.stock ?? data.quantity);

          if (stock !== null && stock < LOW_STOCK_THRESHOLD) {
            lowStockItems.push({
              id: docSnap.id,
              name:
                typeof data.name === "string" && data.name.trim()
                  ? data.name
                  : typeof data.title === "string" && data.title.trim()
                    ? data.title
                    : `Product #${docSnap.id.slice(0, 6)}`,
              stock,
            });
          }
        });

        lowStockItems.sort((a, b) => a.stock - b.stock);

        setProductsMetrics({
          lowStockCount: lowStockItems.length,
          totalProducts: snapshot.size,
          lowStockItems,
        });
        setProductsError(null);
        setProductsLoading(false);
        setLastUpdated(new Date());
      },
      (err) => {
        console.error("Products snapshot error:", err);
        setProductsError(
          getFriendlyFirebaseError(err, "Unable to load product inventory.")
        );
        setProductsLoading(false);
      }
    );

    return () => {
      unsubscribeOrders();
      unsubscribeDealers();
      unsubscribeProducts();
    };
  }, []);

  return (
    <div className="space-y-8">
      {/* Page Intro & Real-Time Indicator */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Operations Overview
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Live metrics synced automatically from Firestore.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 self-start rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 shadow-2xs sm:self-auto">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          <span>Live updates</span>
          {lastUpdated && (
            <span className="border-l border-slate-200 pl-2 text-slate-400">
              {lastUpdated.toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })}
            </span>
          )}
        </div>
      </div>

      {/* Real-Time Stat Cards */}
      <section aria-label="Key Metrics" className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <StatCard
          title="Total Orders"
          value={numberFormatter.format(ordersMetrics.totalOrders)}
          subtitle="All-time orders recorded"
          tone="sky"
          loading={ordersLoading}
          error={ordersError}
          icon={
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M15.75 10.5V6a3.75 3.75 0 1 0-7.5 0v4.5m11.356-1.993 1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 0 1-1.12-1.243l1.264-12A1.125 1.125 0 0 1 5.513 7.5h12.974c.576 0 1.059.435 1.119 1.007Z"
              />
            </svg>
          }
        />

        <StatCard
          title="Today's Orders"
          value={numberFormatter.format(ordersMetrics.todaysOrders)}
          subtitle="Placed since midnight"
          tone="indigo"
          loading={ordersLoading}
          error={ordersError}
          icon={
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5"
              />
            </svg>
          }
        />

        <StatCard
          title="Pending Dealers"
          value={numberFormatter.format(dealersMetrics.pendingDealers)}
          subtitle={`${numberFormatter.format(dealersMetrics.totalDealers)} total dealers`}
          tone="amber"
          loading={dealersLoading}
          error={dealersError}
          highlight={!dealersLoading && !dealersError && dealersMetrics.pendingDealers > 0}
          icon={
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772"
              />
            </svg>
          }
        />

        <StatCard
          title="Total Revenue"
          value={formatINR(ordersMetrics.totalRevenue)}
          subtitle="Cumulative order revenue"
          tone="emerald"
          loading={ordersLoading}
          error={ordersError}
          icon={
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 6v12m-3-2.818.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
              />
            </svg>
          }
        />

        <StatCard
          title="Low Stock Products"
          value={numberFormatter.format(productsMetrics.lowStockCount)}
          subtitle={`Stock < ${LOW_STOCK_THRESHOLD} (${numberFormatter.format(productsMetrics.totalProducts)} products)`}
          tone="rose"
          loading={productsLoading}
          error={productsError}
          highlight={!productsLoading && !productsError && productsMetrics.lowStockCount > 0}
          icon={
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z"
              />
            </svg>
          }
        />
      </section>

      {/* Low Stock Watchlist & Quick Navigation */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2">
          <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Low Stock Alert (Stock &lt; {LOW_STOCK_THRESHOLD})
              </h3>
              <p className="text-xs text-slate-500">
                Products requiring restock attention
              </p>
            </div>
            <Link
              href="/products"
              className="text-xs font-semibold text-sky-600 hover:text-sky-700"
            >
              View Products →
            </Link>
          </div>

          <div className="mt-4">
            {productsLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="h-10 animate-pulse rounded-lg bg-slate-100"
                  />
                ))}
              </div>
            ) : productsError ? (
              <p className="rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {productsError}
              </p>
            ) : productsMetrics.totalProducts === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                No products in inventory yet.
              </p>
            ) : productsMetrics.lowStockItems.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                All products currently have sufficient stock ({LOW_STOCK_THRESHOLD}+ units).
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {productsMetrics.lowStockItems.slice(0, 6).map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between py-3 text-sm"
                  >
                    <span className="font-medium text-slate-800">{item.name}</span>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        item.stock <= 5
                          ? "bg-rose-50 text-rose-700"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {item.stock} left
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h3 className="text-base font-semibold text-slate-900">
            Quick Navigation
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Jump directly to operational modules
          </p>

          <div className="mt-4 space-y-2.5">
            {[
              { href: "/orders", label: "Manage Orders", desc: "Inspect & track orders" },
              { href: "/dealers", label: "Review Dealers", desc: "Approve pending partners" },
              { href: "/service", label: "Service Desk", desc: "View support & service tickets" },
              { href: "/products", label: "Product Catalog", desc: "Update stock & pricing" },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 transition-colors hover:border-sky-300 hover:bg-sky-50/40"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-800">{item.label}</p>
                  <p className="text-xs text-slate-500">{item.desc}</p>
                </div>
                <span className="text-slate-400">→</span>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
