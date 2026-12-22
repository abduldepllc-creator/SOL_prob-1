import { Badge } from "@/components/ui/badge";
import type { ConnectionStatus } from "@/domain/connections/types";

import { STATUS_LABELS } from "../labels";

export function ConnectionStatusBadge({ status }: { status: ConnectionStatus }) {
  return (
    <Badge variant={status === "active" ? "success" : "muted"}>
      <span
        aria-hidden="true"
        className={status === "active" ? "size-1.5 rounded-full bg-success" : "size-1.5 rounded-full bg-muted-foreground/60"}
      />
      {STATUS_LABELS[status]}
    </Badge>
  );
}
