import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

export function LeafMark(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M12 21c0-5.5 2.4-9.4 7-11 .5 5.2-2.5 9.2-7 11Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M12 21c0-4.2-1.6-7.2-5-8.8-.4 4 1.6 7 5 8.8Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M12 21v-6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M12 7.2c.4-1.9 1.8-3.4 3.8-4.2.4 2.2-.8 3.9-3.8 4.2Z" fill="currentColor" />
    </svg>
  );
}

export function NoteIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M5.5 4.5h10l3 3v12h-13v-15Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M15 4.5v3.5h3.5M8.5 11.5h7M8.5 14.6h5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function GiftIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M4.5 10.5h15v9.5h-15v-9.5ZM3.5 7.5h17v3h-17v-3ZM12 7.5V20" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M12 7.3C11.2 5.4 9.8 4 8.4 4 7 4 6.4 5 6.4 5.8c0 1.4 2 1.7 5.6 1.5Zm0 0c.8-1.9 2.2-3.3 3.6-3.3 1.4 0 2 1 2 1.8 0 1.4-2 1.7-5.6 1.5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="m6.5 6.5 11 11m0-11-11 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M2.8 12S6 5.8 12 5.8 21.2 12 21.2 12 18 18.2 12 18.2 2.8 12 2.8 12Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="2.6" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function FollowIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <circle cx="12" cy="12" r="6.2" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
      <path d="M12 2.8v3.2M12 18v3.2M2.8 12H6m12 0h3.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6m10.2 10.2 1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function MoonIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M20 15.2A8.2 8.2 0 0 1 8.8 4a8.3 8.3 0 1 0 11.2 11.2Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

export function ArrowUpIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M12 19V5m0 0-5 5m5-5 5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BenchIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M4 11.5h16M5 8h14M6.5 11.5V18M17.5 11.5V18M4.5 14.8h15" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function ChimeIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M5 5h14M8 5v8.5M12 5v11M16 5v7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="12" cy="19" r="1.4" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function PondIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <ellipse cx="12" cy="15" rx="8.5" ry="4" stroke="currentColor" strokeWidth="1.4" />
      <ellipse cx="12" cy="15" rx="3.5" ry="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M12 4.5c1.6 2 2.4 3.4 2.4 4.5a2.4 2.4 0 0 1-4.8 0c0-1.1.8-2.5 2.4-4.5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

export function BookIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M12 6.5c-2-1.4-4.6-1.8-7.5-1.5v12.5c2.9-.3 5.5.1 7.5 1.5m0-12.5c2-1.4 4.6-1.8 7.5-1.5v12.5c-2.9-.3-5.5.1-7.5 1.5m0-12.5V19" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

export function DoorIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M6 20V11a6 6 0 0 1 12 0v9M4 20h16" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="14.6" cy="14" r="0.9" fill="currentColor" />
    </svg>
  );
}

export function ShareIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M12 3.5v11M8 7.3l4-3.8 4 3.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.5 10.5H6.2v9.5h11.6v-9.5h-2.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ChevronIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="m9.5 5.5 6.5 6.5-6.5 6.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function LinkIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M10.2 13.8a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M13.8 10.2a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function UserPlusIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <circle cx="10" cy="8.5" r="3.6" stroke="currentColor" strokeWidth="1.6" />
      <path d="M3.5 19.5c.8-3.3 3.4-5.2 6.5-5.2s5.7 1.9 6.5 5.2M18.5 8v6M15.5 11h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function WandIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="m4.5 19.5 9.5-9.5M14 4.5v2.4M14 13.1v2.4M8.5 10h2.4M17.1 10h2.4M17.8 6.2l-1.4 1.4M10.2 6.2l1.4 1.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function LanternIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M9.5 5.5h5M8 8.5c0-1.7 1.8-3 4-3s4 1.3 4 3v6c0 1.7-1.8 3-4 3s-4-1.3-4-3v-6ZM9.5 18.5h5M12 3v2.5M12 10.5v2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SparkleIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M12 3.5 13.9 9.2 19.5 11l-5.6 1.8L12 18.5l-1.9-5.7L4.5 11l5.6-1.8L12 3.5ZM18.2 16l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

export function SoundOnIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M4.5 9.8h3.6l4.4-3.8v12l-4.4-3.8H4.5V9.8Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M15.8 9.2a4 4 0 0 1 0 5.6M18.3 6.8a7.4 7.4 0 0 1 0 10.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function SoundOffIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M4.5 9.8h3.6l4.4-3.8v12l-4.4-3.8H4.5V9.8ZM16 9.5l4.5 5m0-5-4.5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function WindowIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <rect x="4" y="4.5" width="16" height="15" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M12 4.5v15M4 12h16" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
