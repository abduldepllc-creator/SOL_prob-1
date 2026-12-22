import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { ErrorState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { updateProfileAction } from "@/modules/auth/actions";
import { ProfileForm } from "@/modules/auth/components/profile-form";
import { requireUser } from "@/modules/auth/server";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Settings" };

async function ProfileSection() {
  const user = await requireUser();
  const profile = await getServices().profiles.get(user.id);
  if (!profile.ok) return <ErrorState description="We couldn't load your profile." />;
  return (
    <ProfileForm
      action={updateProfileAction}
      email={user.email}
      initialValues={{ fullName: profile.value.fullName, phone: profile.value.phone ?? "" }}
    />
  );
}

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Account" title="Settings" description="Manage your profile and privacy." />
      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="text-base font-semibold">Profile</CardTitle>
          <CardDescription>How BijliWise addresses you.</CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<PanelSkeleton lines={3} className="border-0 p-0 shadow-none" />}>
            <ProfileSection />
          </Suspense>
        </CardContent>
      </Card>
      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" /> Privacy and data
          </CardTitle>
          <CardDescription>
            Consumer reference numbers are encrypted before storage and only ever displayed masked.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>Data export and account deletion will be available when real accounts launch.</span>
          <Badge variant="muted">Coming in a future phase</Badge>
        </CardContent>
      </Card>
    </div>
  );
}
