import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { requirePageUser } from "@/lib/auth-server";
import { listFilesForUser } from "@/lib/files";
import { listGroupsForUser } from "@/lib/groups";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requirePageUser();
  const groups = listGroupsForUser(user.id);
  const files = listFilesForUser(user.id);
  return (
    <AppShell user={user} groups={groups} initialFiles={files}>
      {children}
    </AppShell>
  );
}
