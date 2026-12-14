import type { CSSProperties } from 'react';

interface AppMarkProps {
  size?: number;
  className?: string;
  style?: CSSProperties;
}

/** The ccusage ring + bars mark, matching build/icon.svg. */
export default function AppMark({ size = 32, className, style }: AppMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      className={className}
      style={style}
      role="img"
      aria-label="ccusage"
      focusable="false"
    >
      <rect width="512" height="512" rx="112" fill="#D97757" />
      <path
        d="M390 256 A134 134 0 1 1 256 122"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="30"
        strokeLinecap="round"
      />
      <rect x="162" y="268" width="48" height="48" rx="14" fill="#FFFFFF" fillOpacity="0.55" />
      <rect x="232" y="222" width="48" height="94" rx="14" fill="#FFFFFF" fillOpacity="0.8" />
      <rect x="302" y="148" width="48" height="168" rx="14" fill="#FFFFFF" />
    </svg>
  );
}
