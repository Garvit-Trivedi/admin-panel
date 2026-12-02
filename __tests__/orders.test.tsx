import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockOnSnapshot,
  mockUpdateDoc,
  mockRunTransaction,
  mockDoc,
  mockCollection,
  mockQuery,
  mockOrderBy,
} = vi.hoisted(() => ({
  mockOnSnapshot: vi.fn(),
  mockUpdateDoc: vi.fn(),
  mockRunTransaction: vi.fn(),
  mockDoc: vi.fn((_db: unknown, col: string, id: string) => ({ col, id })),
  mockCollection: vi.fn((_db: unknown, col: string) => ({ col })),
  mockQuery: vi.fn((...args: unknown[]) => ({ args })),
  mockOrderBy: vi.fn((field: string, dir: string) => ({ field, dir })),
}));

vi.mock("@/lib/firebase", () => ({
  isFirebaseConfigured: true,
  db: { app: "mock-db" },
}));

vi.mock("firebase/firestore", () => ({
  collection: mockCollection,
  doc: mockDoc,
  onSnapshot: mockOnSnapshot,
  orderBy: mockOrderBy,
  query: mockQuery,
  runTransaction: mockRunTransaction,
  serverTimestamp: vi.fn(() => "SERVER_TIMESTAMP"),
  updateDoc: mockUpdateDoc,
}));

import OrdersPage from "@/app/(dashboard)/orders/page";
import { updateOrderStatus } from "@/lib/orders";

function makeSnapshot(docs: Array<{ id: string; data: Record<string, unknown> }>) {
  return {
    size: docs.length,
    docs: docs.map((d) => ({
      id: d.id,
      data: () => d.data,
    })),
    docChanges: () =>
      docs.map((d) => ({
        type: "added",
        doc: { id: d.id, data: () => d.data },
      })),
  };
}

