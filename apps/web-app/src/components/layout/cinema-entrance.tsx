"use client";

import { useEffect, useState } from "react";
import { Brand } from "./brand";

const SESSION_KEY = "cinematch-entrance-seen";
let shown = false;

export function CinemaEntrance() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (shown || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer: number | undefined;
    const frame = window.requestAnimationFrame(() => {
      try {
        if (sessionStorage.getItem(SESSION_KEY)) return;
        sessionStorage.setItem(SESSION_KEY, "1");
      } catch { /* In-memory guard covers restricted storage. */ }
      shown = true;
      setVisible(true);
      timer = window.setTimeout(() => setVisible(false), 1100);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, []);

  if (!visible) return null;
  return (
    <div className="cinema-entrance" aria-hidden="true">
      <div className="entrance-scan" />
      <div className="entrance-lens" />
      <div className="entrance-title"><Brand /><p>Discover Your Next Favorite Movie.</p></div>
    </div>
  );
}
