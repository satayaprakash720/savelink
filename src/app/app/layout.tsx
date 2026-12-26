import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { requirePageUser } from "@/lib/auth-server";
import { listGroupsForUser } from "@/lib/groups";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requirePageUser();
  const groups = listGroupsForUser(user.id);
  return (
    <AppShell user={user} groups={groups}>
      {children}
    </AppShell>
  );
}
