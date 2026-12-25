interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className = "size-7" }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient
          id="storyloom-brand-bg"
          x1="0"
          y1="0"
          x2="64"
          y2="64"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#4338ca" />
          <stop offset="100%" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="url(#storyloom-brand-bg)" />
      <polygon points="32,11.2 51.8,21.8 32,32.3 12.2,21.8" fill="#ffffff" />
      <polyline
        points="13.1,33.6 32,43.5 50.9,33.6"
        stroke="#ffffff"
        strokeOpacity="0.92"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points="13.1,43.5 32,53.4 50.9,43.5"
        stroke="#ffffff"
        strokeOpacity="0.76"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
