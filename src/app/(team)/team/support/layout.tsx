import type { ReactNode } from "react";
import { Headphones, NotebookPen, TrendingUp, Users } from "lucide-react";
import { TeamTopBar } from "@/components/team/team-top-bar";

export default function SupportLayout({ children }: { children: ReactNode }) {
  return (
    <div className="h-screen flex flex-col bg-background overflow-hidden">
      <TeamTopBar
        section="Support"
        mark={
          <div className="w-7 h-7 rounded-sm bg-rose-500 flex items-center justify-center shrink-0">
            <Headphones size={13} className="text-white" />
          </div>
        }
        links={[
          { href: "/team/support", label: "Clients", icon: <Users size={14} />, exact: true },
          { href: "/team/support/pipeline", label: "Pipeline", icon: <TrendingUp size={14} /> },
          { href: "/team/support/comms", label: "Contact log", icon: <NotebookPen size={14} /> },
        ]}
      />
      <main className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">{children}</div>
      </main>
    </div>
  );
}
