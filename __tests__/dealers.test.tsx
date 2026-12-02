import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockOnSnapshot,
  mockUpdateDoc,
  mockDoc,
  mockCollection,
  mockQuery,
  mockWhere,
} = vi.hoisted(() => ({
  mockOnSnapshot: vi.fn(),
  mockUpdateDoc: vi.fn(),
  mockDoc: vi.fn((_db: unknown, col: string, id: string) => ({ col, id })),
  mockCollection: vi.fn((_db: unknown, col: string) => ({ col })),
  mockQuery: vi.fn((...args: unknown[]) => ({ args })),
  mockWhere: vi.fn((field: string, op: string, value: unknown) => ({
    field,
    op,
    value,
  })),
}));

vi.mock("@/lib/firebase", () => ({
  isFirebaseConfigured: true,
  db: { app: "mock-db" },
}));

vi.mock("firebase/firestore", () => ({
  collection: mockCollection,
  doc: mockDoc,
  onSnapshot: mockOnSnapshot,
  query: mockQuery,
  serverTimestamp: vi.fn(() => "SERVER_TIMESTAMP"),
  updateDoc: mockUpdateDoc,
  where: mockWhere,
}));

import DealersPage from "@/app/(dashboard)/dealers/page";

describe("Dealers Page", () => {
  const dealerDocs = [
    {
      id: "dealer-pending-1",
      data: {
        name: "AquaPure Distributors",
        email: "pending@aquapure.in",
        role: "dealer",
        approved: false,
        status: "pending",
        createdAt: new Date("2026-12-02T09:00:00Z"),
      },
    },
    {
      id: "dealer-approved-1",
      data: {
        name: "Crystal Water Co",
        email: "approved@crystal.in",
        role: "dealer",
        approved: true,
        status: "approved",
        createdAt: new Date("2026-12-01T09:00:00Z"),
      },
    },
    {
      id: "dealer-rejected-1",
      data: {
        name: "Shady Pipes Ltd",
        email: "rejected@shady.in",
        role: "dealer",
        approved: false,
        status: "rejected",
        createdAt: new Date("2026-11-30T09:00:00Z"),
      },
    },
  ];

  beforeEach(() => {
    mockUpdateDoc.mockReset().mockResolvedValue(undefined);
    mockOnSnapshot.mockImplementation((_q, onNext) => {
      onNext({
        size: dealerDocs.length,
        docs: dealerDocs.map((d) => ({
          id: d.id,
          data: () => d.data,
        })),
      });
      return vi.fn();
    });
  });

  it("shows only pending/unapproved dealers under Pending tab and sets approved=true on Approve", async () => {
    const user = userEvent.setup();
    render(<DealersPage />);

    // Pending tab is selected by default
    expect(screen.getByText("AquaPure Distributors")).toBeInTheDocument();
    expect(screen.getByText("pending@aquapure.in")).toBeInTheDocument();
    expect(screen.queryByText("Crystal Water Co")).not.toBeInTheDocument();
    expect(screen.queryByText("Shady Pipes Ltd")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Approve" }));

    await waitFor(() => {
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        { col: "users", id: "dealer-pending-1" },
        expect.objectContaining({
          approved: true,
          status: "approved",
        })
      );
    });
  });

  it("sets approved=false and status='rejected' on Reject", async () => {
    const user = userEvent.setup();
    render(<DealersPage />);

    await user.click(screen.getByRole("button", { name: "Reject" }));

    await waitFor(() => {
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        { col: "users", id: "dealer-pending-1" },
        expect.objectContaining({
          approved: false,
          status: "rejected",
        })
      );
    });
  });
});

