"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { getToken, setToken } from "@/lib/api";

const links = [
  { href: "/", label: "Human Interface" },
  { href: "/hi", label: "HI Agent" },
  { href: "/ai", label: "AI Execution" },
  { href: "/governance", label: "Governance Layer" },
  { href: "/auditor", label: "Auditor" },
  { href: "/activity", label: "Agent Activity" },
  { href: "/development", label: "Development" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!getToken()) router.replace("/login");
  }, [router]);

  return (
    <div className="shell">
      <aside className="nav">
        <div className="brand">
          HAI
          <span>Local four-agent control plane</span>
        </div>
        {links.map((link) => (
          <Link key={link.href} href={link.href} className={pathname === link.href ? "active" : ""}>
            {link.label}
          </Link>
        ))}
        <button
          className="link"
          onClick={() => {
            setToken(null);
            router.replace("/login");
          }}
        >
          Sign out
        </button>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
