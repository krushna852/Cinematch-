import { Aperture } from "lucide-react";

export function Brand() {
  return (
    <span className="cinema-brand" translate="no">
      <span className="cinema-brand-mark"><Aperture size={23} strokeWidth={1.6} aria-hidden /></span>
      <span>CineMatch <b>AI</b></span>
    </span>
  );
}
