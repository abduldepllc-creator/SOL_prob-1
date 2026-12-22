"use client";

import { RotateCcw } from "lucide-react";

import { ErrorState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";

/** Error boundary for the authenticated app. Shows no technical details. */
export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <ErrorState
      description="This page couldn't be loaded. Your data has not been changed. Please try again."
      action={
        <Button variant="outline" onClick={reset}>
          <RotateCcw data-icon="inline-start" /> Try again
        </Button>
      }
    />
  );
}
