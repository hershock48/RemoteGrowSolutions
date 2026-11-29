import type { Metadata } from "next";
import NavProgress from "@/components/NavProgress";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <NavProgress />
    </>
  );
}
