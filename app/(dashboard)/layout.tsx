import React from "react";
import { DashboardShell } from "@/components/DashboardShell";

/**
 * Layout shared by all authenticated admin pages (Dashboard, Orders, Dealers, Service Desk, Products).
 */
export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <DashboardShell>{children}</DashboardShell>;
}

