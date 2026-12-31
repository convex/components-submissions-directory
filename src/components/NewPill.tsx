// Small amber pill: "3 new" on the Most Recent link, "New" on its components
export function NewPill({
  label,
  className = "",
}: {
  label: string;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full bg-[#F5A81C] px-1.5 text-[11px] font-medium leading-4 text-text-primary ${className}`}
    >
      {label}
    </span>
  );
}
