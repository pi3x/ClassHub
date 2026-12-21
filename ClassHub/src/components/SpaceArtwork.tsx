import { groupTone } from "@/components/GroupMark";
import { groupPatterns, type GroupAppearance } from "@/lib/group-appearance";

export function OverviewArtwork() {
  return (
    <svg className="overview-artwork" viewBox="0 0 360 230" fill="none" aria-hidden="true">
      <ellipse cx="183" cy="199" rx="125" ry="17" fill="#17152d" fillOpacity=".35" />
      <g transform="rotate(-12 165 118)">
        <rect
          x="69"
          y="46"
          width="180"
          height="122"
          rx="18"
          fill="#565092"
          stroke="#a9a2ff"
          strokeOpacity=".55"
        />
        <path
          d="M88 66h67M88 77h43"
          stroke="#bdb6ff"
          strokeWidth="5"
          strokeLinecap="round"
          opacity=".65"
        />
      </g>
      <g transform="rotate(9 207 116)">
        <rect
          x="118"
          y="52"
          width="177"
          height="128"
          rx="18"
          fill="#303354"
          stroke="#b3aaff"
          strokeOpacity=".7"
        />
        <rect x="132" y="67" width="34" height="34" rx="10" fill="#aaa0ff" fillOpacity=".85" />
        <path
          d="M141 78h16v10h-8l-5 4v-4h-3z"
          stroke="#30274f"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M178 77h74M178 89h51M135 119h137M135 132h106M135 145h78"
          stroke="#a7a5db"
          strokeOpacity=".55"
          strokeWidth="5"
          strokeLinecap="round"
        />
      </g>
      <circle cx="301" cy="42" r="5" fill="#b9b0ff" />
      <path
        d="M54 132v15m-7-7h14M273 17v12m-6-6h12"
        stroke="#c6beff"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BannerArtwork({
  seed,
  pattern,
}: {
  seed: string;
  pattern?: GroupAppearance["pattern"];
}) {
  const variant = pattern ? groupPatterns.indexOf(pattern) : groupTone(seed) % 3;
  return (
    <svg
      className="banner-artwork"
      viewBox="0 0 320 100"
      preserveAspectRatio="xMaxYMid slice"
      fill="none"
      aria-hidden="true"
    >
      {variant === 0 ? (
        <g stroke="currentColor" strokeWidth="1.5">
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <ellipse
              key={n}
              cx="290"
              cy="58"
              rx={26 + n * 19}
              ry={18 + n * 12}
              transform="rotate(-22 290 58)"
            />
          ))}
        </g>
      ) : variant === 1 ? (
        <g stroke="currentColor" strokeWidth="1.5">
          {[0, 1, 2, 3, 4, 5, 6].map((n) => (
            <path key={n} d={`M${144 + n * 23} 110l90-120`} />
          ))}
        </g>
      ) : (
        <g stroke="currentColor" strokeWidth="1.5">
          {[0, 1, 2, 3].map((n) => (
            <rect
              key={n}
              x={219 - n * 13}
              y={24 - n * 13}
              width={70 + n * 26}
              height={70 + n * 26}
              rx={15 + n * 5}
              transform="rotate(25 254 59)"
            />
          ))}
        </g>
      )}
    </svg>
  );
}
