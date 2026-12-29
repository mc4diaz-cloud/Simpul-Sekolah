import React from 'react';

interface SimpulSekolahIconProps {
  className?: string;
  title?: string;
  showBorder?: boolean;
}

/**
 * Geometric brand mark for Simpul Sekolah combining a roof gable hub node,
 * a symmetrical two-tone interlocking knot ("simpul"), and an open book
 * strictly using the app's blue-900 / slate-900 / blue-400 / white palette.
 */
export function SimpulSekolahIcon({
  className = 'w-9 h-9',
  title = 'Logo Simpul Sekolah',
  showBorder = true,
}: SimpulSekolahIconProps) {
  const uid = React.useId().replace(/:/g, '');
  const bgId = `simpul-bg-${uid}`;
  const accentId = `simpul-accent-${uid}`;
  const maskId = `simpul-weave-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label={title}
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E3A8A" />
          <stop offset="100%" stopColor="#0F172A" />
        </linearGradient>
        <linearGradient id={accentId} x1="27" y1="22" x2="47" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60A5FA" />
          <stop offset="100%" stopColor="#93C5FD" />
        </linearGradient>
        <mask id={maskId}>
          <rect x="0" y="0" width="64" height="64" fill="#FFFFFF" />
          <path d="M29 26.4L35 31.6" stroke="#000000" strokeWidth="8.4" strokeLinecap="round" />
        </mask>
      </defs>

      <rect x="0" y="0" width="64" height="64" rx="16" fill={`url(#${bgId})`} />
      {showBorder && (
        <rect
          x="0.75"
          y="0.75"
          width="62.5"
          height="62.5"
          rx="15.25"
          stroke="#93C5FD"
          strokeOpacity="0.28"
          strokeWidth="1.5"
        />
      )}

      {/* School roof gable & central hub node */}
      <path
        d="M19.5 20.5L32 11.8L44.5 20.5"
        stroke="#60A5FA"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity="0.9"
      />
      <circle cx="32" cy="11.8" r="2.6" fill="#93C5FD" />

      {/* Right sky-blue strand (passes underneath at center via transparent mask) */}
      <path
        d="M27.6 32.8L36.4 25.2C40 22 46.5 23 46.5 29C46.5 35 40 36 36.4 32.8"
        stroke={`url(#${accentId})`}
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        mask={`url(#${maskId})`}
      />

      {/* Left pure-white strand (passes cleanly over the center weave) */}
      <path
        d="M36.4 32.8L27.6 25.2C24 22 17.5 23 17.5 29C17.5 35 24 36 27.6 32.8"
        stroke="#FFFFFF"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Open book base */}
      <path
        d="M30.2 51.5C25.2 48.2 19.6 47.6 14 49.1V40.6C19.6 39.2 25.2 39.9 30.2 43.4V51.5Z"
        fill="#FFFFFF"
      />
      <path
        d="M33.8 51.5C38.8 48.2 44.4 47.6 50 49.1V40.6C44.4 39.2 38.8 39.9 33.8 43.4V51.5Z"
        fill="#FFFFFF"
      />
      <rect x="31.25" y="42.5" width="1.5" height="9" rx="0.75" fill="#60A5FA" />
    </svg>
  );
}
