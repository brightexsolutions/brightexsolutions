import type { ReactNode } from "react";

/**
 * First-run state for a team page: says what this page is for and what to do
 * first, as numbered steps with one clear action. Use it when the person has
 * nothing at all yet, not for an empty filter.
 */
export function FirstSteps({
  title,
  intro,
  steps,
  action,
}: {
  title: string;
  intro: string;
  steps: { title: string; body: string }[];
  action: ReactNode;
}) {
  return (
    <div className="rounded-sm border border-border bg-card p-6 sm:p-8">
      <h2 className="font-display text-lg font-bold text-foreground">{title}</h2>
      <p className="text-sm text-muted-foreground mt-1 max-w-xl">{intro}</p>
      <ol className="mt-6 grid gap-4 sm:grid-cols-3">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3 sm:block">
            <span className="shrink-0 inline-flex size-7 items-center justify-center rounded-full bg-brand-gold/15 text-brand-gold font-display font-bold text-sm">
              {i + 1}
            </span>
            <div className="sm:mt-3">
              <p className="text-sm font-semibold text-foreground">{step.title}</p>
              <p className="text-sm text-muted-foreground mt-0.5 leading-relaxed">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-6">{action}</div>
    </div>
  );
}
