import React from "react";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockOnSnapshot, mockCollection, mockQuery, mockWhere } = vi.hoisted(
  () => ({
    mockOnSnapshot: vi.fn(),
    mockCollection: vi.fn((_db: unknown, col: string) => ({ col })),
    mockQuery: vi.fn((target: { col: string }) => ({
      col: target.col,
      isQuery: true,
    })),
    mockWhere: vi.fn((field: string, op: string, value: unknown) => ({
      field,
      op,
      value,
    })),
  })
);

vi.mock("@/lib/firebase", () => ({
  isFirebaseConfigured: true,
  db: { app: "mock-db" },
}));

vi.mock("firebase/firestore", () => ({
  collection: mockCollection,
  onSnapshot: mockOnSnapshot,
  query: mockQuery,
  where: mockWhere,
}));

import DashboardPage from "@/app/(dashboard)/page";

function makeSnap(docs: Array<{ id: string; data: Record<string, unknown> }>) {
  const wrapped = docs.map((d) => ({ id: d.id, data: () => d.data }));
  return {
    size: wrapped.length,
    forEach: (cb: (doc: { id: string; data: () => Record<string, unknown> }) => void) =>
      wrapped.forEach(cb),
  };
}

describe("Dashboard Page Real-Time Stats", () => {
  beforeEach(() => {
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);

    const ordersDocs = [
      { id: "o1", data: { totalAmount: 10000, createdAt: now } },
      { id: "o2", data: { totalAmount: 5500, createdAt: now } },
      { id: "o3", data: { totalAmount: 4500, createdAt: yesterday } },
    ];

    const dealersDocs = [
      { id: "d1", data: { role: "dealer", approved: false, status: "pending" } },
      { id: "d2", data: { role: "dealer", approved: false, status: "pending" } },
      { id: "d3", data: { role: "dealer", approved: true, status: "approved" } },
    ];

    const productsDocs = [
      { id: "p1", data: { name: "Sediment Filter", stock: 4 } },
      { id: "p2", data: { name: "UV Lamp", stock: 14 } },
      { id: "p3", data: { name: "RO Membrane", stock: 15 } },
      { id: "p4", data: { name: "Storage Tank", stock: 30 } },
    ];

    mockOnSnapshot.mockImplementation((target: { col: string }, onNext) => {
      if (target.col === "orders") {
        onNext(makeSnap(ordersDocs));
      } else if (target.col === "users") {
        onNext(makeSnap(dealersDocs));
      } else if (target.col === "products") {
        onNext(makeSnap(productsDocs));
      }
      return vi.fn();
    });
  });

  it("calculates total orders, today's orders, pending dealers, revenue in ₹, and low stock (< 15)", () => {
    render(<DashboardPage />);

    const metricsSection = screen.getByLabelText("Key Metrics");

    const getCard = (title: string) => {
      const heading = within(metricsSection).getByText(title);
      return heading.closest("div.rounded-2xl") as HTMLElement;
    };

    expect(within(getCard("Total Orders")).getByText("3")).toBeInTheDocument();
    expect(within(getCard("Today's Orders")).getByText("2")).toBeInTheDocument();
    expect(within(getCard("Pending Dealers")).getByText("2")).toBeInTheDocument();
    expect(within(getCard("Total Revenue")).getByText("₹20,000.00")).toBeInTheDocument();
    expect(within(getCard("Low Stock Products")).getByText("2")).toBeInTheDocument();

    // Low stock watchlist shows items with stock < 15 (4 and 14), excluding 15 and 30
    expect(screen.getByText("Sediment Filter")).toBeInTheDocument();
    expect(screen.getByText("UV Lamp")).toBeInTheDocument();
    expect(screen.queryByText("RO Membrane")).not.toBeInTheDocument();
  });
});
