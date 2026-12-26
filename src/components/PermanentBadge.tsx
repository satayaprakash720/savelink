import { Check } from "lucide-react";

/** Permanent badge for saved links and videos. */
export function PermanentBadge({
  testId = "item-permanent",
  label = "Permanent",
}: {
  testId?: string;
  label?: string;
}) {
  return (
    <span className="permanent-pill" data-testid={testId}>
      <Check size={13} aria-hidden="true" />
      {label}
    </span>
  );
}
