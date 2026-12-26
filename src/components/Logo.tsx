import Link from "next/link";

export function Logo({
  variant = "dark",
  href = "/",
  compact = false,
}: {
  variant?: "dark" | "light";
  href?: string;
  compact?: boolean;
}) {
  return (
    <Link href={href} className={`logo logo-${variant}`} aria-label="SaveLink home">
      <svg className="logo-mark" viewBox="0 0 38 38" role="img" aria-hidden="true">
        <rect width="38" height="38" rx="12" fill="#173F35" />
        <path
          d="M12 10.5h14a2.2 2.2 0 0 1 2.2 2.2v16.6a1.2 1.2 0 0 1-1.95.93L19 24.6l-7.25 5.63a1.2 1.2 0 0 1-1.95-.93V12.7a2.2 2.2 0 0 1 2.2-2.2Z"
          fill="#C8F169"
        />
        <path
          d="M15.6 15.6h6.8M15.6 19.6h4.4"
          fill="none"
          stroke="#173F35"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
        <circle cx="29" cy="9" r="3.6" fill="#FF7A59" />
      </svg>
      {!compact && (
        <span className="logo-word">
          Save<span>Link</span>
        </span>
      )}
    </Link>
  );
}
