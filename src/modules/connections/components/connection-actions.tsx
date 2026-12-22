"use client";

import { Eye, Loader2, MoreHorizontal, Pencil, Power, PowerOff, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ConnectionStatus } from "@/domain/connections/types";
import type { FormState } from "@/lib/forms";

import { deleteConnectionAction, setConnectionStatusAction } from "../actions";

function report(result: FormState, router: ReturnType<typeof useRouter>) {
  if (result.status === "success") {
    toast.success(result.message);
    if (result.redirectTo) router.push(result.redirectTo);
  } else if (result.status === "error") {
    toast.error(result.message);
  }
}

/** Confirmation dialog for deleting a connection (controlled). */
export function DeleteConnectionDialog({
  connectionId,
  nickname,
  open,
  onOpenChange,
}: {
  connectionId: string;
  nickname: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{nickname}”?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently removes the connection from your account. In later phases this will also remove its
            readings and bills. This cannot be undone. To keep its history, deactivate it instead.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={(event) => {
              event.preventDefault();
              startTransition(async () => {
                const result = await deleteConnectionAction(connectionId);
                if (result.status === "success") onOpenChange(false);
                report(result, router);
                router.refresh();
              });
            }}
          >
            {pending ? <Loader2 className="animate-spin" /> : <Trash2 />}
            Delete connection
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function useStatusToggle(connectionId: string, status: ConnectionStatus) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const next: ConnectionStatus = status === "active" ? "inactive" : "active";
  const toggle = () =>
    startTransition(async () => {
      report(await setConnectionStatusAction(connectionId, next), router);
      router.refresh();
    });
  return { pending, toggle, next };
}

/** Row/card overflow menu: view, edit, activate/deactivate, delete. */
export function ConnectionRowMenu({
  connectionId,
  nickname,
  status,
}: {
  connectionId: string;
  nickname: string;
  status: ConnectionStatus;
}) {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { pending, toggle, next } = useStatusToggle(connectionId, status);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${nickname}`} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem asChild>
            <Link href={`/connections/${connectionId}`}>
              <Eye /> View details
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/connections/${connectionId}/edit`}>
              <Pencil /> Edit
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={toggle}>
            {next === "active" ? <Power /> : <PowerOff />}
            {next === "active" ? "Activate" : "Deactivate"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDeleteOpen(true)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteConnectionDialog
        connectionId={connectionId}
        nickname={nickname}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
      />
    </>
  );
}

/** Action bar for the connection detail page. */
export function ConnectionDetailActions({
  connectionId,
  nickname,
  status,
}: {
  connectionId: string;
  nickname: string;
  status: ConnectionStatus;
}) {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { pending, toggle, next } = useStatusToggle(connectionId, status);

  return (
    <>
      <Button variant="outline" onClick={toggle} disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : next === "active" ? <Power /> : <PowerOff />}
        {next === "active" ? "Activate" : "Deactivate"}
      </Button>
      <Button asChild variant="outline">
        <Link href={`/connections/${connectionId}/edit`}>
          <Pencil /> Edit
        </Link>
      </Button>
      <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
        <Trash2 /> Delete
      </Button>
      <DeleteConnectionDialog
        connectionId={connectionId}
        nickname={nickname}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
      />
    </>
  );
}
