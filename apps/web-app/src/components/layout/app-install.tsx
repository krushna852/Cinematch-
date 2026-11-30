"use client";

import Image from "next/image";
import { Check, Download, X } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

const InstallContext = createContext<{ installed: boolean; install: () => void; pending: boolean } | null>(null);
const instructions = {
  ios: "In Safari, open Share and choose Add to Home Screen. Enable Open as Web App if shown, then tap Add.",
  mac: "In Safari on macOS Sonoma or later, choose File → Add to Dock, then select Add.",
  edge: "Select the app icon in the address bar. You can also open the Edge menu and look for More tools → Apps → Install this site as an app.",
  android: "In Chrome, open the browser menu and choose Install and create shortcut → Install. In Firefox for Android, choose Install.",
  chrome: "Open the Chrome menu and choose Cast, save, and share → Install page as app. You can also use the install icon in the address bar when it appears.",
  firefox: "In a supported version of Firefox for Windows, use the web apps icon in the address bar to add CineMatch AI to your taskbar.",
  other: "Open CineMatch AI in Chrome, Edge or Safari and use the browser’s installation menu. If the option is missing, check your browser version or keep browsing here.",
} as const;

function currentInstructions() {
  const ua = navigator.userAgent;
  const ipad = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  if (ipad || /iPhone|iPad|iPod/.test(ua)) return instructions.ios;
  if (/Android/.test(ua)) return instructions.android;
  if (/Edg\//.test(ua)) return instructions.edge;
  if (/Chrome\//.test(ua)) return instructions.chrome;
  if (/Macintosh.*Safari\//.test(ua)) return instructions.mac;
  if (/Windows.*Firefox\//.test(ua)) return instructions.firefox;
  return instructions.other;
}

export function AppInstallProvider({ children }: { children: ReactNode }) {
  const [installed, setInstalled] = useState(false);
  const [pending, setPending] = useState(false);
  const [help, setHelp] = useState<string>(instructions.other);
  const [status, setStatus] = useState("");
  const prompt = useRef<InstallPrompt | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const display = window.matchMedia("(display-mode: standalone)");
    let installedHere = false;
    const sync = () => setInstalled(installedHere || display.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    const capturePrompt = (event: Event) => {
      event.preventDefault();
      prompt.current = event as InstallPrompt;
    };
    const confirm = () => {
      installedHere = true;
      prompt.current = null;
      setStatus("CineMatch AI is installed.");
      dialog.current?.close();
      sync();
    };
    sync();
    display.addEventListener("change", sync);
    window.addEventListener("beforeinstallprompt", capturePrompt);
    window.addEventListener("appinstalled", confirm);
    return () => {
      display.removeEventListener("change", sync);
      window.removeEventListener("beforeinstallprompt", capturePrompt);
      window.removeEventListener("appinstalled", confirm);
    };
  }, []);

  const showHelp = () => {
    setHelp(currentInstructions());
    dialog.current?.showModal();
  };

  async function install() {
    if (installed || pending) return;
    const available = prompt.current;
    if (!available) {
      showHelp();
      return;
    }
    prompt.current = null;
    setPending(true);
    setStatus("");
    try {
      const { outcome } = await available.prompt();
      if (outcome === "dismissed") setStatus("Installation dismissed.");
    } catch {
      showHelp();
    } finally {
      setPending(false);
    }
  }

  return (
    <InstallContext.Provider value={{ installed, install: () => { void install(); }, pending }}>
      {children}
      <span role="status" className="sr-only">{status}</span>
      <dialog ref={dialog} className="install-dialog" aria-labelledby="install-title">
        <form method="dialog">
          <button className="btn carousel-button install-dialog-close" aria-label="Close installation instructions"><X size={20} aria-hidden /></button>
        </form>
        <Image src="/icons/icon-192.png" alt="" width={60} height={60} className="rounded-xl" />
        <h2 id="install-title">Install CineMatch AI</h2>
        <p>{help}</p>
        <form method="dialog"><button className="btn btn-primary">Done</button></form>
      </dialog>
    </InstallContext.Provider>
  );
}

export function InstallButton({ header = false, hideWhenInstalled = false }: { header?: boolean; hideWhenInstalled?: boolean }) {
  const app = useContext(InstallContext);
  if (!app || ((header || hideWhenInstalled) && app.installed)) return null;
  if (app.installed) return <span className="app-installed"><Check size={18} aria-hidden /> App installed</span>;
  return (
    <button type="button" className={header ? "btn btn-secondary header-install" : "btn btn-primary"} onClick={app.install} disabled={app.pending}>
      <Download size={17} aria-hidden />
      {header ? (
        <span className="header-install-label">
          <span className="install-full">Download Web App Now<span className="sr-only"> – install CineMatch AI</span></span>
          <span className="install-short">Download Now<span className="sr-only"> – install CineMatch AI</span></span>
          <span className="install-icon-only sr-only">Download Web App Now – install CineMatch AI</span>
        </span>
      ) : (
        <span>Download Web App Now<span className="sr-only"> – install CineMatch AI</span></span>
      )}
    </button>
  );
}

export function InstallCard() {
  return (
    <section className="install-card catalogue-section" aria-labelledby="install-card-title" id="install">
      <div className="install-icon">
        <Image src="/icons/icon-192.png" alt="" width={104} height={104} />
      </div>
      <div>
        <h2 id="install-card-title">Your Cinema. Now an App.</h2>
        <p>Keep movie discovery and your watchlist one tap away on your home screen or desktop.</p>
      </div>
      <InstallButton />
    </section>
  );
}
