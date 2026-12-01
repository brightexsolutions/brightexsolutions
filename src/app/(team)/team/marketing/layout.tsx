import type { ReactNode } from "react";
import { CalendarDays, LayoutGrid } from "lucide-react";
import { TeamTopBar } from "@/components/team/team-top-bar";

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="h-screen flex flex-col bg-background overflow-hidden">
      <TeamTopBar
        section="Marketing"
        links={[
          { href: "/team/marketing", label: "Content", icon: <LayoutGrid size={14} />, exact: true },
          { href: "/team/marketing/calendar", label: "Post Schedule", icon: <CalendarDays size={14} /> },
        ]}
      />
      <main className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">{children}</div>
      </main>
    </div>
  );
}
