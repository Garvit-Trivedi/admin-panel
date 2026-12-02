import {
  DocumentData,
  doc,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  firstNonEmptyString,
  formatDateTime,
  formatINR,
  parseFirestoreDate,
  toNumericValue,
} from "@/lib/firestoreUtils";

export const ORDER_STATUSES = [
  "Placed",
  "Confirmed",
  "Shipped",
  "Delivered",
  "Cancelled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type CustomerRole = "Customer" | "Dealer";

export interface OrderItem {
  productId: string | null;
  name: string;
  quantity: number;
  price: number | null;
  imageUrl: string | null;
}

export interface OrderAddress {
  recipientName: string | null;
  phone: string | null;
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  formatted: string | null;
}

export interface PaymentInfo {
  method: string;
  status: string | null;
  transactionId: string | null;
}

export interface OrderRecord {
  id: string;
  shortId: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  role: CustomerRole;
  items: OrderItem[];
  itemsCount: number;
  total: number;
  status: OrderStatus;
  createdAt: Date | null;
  address: OrderAddress;
  payment: PaymentInfo;
}

export { formatINR, formatDateTime as formatOrderDateTime };

function normalizeStatus(rawStatus: unknown): OrderStatus {
  if (typeof rawStatus === "string") {
    const lower = rawStatus.trim().toLowerCase();
    const matched = ORDER_STATUSES.find((s) => s.toLowerCase() === lower);
    if (matched) return matched;
  }
  return "Placed";
}

function normalizeRole(data: DocumentData): CustomerRole {
  const rawRole = firstNonEmptyString(
    data.userRole,
    data.role,
    data.customerRole,
    data.customerType,
    data.accountType
  );
  if (rawRole && rawRole.toLowerCase().includes("dealer")) {
    return "Dealer";
  }
  if (data.isDealer === true) {
    return "Dealer";
  }
  return "Customer";
}

function normalizeItems(rawItems: unknown): OrderItem[] {
  if (!Array.isArray(rawItems)) return [];

  return rawItems.map((entry, index) => {
    const item =
      typeof entry === "object" && entry !== null
        ? (entry as Record<string, unknown>)
        : {};

    const productId = firstNonEmptyString(
      item.productId,
      item.product_id,
      item.id
    );
    const name =
      firstNonEmptyString(
        item.name,
        item.productName,
        item.title,
        item.label
      ) ?? `Item ${index + 1}`;
    const quantity = Math.max(
      0,
      Math.floor(toNumericValue(item.quantity ?? item.qty ?? item.count) ?? 1)
    );
    const price = toNumericValue(
      item.price ?? item.unitPrice ?? item.salePrice ?? item.amount
    );
    const imageUrl = firstNonEmptyString(
      item.imageUrl,
      item.image,
      item.img,
      item.thumbnail,
      item.photoUrl,
      Array.isArray(item.images) ? item.images[0] : null
    );

    return {
      productId,
      name,
      quantity,
      price,
      imageUrl,
    };
  });
}

function normalizeAddress(data: DocumentData): OrderAddress {
  const rawAddress =
    data.shippingAddress ?? data.deliveryAddress ?? data.address;

  if (typeof rawAddress === "string") {
    return {
      recipientName: firstNonEmptyString(data.customerName, data.userName, data.name),
      phone: firstNonEmptyString(data.customerPhone, data.phone),
      line1: null,
      line2: null,
      city: null,
      state: null,
      postalCode: null,
      formatted: rawAddress.trim() || null,
    };
  }

  const addr =
    typeof rawAddress === "object" && rawAddress !== null
      ? (rawAddress as Record<string, unknown>)
      : {};

  const line1 = firstNonEmptyString(
    addr.line1,
    addr.addressLine1,
    addr.street,
    addr.address,
    addr.houseNo
  );
  const line2 = firstNonEmptyString(
    addr.line2,
    addr.addressLine2,
    addr.landmark,
    addr.area
  );
  const city = firstNonEmptyString(addr.city, addr.town);
  const state = firstNonEmptyString(addr.state, addr.region);
  const postalCode = firstNonEmptyString(
    addr.postalCode,
    addr.pincode,
    addr.pinCode,
    addr.zip,
    addr.zipCode
  );
  const formatted = firstNonEmptyString(addr.fullAddress, addr.formatted);

  return {
    recipientName: firstNonEmptyString(
      addr.name,
      addr.fullName,
      addr.recipientName,
      data.customerName,
      data.userName
    ),
    phone: firstNonEmptyString(
      addr.phone,
      addr.phoneNumber,
      addr.mobile,
      data.customerPhone,
      data.phone
    ),
    line1,
    line2,
    city,
    state,
    postalCode,
    formatted,
  };
}

function normalizePayment(data: DocumentData): PaymentInfo {
  const nested =
    typeof data.payment === "object" && data.payment !== null
      ? (data.payment as Record<string, unknown>)
      : {};

  const method =
    firstNonEmptyString(
      data.paymentMethod,
      data.paymentMode,
      nested.method,
      nested.mode,
      data.paymentType
    ) ?? "N/A";

  const status = firstNonEmptyString(
    data.paymentStatus,
    nested.status,
    data.isPaid === true ? "Paid" : data.isPaid === false ? "Pending" : null
  );

  const transactionId = firstNonEmptyString(
    data.transactionId,
    data.paymentId,
    data.razorpayPaymentId,
    nested.transactionId,
    nested.paymentId
  );

  return {
    method,
    status,
    transactionId,
  };
}

/**
 * Converts a raw Firestore order document into a typed OrderRecord.
 */
export function normalizeOrder(id: string, data: DocumentData): OrderRecord {
  const items = normalizeItems(data.items ?? data.orderItems ?? data.products);
  const itemsCount =
    items.length > 0
      ? items.reduce((sum, item) => sum + item.quantity, 0)
      : Math.max(0, Math.floor(toNumericValue(data.itemsCount) ?? 0));

  const address = normalizeAddress(data);
  const customerName =
    firstNonEmptyString(
      data.customerName,
      data.userName,
      data.buyerName,
      data.dealerName,
      data.name,
      address.recipientName
    ) ?? "Unknown Customer";

  const shortId =
    firstNonEmptyString(data.orderNumber, data.orderCode) ??
    id.slice(0, 8).toUpperCase();

  const total =
    toNumericValue(
      data.totalAmount ??
        data.total ??
        data.amount ??
        data.grandTotal ??
        data.price
    ) ?? 0;

  return {
    id,
    shortId,
    customerName,
    customerEmail: firstNonEmptyString(data.customerEmail, data.userEmail, data.email),
    customerPhone: firstNonEmptyString(
      data.customerPhone,
      data.userPhone,
      data.phone,
      address.phone
    ),
    role: normalizeRole(data),
    items,
    itemsCount,
    total,
    status: normalizeStatus(data.status),
    createdAt: parseFirestoreDate(
      data.createdAt ?? data.orderDate ?? data.timestamp ?? data.date
    ),
    address,
    payment: normalizePayment(data),
  };
}

/**
 * Updates an order's status in Firestore.
 * When transitioning to "Cancelled", atomically sets status and restores product stock in a transaction.
 */
export async function updateOrderStatus(
  orderId: string,
  newStatus: OrderStatus
): Promise<void> {
  if (!db) {
    throw new Error("Firestore is not initialized.");
  }

  const orderRef = doc(db, "orders", orderId);

  if (newStatus !== "Cancelled") {
    await updateDoc(orderRef, {
      status: newStatus,
      updatedAt: serverTimestamp(),
    });
    return;
  }

  await runTransaction(db, async (transaction) => {
    const orderSnap = await transaction.get(orderRef);
    if (!orderSnap.exists()) {
      throw new Error("This order no longer exists.");
    }

    const orderData = orderSnap.data();
    const currentStatus = normalizeStatus(orderData.status);

    // Avoid restoring stock twice if the order is already cancelled or stock was already restored.
    if (currentStatus === "Cancelled" || orderData.stockRestored === true) {
      if (currentStatus !== "Cancelled") {
        transaction.update(orderRef, {
          status: "Cancelled",
          updatedAt: serverTimestamp(),
        });
      }
      return;
    }

    const items = normalizeItems(
      orderData.items ?? orderData.orderItems ?? orderData.products
    );

    // Aggregate quantities per productId so each product doc is read & updated once.
    const quantityByProductId = new Map<string, number>();
    for (const item of items) {
      if (item.productId && item.quantity > 0) {
        quantityByProductId.set(
          item.productId,
          (quantityByProductId.get(item.productId) ?? 0) + item.quantity
        );
      }
    }

    // Firestore requires all transaction reads before any writes.
    const productEntries = Array.from(quantityByProductId.entries());
    const productRefs = productEntries.map(([productId]) =>
      doc(db, "products", productId)
    );
    const productSnaps = await Promise.all(
      productRefs.map((ref) => transaction.get(ref))
    );

    productSnaps.forEach((productSnap, index) => {
      if (!productSnap.exists()) return;
      const productRef = productRefs[index];
      const restoreQty = productEntries[index][1];
      const productData = productSnap.data();

      const stockField =
        productData.stock !== undefined
          ? "stock"
          : productData.quantity !== undefined
            ? "quantity"
            : "stock";
      const currentStock = toNumericValue(productData[stockField]) ?? 0;

      transaction.update(productRef, {
        [stockField]: currentStock + restoreQty,
        updatedAt: serverTimestamp(),
      });
    });

    transaction.update(orderRef, {
      status: "Cancelled",
      stockRestored: true,
      updatedAt: serverTimestamp(),
    });
  });
}

