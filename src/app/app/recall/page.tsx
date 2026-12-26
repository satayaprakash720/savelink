import type { Metadata } from "next";
import { RecallStudio } from "@/components/RecallStudio";
import { requirePageUser } from "@/lib/auth-server";
import { listAccessibleItems } from "@/lib/items";
import { buildRecallCards } from "@/lib/recall";

export const metadata: Metadata = { title: "Recall" };

export default async function RecallPage() {
  const user = await requirePageUser();
  const cards = buildRecallCards(listAccessibleItems(user.id));

  return (
    <div className="page-stack recall-page compact-page">
      <header className="page-head simple-head">
        <div>
          <p className="eyebrow">Spaced recall</p>
          <h1>Recall</h1>
          <p className="page-sub">Turn what you saved into short, active flash-card sessions that make it stick.</p>
        </div>
      </header>
      <RecallStudio cards={cards} />
    </div>
  );
}
