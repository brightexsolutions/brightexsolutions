import type { ReactNode } from "react";
import { CalendarDays, Wallet } from "lucide-react";
import { ConfirmProvider } from "@/components/admin/confirm-dialog";
import { TeamTopBar } from "@/components/team/team-top-bar";

export default function FinanceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="h-screen flex flex-col bg-background overflow-hidden">
      <TeamTopBar
        section="Finance"
        links={[
          { href: "/team/finance", label: "Books", icon: <Wallet size={14} />, exact: true },
          { href: "/team/finance/calendar", label: "Renewals", icon: <CalendarDays size={14} /> },
        ]}
      />
      <main className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <ConfirmProvider>{children}</ConfirmProvider>
        </div>
      </main>
    </div>
  );
}
