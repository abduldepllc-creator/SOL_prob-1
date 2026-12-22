import { CheckCircle2, Circle } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface SetupStep {
  title: string;
  description: string;
  done: boolean;
  href?: string;
  /** Steps that depend on features from a later phase. */
  comingSoon?: boolean;
}

export function SetupChecklist({ steps }: { steps: SetupStep[] }) {
  const completed = steps.filter((s) => s.done).length;
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {completed} of {steps.length} complete
          </span>
        </div>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={completed}
          aria-label="Setup progress"
        >
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(completed / steps.length) * 100}%` }} />
        </div>
      </div>
      <ol className="space-y-3">
        {steps.map((step) => {
          const Icon = step.done ? CheckCircle2 : Circle;
          const content = (
            <>
              <Icon
                className={cn("mt-0.5 size-[18px] shrink-0", step.done ? "text-success" : "text-muted-foreground/60")}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span className={cn("text-sm font-medium", step.done && "text-muted-foreground line-through")}>
                    {step.title}
                  </span>
                  {step.comingSoon ? <Badge variant="muted">Coming soon</Badge> : null}
                </span>
                <span className="block text-xs text-muted-foreground">{step.description}</span>
              </span>
              <span className="sr-only">{step.done ? "(complete)" : "(not complete)"}</span>
            </>
          );
          return (
            <li key={step.title}>
              {step.href && !step.done && !step.comingSoon ? (
                <Link href={step.href} className="flex gap-3 rounded-lg p-1 -m-1 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                  {content}
                </Link>
              ) : (
                <div className="flex gap-3">{content}</div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