describe("Orders Page & Order Status Transactions", () => {
  const sampleOrders = [
    {
      id: "ord11111aaaa",
      data: {
        customerName: "Aarav Sharma",
        userRole: "customer",
        items: [{ productId: "prod-1", name: "RO Purifier Pro", quantity: 2, price: 6250 }],
        totalAmount: 12500,
        paymentMethod: "UPI",
        status: "Placed",
        createdAt: new Date("2026-12-01T10:30:00Z"),
      },
    },
    {
      id: "ord22222bbbb",
      data: {
        customerName: "Meera Enterprises",
        userRole: "dealer",
        items: [{ productId: "prod-2", name: "Filter Cartridge", quantity: 5, price: 840 }],
        totalAmount: 4200,
        paymentMethod: "Bank Transfer",
        status: "Confirmed",
        createdAt: new Date("2026-12-02T09:15:00Z"),
      },
    },
    {
      id: "ord33333cccc",
      data: {
        customerName: "Aarav Trading Co",
        userRole: "dealer",
        items: [{ productId: "prod-1", name: "RO Purifier Pro", quantity: 1, price: 12500 }],
        totalAmount: 12500,
        paymentMethod: "Cash",
        status: "Placed",
        createdAt: new Date("2026-12-02T08:00:00Z"),
      },
    },
  ];

  beforeEach(() => {
    mockUpdateDoc.mockReset().mockResolvedValue(undefined);
    mockRunTransaction.mockReset();
    mockOnSnapshot.mockImplementation((_q, onNext) => {
      onNext(makeSnapshot(sampleOrders));
      return vi.fn();
    });
  });

  it("renders order rows from mocked snapshot with formatted totals in ₹", () => {
    render(<OrdersPage />);

    expect(screen.getByText("#ORD11111")).toBeInTheDocument();
    expect(screen.getByText("Aarav Sharma")).toBeInTheDocument();
    expect(screen.getByText("Meera Enterprises")).toBeInTheDocument();
    expect(screen.getAllByText("₹12,500.00").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("₹4,200.00")).toBeInTheDocument();
  });

  it("applies status filter, role filter, and search query together", async () => {
    const user = userEvent.setup();
    render(<OrdersPage />);

    const searchInput = screen.getByLabelText(/search by order id or customer name/i);
    const statusSelect = screen.getByLabelText(/filter by status/i);
    const roleSelect = screen.getByLabelText(/filter by role/i);

    await user.type(searchInput, "Aarav");
    await user.selectOptions(statusSelect, "Placed");
    await user.selectOptions(roleSelect, "Dealer");

    // Only "Aarav Trading Co" (Dealer + Placed + matches "Aarav") should remain visible
    expect(screen.getByText("Aarav Trading Co")).toBeInTheDocument();
    expect(screen.queryByText("Aarav Sharma")).not.toBeInTheDocument();
    expect(screen.queryByText("Meera Enterprises")).not.toBeInTheDocument();
    expect(screen.getByText("1 of 3 orders")).toBeInTheDocument();
  });

  it("calls updateDoc with exact status string when changing status", async () => {
    const user = userEvent.setup();
    render(<OrdersPage />);

    const rowDropdown = screen.getByLabelText("Update status for order ORD11111");
    await user.selectOptions(rowDropdown, "Confirmed");

    await waitFor(() => {
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        { col: "orders", id: "ord11111aaaa" },
        expect.objectContaining({ status: "Confirmed" })
      );
    });
  });

  it("restores stock in a transaction when cancelling an order, and does not restore twice", async () => {
    const store: Record<string, Record<string, unknown>> = {
      "orders/ord-cancel-1": {
        status: "Placed",
        items: [
          { productId: "prod-1", name: "RO Purifier Pro", quantity: 2 },
          { productId: "prod-2", name: "Filter Cartridge", quantity: 3 },
        ],
      },
      "products/prod-1": { name: "RO Purifier Pro", stock: 10 },
      "products/prod-2": { name: "Filter Cartridge", stock: 5 },
    };

    const txUpdateSpy = vi.fn(
      (ref: { col: string; id: string }, patch: Record<string, unknown>) => {
        const key = `${ref.col}/${ref.id}`;
        store[key] = { ...store[key], ...patch };
      }
    );

    mockRunTransaction.mockImplementation(async (_db, callback) => {
      const tx = {
        get: vi.fn(async (ref: { col: string; id: string }) => {
          const data = store[`${ref.col}/${ref.id}`];
          return {
            exists: () => Boolean(data),
            data: () => data,
          };
        }),
        update: txUpdateSpy,
      };
      return callback(tx);
    });

    // First cancel: restores stock for prod-1 (+2 -> 12) and prod-2 (+3 -> 8)
    await updateOrderStatus("ord-cancel-1", "Cancelled");

    expect(store["products/prod-1"].stock).toBe(12);
    expect(store["products/prod-2"].stock).toBe(8);
    expect(store["orders/ord-cancel-1"].status).toBe("Cancelled");
    expect(store["orders/ord-cancel-1"].stockRestored).toBe(true);
    expect(txUpdateSpy).toHaveBeenCalledTimes(3);

    // Second cancel attempt: must NOT restore stock again
    txUpdateSpy.mockClear();
    await updateOrderStatus("ord-cancel-1", "Cancelled");

    expect(store["products/prod-1"].stock).toBe(12);
    expect(store["products/prod-2"].stock).toBe(8);
    expect(txUpdateSpy).not.toHaveBeenCalled();

    // Even if status were somehow flipped back to Confirmed and cancelled again, stockRestored prevents double restore
    store["orders/ord-cancel-1"].status = "Confirmed";
    await updateOrderStatus("ord-cancel-1", "Cancelled");

    expect(store["products/prod-1"].stock).toBe(12);
    expect(store["products/prod-2"].stock).toBe(8);
    expect(store["orders/ord-cancel-1"].status).toBe("Cancelled");
  });

  it("opens detail drawer on row click and cancels via transaction", async () => {
    const user = userEvent.setup();
    mockRunTransaction.mockImplementation(async (_db, callback) => {
      const tx = {
        get: vi.fn(async (ref: { col: string; id: string }) => ({
          exists: () => true,
          data: () =>
            ref.col === "orders"
              ? sampleOrders[0].data
              : { name: "RO Purifier Pro", stock: 10 },
        })),
        update: vi.fn(),
      };
      return callback(tx);
    });

    render(<OrdersPage />);

    await user.click(screen.getByText("Aarav Sharma"));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Order #ORD11111")).toBeInTheDocument();

    const drawerStatusSelect = within(dialog).getByLabelText(/order status/i);
    await user.selectOptions(drawerStatusSelect, "Cancelled");

    await waitFor(() => {
      expect(mockRunTransaction).toHaveBeenCalledTimes(1);
    });
  });
});
