import type { ReactNode } from "react";

/** Shared look for the native controls in team dialogs and toolbars. */
export const controlClass =
  "w-full h-9 rounded-sm border border-border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-brand-gold/60 disabled:opacity-60";

export const textareaClass =
  "w-full rounded-sm border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-brand-gold/60 resize-none";

export const primaryButton =
  "inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-sm bg-brand-gold text-brand-navy font-semibold text-sm hover:bg-brand-gold-hover transition-colors whitespace-nowrap disabled:opacity-50";

export const quietButton =
  "inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-sm border border-border text-sm font-medium text-foreground hover:bg-muted transition-colors whitespace-nowrap disabled:opacity-50";

/** A labelled form row. Wraps the control in the label, so no ids are needed. */
export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={className ? `block ${className}` : "block"}>
      <span className="block text-xs font-semibold text-muted-foreground mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted-foreground mt-1 leading-relaxed">{hint}</span>}
    </label>
  );
}

/** Loading, no-access and failed states shared by the team pages. */
export function PageState({
  state,
  what,
  role,
  onRetry,
}: {
  state: "loading" | "forbidden" | "error";
  /** What is being loaded, e.g. "invoices". */
  what: string;
  /** The role this page needs, e.g. "finance". */
  role: string;
  onRetry: () => void;
}) {
  if (state === "loading") {
    return (
      <div className="rounded-sm border border-border bg-card py-14 text-center text-sm text-muted-foreground">
        Loading {what}
      </div>
    );
  }
  return (
    <div className="rounded-sm border border-border bg-card p-6">
      <p className="text-sm font-semibold text-foreground">
        {state === "forbidden" ? `This account is not set up for ${role}.` : `Could not load ${what}.`}
      </p>
      {state === "forbidden" ? (
        <p className="text-sm text-muted-foreground mt-1">
          Sign in with your {role} account, or ask the admin to give this one the {role} role.
        </p>
      ) : (
        <button type="button" onClick={onRetry} className={`${quietButton} mt-3 py-1.5 px-3`}>
          Try again
        </button>
      )}
    </div>
  );
}
