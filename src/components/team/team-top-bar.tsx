"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { cn } from "@/lib/utils";

export type TeamNavLink = {
  href: string;
  label: string;
  /** A rendered icon, e.g. <LayoutGrid size={14} />. */
  icon: ReactNode;
  /** Match the path exactly (use for the section's home page). */
  exact?: boolean;
};

/**
 * Top bar shared by the team portals. One row at every width: on a phone the
 * "Brightex:" prefix and the Sign out label drop away and the links scroll
 * sideways rather than wrapping.
 */
export function TeamTopBar({
  section,
  links,
  mark,
}: {
  section: string;
  links: TeamNavLink[];
  /** Replaces the gold "B" square, e.g. a coloured icon for the section. */
  mark?: ReactNode;
}) {
  const pathname = usePathname();

  return (
    <header className="h-14 border-b border-border bg-card flex items-center px-4 sm:px-6 gap-3 sm:gap-4 shrink-0">
      {mark ?? (
        <div className="w-7 h-7 rounded-sm bg-brand-gold flex items-center justify-center shrink-0">
          <span className="text-brand-navy font-bold text-xs font-display">B</span>
        </div>
      )}
      <span className="font-display font-semibold text-foreground text-sm whitespace-nowrap shrink-0">
        <span className="hidden sm:inline">Brightex: </span>
        {section}
      </span>
      <nav
        aria-label={`${section} sections`}
        className="flex items-center gap-1 min-w-0 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {links.map((link) => {
          const active = link.exact
            ? pathname === link.href
            : pathname === link.href || pathname.startsWith(link.href + "/");
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm whitespace-nowrap shrink-0 transition-colors",
                active
                  ? "bg-muted text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              )}
            >
              {link.icon}
              {link.label}
            </Link>
          );
        })}
      </nav>
      <Link
        href="/admin/login"
        aria-label="Sign out"
        className="ml-auto flex items-center gap-1.5 text-muted-foreground hover:text-foreground text-sm transition-colors shrink-0"
      >
        <LogOut size={14} />
        <span className="hidden sm:inline">Sign out</span>
      </Link>
    </header>
  );
}
