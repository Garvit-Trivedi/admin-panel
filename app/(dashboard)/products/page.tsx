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
  formatINR,
  toNumericValue,
} from "@/lib/firestoreUtils";
import { ActionBanner, ActionBannerState } from "@/components/ActionBanner";
import { LiveBadge } from "@/components/LiveBadge";

const LOW_STOCK_THRESHOLD = 15;
const FIREBASE_CONFIG_ERROR =
  "Firebase is not configured. Check NEXT_PUBLIC_FIREBASE_* environment variables.";

interface ProductRecord {
  id: string;
  name: string;
  category: string;
  imageUrl: string | null;
  retailPrice: number;
  wholesalePrice: number;
  stock: number;
  retailField: "retailPrice" | "price";
  wholesaleField: "wholesalePrice" | "dealerPrice";
  stockField: "stock" | "quantity";
}

interface EditDraft {
  retailPrice: string;
  wholesalePrice: string;
  stock: string;
}

function ProductThumbnail({
  imageUrl,
  name,
}: {
  imageUrl: string | null;
  name: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  if (!imageUrl || imgFailed) {
    return (
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-400">
        <svg
          className="h-5 w-5"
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
      src={imageUrl}
      alt={name}
      onError={() => setImgFailed(true)}
      className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 bg-white object-cover"
    />
  );
}

/**
 * Real-time Products catalog page supporting inline price and stock editing via updateDoc.
 */
export default function ProductsPage() {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);
  const [error, setError] = useState<string | null>(
    isFirebaseConfigured ? null : FIREBASE_CONFIG_ERROR
  );

  // Inline editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EditDraft>({
    retailPrice: "",
    wholesalePrice: "",
    stock: "",
  });
  const [savingId, setSavingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<ActionBannerState | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured || !db) {
      return;
    }

    const unsubscribe = onSnapshot(
      collection(db, "products"),
      (snapshot) => {
        const parsed = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();

          const retailField: ProductRecord["retailField"] =
            data.retailPrice !== undefined
              ? "retailPrice"
              : data.price !== undefined
                ? "price"
                : "retailPrice";
          const wholesaleField: ProductRecord["wholesaleField"] =
            data.wholesalePrice !== undefined
              ? "wholesalePrice"
              : data.dealerPrice !== undefined
                ? "dealerPrice"
                : "wholesalePrice";
          const stockField: ProductRecord["stockField"] =
            data.stock !== undefined
              ? "stock"
              : data.quantity !== undefined
                ? "quantity"
                : "stock";

          return {
            id: docSnap.id,
            name:
              firstNonEmptyString(data.name, data.title, data.productName) ??
              `Product #${docSnap.id.slice(0, 6)}`,
            category:
              firstNonEmptyString(data.category, data.type, data.group) ??
              "Uncategorized",
            imageUrl: firstNonEmptyString(
              data.imageUrl,
              data.image,
              data.thumbnail,
              data.photoUrl,
              Array.isArray(data.images) ? data.images[0] : null
            ),
            retailPrice:
              toNumericValue(
                data.retailPrice ?? data.price ?? data.mrp
              ) ?? 0,
            wholesalePrice:
              toNumericValue(
                data.wholesalePrice ?? data.dealerPrice ?? data.bulkPrice
              ) ?? 0,
            stock: toNumericValue(data.stock ?? data.quantity) ?? 0,
            retailField,
            wholesaleField,
            stockField,
          };
        });

        parsed.sort((a, b) => a.name.localeCompare(b.name));

        setProducts(parsed);
        setError(null);
        setLoading(false);
      },
      (err) => {
        console.error("Products onSnapshot error:", err);
        setError(
          getFriendlyFirebaseError(
            err,
            "Unable to load products. Please check your connection or permissions."
          )
        );
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => set.add(p.category));
    return ["All", ...Array.from(set).sort()];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const queryText = searchQuery.trim().toLowerCase();
    return products.filter((product) => {
      if (categoryFilter !== "All" && product.category !== categoryFilter) {
        return false;
      }
      if (!queryText) return true;
      return (
        product.name.toLowerCase().includes(queryText) ||
        product.category.toLowerCase().includes(queryText)
      );
    });
  }, [products, categoryFilter, searchQuery]);

  const startEditing = (product: ProductRecord) => {
    setBanner(null);
    setEditingId(product.id);
    setDraft({
      retailPrice: String(product.retailPrice),
      wholesalePrice: String(product.wholesalePrice),
      stock: String(product.stock),
    });
  };

  const cancelEditing = () => {
    setEditingId(null);
  };

  const saveEdit = async (product: ProductRecord) => {
    if (!db) return;

    const hasBlankField =
      draft.retailPrice.trim() === "" ||
      draft.wholesalePrice.trim() === "" ||
      draft.stock.trim() === "";

    const nextRetail = Number(draft.retailPrice);
    const nextWholesale = Number(draft.wholesalePrice);
    const nextStock = Number(draft.stock);

    if (
      hasBlankField ||
      !Number.isFinite(nextRetail) ||
      nextRetail < 0 ||
      !Number.isFinite(nextWholesale) ||
      nextWholesale < 0 ||
      !Number.isFinite(nextStock) ||
      nextStock < 0 ||
      !Number.isInteger(nextStock)
    ) {
      setBanner({
        type: "error",
        message:
          "Please enter valid non-negative prices and a whole number for stock.",
      });
      return;
    }

    setBanner(null);
    setSavingId(product.id);

    try {
      await updateDoc(doc(db, "products", product.id), {
        [product.retailField]: nextRetail,
        [product.wholesaleField]: nextWholesale,
        [product.stockField]: nextStock,
        updatedAt: serverTimestamp(),
      });

      setEditingId(null);
      setBanner({
        type: "success",
        message: `Updated ${product.name} pricing and stock.`,
      });
    } catch (err) {
      console.error("Failed to update product:", err);
      setBanner({
        type: "error",
        message: getFriendlyFirebaseError(
          err,
          `Could not update ${product.name}. Please try again.`
        ),
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleDraftKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement>,
    product: ProductRecord
  ) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void saveEdit(product);
    } else if (event.key === "Escape") {
      cancelEditing();
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Products
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Manage catalog pricing and inventory stock levels inline.
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <LiveBadge />
          {!loading && (
            <span className="text-xs font-medium text-slate-500">
              {filteredProducts.length} of {products.length} products
            </span>
          )}
        </div>
      </div>

      <ActionBanner banner={banner} onDismiss={() => setBanner(null)} />

      {/* Search & Category Filter */}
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
              placeholder="Search products by name or category..."
              aria-label="Search products"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>

          <div className="md:col-span-4">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            >
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category === "All" ? "All Categories" : category}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Products Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {loading ? (
          <div className="space-y-3 p-6" aria-label="Loading products">
            {[1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="h-14 animate-pulse rounded-lg bg-slate-100"
              />
            ))}
          </div>
        ) : error ? (
          <div className="p-8 text-center">
            <p className="mx-auto max-w-md rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
              {error}
            </p>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-semibold text-slate-800">
              No products found
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {searchQuery.trim() || categoryFilter !== "All"
                ? "Try clearing your search or changing the category filter."
                : "Products added to Firestore will appear here automatically."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3.5">
                    Product
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Category
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Retail Price
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Wholesale Price
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Stock
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredProducts.map((product) => {
                  const isEditing = editingId === product.id;
                  const isSaving = savingId === product.id;
                  const isLowStock = product.stock < LOW_STOCK_THRESHOLD;

                  return (
                    <tr key={product.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <ProductThumbnail
                            key={product.imageUrl ?? "no-img"}
                            imageUrl={product.imageUrl}
                            name={product.name}
                          />
                          <div>
                            <p className="font-semibold text-slate-900">
                              {product.name}
                            </p>
                            <p className="font-mono text-[11px] text-slate-400">
                              {product.id}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          {product.category}
                        </span>
                      </td>

                      {/* Retail Price */}
                      <td className="whitespace-nowrap px-4 py-3.5 font-medium text-slate-900">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            disabled={isSaving}
                            value={draft.retailPrice}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                retailPrice: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => handleDraftKeyDown(e, product)}
                            aria-label={`Retail price for ${product.name}`}
                            className="w-28 rounded-lg border border-sky-400 bg-white px-2.5 py-1 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                          />
                        ) : (
                          formatINR(product.retailPrice)
                        )}
                      </td>

                      {/* Wholesale Price */}
                      <td className="whitespace-nowrap px-4 py-3.5 font-medium text-slate-900">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            disabled={isSaving}
                            value={draft.wholesalePrice}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                wholesalePrice: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => handleDraftKeyDown(e, product)}
                            aria-label={`Wholesale price for ${product.name}`}
                            className="w-28 rounded-lg border border-sky-400 bg-white px-2.5 py-1 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                          />
                        ) : (
                          formatINR(product.wholesalePrice)
                        )}
                      </td>

                      {/* Stock */}
                      <td className="whitespace-nowrap px-4 py-3.5">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            step="1"
                            disabled={isSaving}
                            value={draft.stock}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                stock: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => handleDraftKeyDown(e, product)}
                            aria-label={`Stock for ${product.name}`}
                            className="w-24 rounded-lg border border-sky-400 bg-white px-2.5 py-1 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                          />
                        ) : (
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                              isLowStock
                                ? "bg-rose-50 text-rose-700 ring-rose-200"
                                : "bg-emerald-50 text-emerald-700 ring-emerald-200"
                            }`}
                          >
                            {product.stock} units
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => void saveEdit(product)}
                              className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {isSaving ? "Saving..." : "Save"}
                            </button>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={cancelEditing}
                              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-60"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEditing(product)}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                          >
                            Edit
                          </button>
                        )}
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
