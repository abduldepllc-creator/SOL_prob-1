import { Gauge, History, PencilLine, PlugZap, ReceiptText } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/feedback/states";
import { formatRelativeDate } from "@/lib/utils/format";
import type { ActivityItem } from "@/services/dashboard-service";

const ICONS = {
  connection_added: PlugZap,
  connection_updated: PencilLine,
  reading_added: Gauge,
  bill_added: ReceiptText,
} as const;

export function RecentActivity({ items }: { items: ActivityItem[] }) {
  if (items.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="No activity yet"
        description="Changes to your connections, readings and bills will appear here."
        className="border-0 py-8 shadow-none"
      />
    );
  }
  return (
    <ol className="space-y-1">
      {items.map((item) => {
        const Icon = ICONS[item.kind];
        return (
          <li key={item.id}>
            <Link
              href={item.href}
              className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{item.title}</span>
                <time dateTime={item.occurredAt} className="block text-xs text-muted-foreground">
                  {formatRelativeDate(item.occurredAt)}
                </time>
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
