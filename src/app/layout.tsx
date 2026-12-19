import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import "./globals.css";
import Nav from "@/components/Nav";
import Notifiers from "@/components/Notifiers";
import TauriBootstrap from "@/components/TauriBootstrap";
import { ToastProvider } from "@/lib/toast";
import ScrollToTop from "@/components/ScrollToTop";
import UpdatePopup from "@/components/UpdatePopup";
import ActivityDock from "@/components/ActivityDock";
import Tutorial from "@/components/tutorial/Tutorial";
import TelemetryPing from "@/components/TelemetryPing";

export const viewport: Viewport = {
  themeColor: "#0a0a0f",
};

const SITE_URL = "https://shamanthbshetty.github.io/riftwatch/";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "RiftWatch — Free Anime & Movie Streaming Desktop App",
    template: "%s | RiftWatch",
  },
  description:
    "RiftWatch is a free, open-source anime and movie streaming desktop app for Windows. Stream sub or dub, track watchlists and download for offline viewing.",
  keywords: [
    "RiftWatch",
    "anime streaming app",
    "movie streaming app",
    "anime desktop app",
    "watch anime offline",
    "anime downloader",
    "movie downloader",
    "open source anime player",
    "HLS player",
    "Windows anime app",
    "anime watchlist",
  ],
  applicationName: "RiftWatch",
  authors: [{ name: "Shamanth B Shetty", url: "https://github.com/shamanthbshetty" }],
  openGraph: {
    type: "website",
    siteName: "RiftWatch",
    title: "RiftWatch — Anime & Movie Streaming Desktop App",
    description:
      "Free, open-source Windows app to stream anime, movies and TV shows, sub or dub, with offline downloads.",
    url: SITE_URL,
    images: [`${SITE_URL}screenshots/home-anime.png`],
  },
  twitter: {
    card: "summary_large_image",
    title: "RiftWatch — Anime & Movie Streaming Desktop App",
    description: "Free, open-source anime and movie streaming app for Windows.",
  },
  robots: { index: true, follow: true },
  alternates: { canonical: SITE_URL },
  // No `icons` entry: src/app/icon.svg is picked up by the file convention.
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head>
        {/* Satoshi 600: font-semibold is used across the UI but was never
            requested (400,500,700,900) — the browser faux-bolded it.
            900 dropped: nothing uses font-black. */}
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link
          href="https://api.fontshare.com/v2/css?f[]=satoshi@400,500,600,700&f[]=clash-display@400,500,600,700&display=swap"
          rel="stylesheet"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('theme');if(t==='light'){document.documentElement.setAttribute('data-theme','light');}else if(t==='dark'){document.documentElement.setAttribute('data-theme','dark');}else if(window.matchMedia('(prefers-color-scheme:light)').matches){document.documentElement.setAttribute('data-theme','light');}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <ToastProvider>
          <TauriBootstrap />
          <Notifiers />
          <Suspense>
            <Nav />
          </Suspense>
          <main className="flex-1 page-enter">{children}</main>
          <ActivityDock />
          <ScrollToTop />
          <UpdatePopup />
          <Tutorial />
          <TelemetryPing />
        </ToastProvider>
      </body>
    </html>
  );
}
