import { useId } from "react";
import { titleHue } from "@/lib/media/tmdb-images";

/** Purely original, genre-inspired illustration. Not an official movie image. */
export function CinematicBackdrop({ title, genre }: { title: string; genre?: string }) {
  const uid = useId().replace(/:/g, "");
  const hue = titleHue(title);
  const noir = /Crime|Horror|Thriller|Mystery|Film-Noir/i.test(genre ?? "");
  const sciFi = /Sci-Fi|Fantasy|Adventure/i.test(genre ?? "");
  const skyHue = (noir ? 220 : sciFi ? 191 : 244) + (hue % 16);
  const accent = noir ? "#f4b67d" : sciFi ? "#4adbd2" : "#c8a5ff";
  const cx = 860 + (hue % 140);
  const dots = Array.from({ length: 45 }, (_, i) => ({
    x: (i * 193 + hue * 7) % 1200,
    y: (i * 89 + hue * 3) % 340,
    r: (i % 4 === 0) ? 2.1 : 1.1,
  }));
  return (
    <svg viewBox="0 0 1200 480" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={uid + "-sky"} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={"hsl(" + skyHue + " 57% 25%)"} />
          <stop offset=".45" stopColor={"hsl(" + (skyHue + 20) + " 57% 15%)"} />
          <stop offset="1" stopColor="#080e1b" />
        </linearGradient>
        <radialGradient id={uid + "-glow"}>
          <stop offset="0" stopColor={accent} stopOpacity=".68" />
          <stop offset=".45" stopColor={accent} stopOpacity=".12" />
          <stop offset="1" stopColor={accent} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={uid + "-shade"} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#0a1222" stopOpacity=".98" />
          <stop offset=".48" stopColor="#0a1222" stopOpacity=".84" />
          <stop offset=".82" stopColor="#0a1222" stopOpacity=".25" />
          <stop offset="1" stopColor="#0a1222" stopOpacity=".25" />
        </linearGradient>
      </defs>
      <rect width="1200" height="480" fill={"url(#" + uid + "-sky)"} />
      <circle cx={cx} cy="184" r="290" fill={"url(#" + uid + "-glow)"} />
      <circle cx={cx} cy="182" r={sciFi ? 118 : 103} fill={accent} fillOpacity=".31" />
      <circle cx={cx} cy="182" r={sciFi ? 118 : 103} fill="none" stroke="#fff7e4" strokeOpacity=".4" strokeWidth="2" />
      {sciFi ? <ellipse cx={cx} cy="182" rx="228" ry="47" transform={"rotate(-23 " + cx + " 182)"} fill="none" stroke={accent} strokeWidth="4" strokeOpacity=".44" /> : null}
      {dots.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#fdf7f0" opacity={i % 4 === 0 ? ".7" : ".28"} />)}
      {noir ? (
        <g fill="#0a1220">
          <path d="M400 336v-80h45v-45h30v125h35v-145h45v35h35v110h40v-165h60v55h35v110h30v-125h50v40h45v85h45v-160h40v25h55v135h45v-100h50v145h50v-100h45v200H400Z" />
          {Array.from({ length: 50 }, (_, i) => <rect key={i} x={433 + ((i * 29) % 720)} y={234 + ((i * 53) % 102)} width="4" height="7" fill={accent} opacity=".2" />)}
        </g>
      ) : (
        <>
          <path d="M390 365 540 266 640 320 771 172 860 284 1000 214 1200 356v124H390Z" fill="#10192b" opacity=".82" />
          <path d="M460 405 600 317 726 368 857 264 992 350 1110 303 1200 359v121H460Z" fill="#091423" />
          <path d="M400 441Q670 366 850 417T1200 392V480H400Z" fill="#080e19" />
        </>
      )}
      <path d="M420 245Q790 322 1225 183" stroke={accent} strokeOpacity=".35" strokeWidth="2" fill="none" />
      <rect width="1200" height="480" fill={"url(#" + uid + "-shade)"} />
      <rect y="415" width="1200" height="65" fill="#080e1b" fillOpacity=".48" />
    </svg>
  );
}
