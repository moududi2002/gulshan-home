import type { Metadata } from "next";
import { Suspense } from "react";
import { StaffLoginPage } from "@/components/staff/staff-login-page";

export const metadata: Metadata = { title: "Staff sign in", robots: { index: false } };

export default function LoginPage() {
  return (
    <Suspense>
      <StaffLoginPage surface="support" />
    </Suspense>
  );
}
