import { useId } from "react";
import { titleHue } from "@/lib/media/tmdb-images";

/** Original per-movie illustration, NOT an official poster or a film still.
 * MovieLens does not distribute imagery. Never misrepresent this as licensed media. */
export function BrandedPoster({
  title, year, genre, decorative = false,
}: { title: string; year?: number | null; genre?: string; decorative?: boolean }) {
  const id = useId().replace(/:/g, "");
  const hue = titleHue(title);
  const noir = /Crime|Thriller|Mystery|Horror|Film-Noir/i.test(genre ?? "");
  const sciFi = /Sci-Fi|Fantasy|Adventure/i.test(genre ?? "");
  const animated = /Animation|Comedy|Children/i.test(genre ?? "");
  const skyHue = (noir ? 221 : sciFi ? 194 : animated ? 229 : 250) + (hue % 14);
  const accent = noir ? "#ffbc76" : sciFi ? "#76eddf" : animated ? "#ffc57b" : "#bdabff";
  const pieces: string[] = [];
  let line = "";
  for (const word of title.split(/\s+/)) {
    if ((line + " " + word).trim().length > 15 && line) {
      pieces.push(line);
      line = word;
    } else line = (line + " " + word).trim();
  }
  if (line) pieces.push(line);
  const shown = pieces.slice(0, 4);
  if (pieces.length > 4) shown[3] = shown[3].slice(0, 12) + "…";
  const stars = Array.from({ length: 16 }, (_, i) => ({
    x: 18 + ((hue * (i + 7) + i * 47) % 206),
    y: 17 + ((hue * (i + 3) + i * 31) % 136),
    r: i % 3 === 0 ? 1.5 : 0.8,
  }));
  return (
    <svg
      viewBox="0 0 240 360"
      preserveAspectRatio="xMidYMid slice"
      className="h-full w-full"
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": "Original CineMatch illustration for " + title + (year ? " (" + year + ")" : "") + "; official poster not available" })}
    >
      <defs>
        <linearGradient id={id + "-sky"} x1="0" y1="0" x2="0.95" y2="1">
          <stop offset="0" stopColor={"hsl(" + skyHue + " 55% 27%)"} />
          <stop offset="0.45" stopColor={"hsl(" + (skyHue + 15) + " 53% 16%)"} />
          <stop offset="1" stopColor="#070c17" />
        </linearGradient>
        <radialGradient id={id + "-light"}>
          <stop offset="0" stopColor={accent} stopOpacity=".65" />
          <stop offset=".6" stopColor={accent} stopOpacity=".14" />
          <stop offset="1" stopColor={accent} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id + "-shade"} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#070c17" stopOpacity="0" />
          <stop offset=".5" stopColor="#070c17" stopOpacity=".3" />
          <stop offset=".85" stopColor="#070c17" stopOpacity=".96" />
          <stop offset="1" stopColor="#070c17" />
        </linearGradient>
      </defs>
      <rect width="240" height="360" fill={"url(#" + id + "-sky)"} />
      <circle cx={sciFi ? 176 : 144} cy="96" r="116" fill={"url(#" + id + "-light)"} />
      <circle cx={sciFi ? 176 : 144} cy="96" r={sciFi ? 43 : 37} fill={accent} fillOpacity=".44" />
      <circle cx={sciFi ? 176 : 144} cy="96" r={sciFi ? 42 : 36} fill="none" stroke="#fef8df" strokeOpacity=".55" strokeWidth="1.4" />
      {sciFi ? <ellipse cx="176" cy="96" rx="83" ry="18" transform="rotate(-27 176 96)" stroke={accent} strokeOpacity=".7" strokeWidth="2" fill="none" /> : null}
      {stars.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#fff" opacity={i % 4 === 0 ? ".85" : ".4"} />)}
      {noir ? (
        <g fill="#080f1e">
          <path d="M0 176H18v-32h18v-15h20v37h16v-57h15v18h20v45h18v-32h20v-27h17v62h20v-40h22v-16h18v58h18V360H0Z" />
          <path d="M24 138v-30m9 24v-18m66 14V99m59 12v-25m48 48V97" stroke={accent} strokeWidth="1" opacity=".35" />
          {Array.from({ length: 26 }, (_, i) => <rect key={i} x={(i * 29) % 237} y={151 + (i % 5) * 14} width="3" height="5" fill={accent} opacity=".26" />)}
        </g>
      ) : (
        <>
          <path d="M0 169 34 140 66 163 118 98 154 150 189 122 240 172v188H0Z" fill="#09172b" opacity=".68" />
          <path d="M0 204 42 180 67 198 127 144 169 179 200 161 240 198v162H0Z" fill="#071323" opacity=".9" />
          <path d="M0 238q45-25 90-4t150-20v146H0Z" fill="#0a1020" />
        </>
      )}
      <path d="M-15 150Q115 179 260 134" fill="none" stroke={accent} strokeOpacity=".3" strokeWidth="1.5" />
      <rect width="240" height="360" fill={"url(#" + id + "-shade)"} />
      <rect x="19" y="17" width="61" height="19" rx="9.5" fill="#060b17" fillOpacity=".58" stroke="#ffffff" strokeOpacity=".22" />
      <text x="49" y="30" textAnchor="middle" fontFamily="system-ui,sans-serif" fontSize="8" fontWeight="800" letterSpacing="1.5" fill="#e8fff9">CINEMATCH</text>
      <path d="M18 223h28" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
      {shown.map((s, i) => (
        <text key={i} x="18" y={247 + i * 23} fill="#fffaf1" fontFamily="system-ui,sans-serif" fontWeight="800" fontSize={s.length > 14 ? "16" : "19"} letterSpacing="-.4">{s}</text>
      ))}
      <text x="18" y="344" fill="#e6dece" fontFamily="system-ui,sans-serif" fontSize="9" letterSpacing="1.7">
        {(genre || "FILM").slice(0, 22).toUpperCase()}
      </text>
      {year ? <text x="222" y="344" textAnchor="end" fill={accent} fontFamily="system-ui,sans-serif" fontWeight="700" fontSize="11">{year}</text> : null}
    </svg>
  );
}
