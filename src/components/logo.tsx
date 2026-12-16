import Link from "next/link";

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5 group">
      <span className="relative flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 shadow-lg shadow-violet-600/30">
        <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M12 3v4M12 17v4M4.2 7.5l3.5 2M16.3 14.5l3.5 2M4.2 16.5l3.5-2M16.3 9.5l3.5-2" strokeLinecap="round" />
          <circle cx="12" cy="12" r="3.4" />
          <circle cx="12" cy="3" r="1.1" fill="currentColor" />
          <circle cx="12" cy="21" r="1.1" fill="currentColor" />
          <circle cx="4" cy="7.2" r="1.1" fill="currentColor" />
          <circle cx="20" cy="16.8" r="1.1" fill="currentColor" />
          <circle cx="4" cy="16.8" r="1.1" fill="currentColor" />
          <circle cx="20" cy="7.2" r="1.1" fill="currentColor" />
        </svg>
      </span>
      {!compact && (
        <span className="text-[15px] font-semibold tracking-tight text-white">
          Agent<span className="text-violet-400">Factory</span>
        </span>
      )}
    </Link>
  );
}
