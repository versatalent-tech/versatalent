import type React from "react";
import { Header } from "./Header";
import { Footer } from "./Footer";
import { AutoReveal } from "@/components/motion/AutoReveal";

export function MainLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex-1 pt-20">{children}</main>
      <Footer />
      <AutoReveal />
    </div>
  );
}
