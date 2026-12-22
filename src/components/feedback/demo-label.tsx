import { FlaskConical } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * The single, consistent way to mark demonstration / illustrative figures.
 * Violet + dashed outline is reserved for this purpose across the product.
 */
export function IllustrativeBadge({
  label = "Illustrative",
  explanation = "Example figures for demonstration. Not based on your meter, your bill or any official tariff.",
  className,
}: {
  label?: string;
  explanation?: string;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="demo" className={cn("cursor-help", className)} tabIndex={0}>
          <FlaskConical aria-hidden="true" />
          {label}
        </Badge>
      </TooltipTrigger>
      <TooltipContent className="max-w-64 text-pretty">{explanation}</TooltipContent>
    </Tooltip>
  );
}

export function DemoNotice({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role="note"
      className={cn(
        "flex gap-3 rounded-xl border border-dashed border-demo/35 bg-demo-soft px-4 py-3 text-sm",
        className,
      )}
    >
      <FlaskConical className="mt-0.5 size-4 shrink-0 text-demo" aria-hidden="true" />
      <div className="space-y-0.5">
        <p className="font-semibold text-demo">{title}</p>
        <p className="text-pretty text-foreground/75">{children}</p>
      </div>
    </div>
  );
}
