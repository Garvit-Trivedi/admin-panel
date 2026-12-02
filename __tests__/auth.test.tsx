import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockReplace,
  mockPathname,
  mockSignInWithEmailAndPassword,
  mockSignOut,
  mockOnAuthStateChanged,
  mockGetDoc,
  mockDoc,
} = vi.hoisted(() => ({
  mockReplace: vi.fn(),
  mockPathname: { current: "/login" },
  mockSignInWithEmailAndPassword: vi.fn(),
  mockSignOut: vi.fn(),
  mockOnAuthStateChanged: vi.fn(),
  mockGetDoc: vi.fn(),
  mockDoc: vi.fn((_db: unknown, col: string, id: string) => ({ col, id })),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname.current,
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));

vi.mock("@/lib/firebase", () => ({
  isFirebaseConfigured: true,
  auth: { app: "mock-auth" },
  db: { app: "mock-db" },
}));

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: mockOnAuthStateChanged,
  signInWithEmailAndPassword: mockSignInWithEmailAndPassword,
  signOut: mockSignOut,
}));

vi.mock("firebase/firestore", () => ({
  doc: mockDoc,
  getDoc: mockGetDoc,
}));

import { AuthProvider } from "@/context/AuthContext";
import LoginPage from "@/app/login/page";

describe("Authentication & Route Protection", () => {
  beforeEach(() => {
    mockPathname.current = "/login";
    mockReplace.mockReset();
    mockSignInWithEmailAndPassword.mockReset();
    mockSignOut.mockReset().mockResolvedValue(undefined);
    mockGetDoc.mockReset();
    mockOnAuthStateChanged.mockImplementation((_auth, callback) => {
      callback(null);
      return vi.fn();
    });
  });

  it("signs out non-admin users on login and displays 'Access denied'", async () => {
    const user = userEvent.setup();

    mockSignInWithEmailAndPassword.mockResolvedValue({
      user: { uid: "dealer-uid-1", email: "dealer@example.com" },
    });
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ role: "dealer", name: "Test Dealer" }),
    });

    render(
      <AuthProvider>
        <LoginPage />
      </AuthProvider>
    );

    await user.type(screen.getByLabelText(/email address/i), "dealer@example.com");
    await user.type(screen.getByLabelText(/password/i), "secret123");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Access denied");
    expect(mockReplace).not.toHaveBeenCalledWith("/");
  });

  it("redirects unauthenticated user visiting /orders to /login and hides protected UI", async () => {
    mockPathname.current = "/orders";

    render(
      <AuthProvider>
        <div>Protected Orders Content</div>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/login");
    });

    expect(
      screen.queryByText("Protected Orders Content")
    ).not.toBeInTheDocument();
  });

  it("renders protected UI when authenticated user has role === 'admin'", async () => {
    mockPathname.current = "/orders";
    mockOnAuthStateChanged.mockImplementation((_auth, callback) => {
      callback({ uid: "admin-uid-1", email: "admin@example.com" });
      return vi.fn();
    });
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ role: "admin", name: "Super Admin" }),
    });

    render(
      <AuthProvider>
        <div>Protected Orders Content</div>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByText("Protected Orders Content")).toBeInTheDocument();
    });

    expect(mockReplace).not.toHaveBeenCalledWith("/login");
  });
});

