import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HAI — Human AI Interface",
  description: "Human-controlled AI execution with an independent Governance Layer",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
