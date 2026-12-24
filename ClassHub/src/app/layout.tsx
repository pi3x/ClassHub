import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./studio.css";
import "./sidebar-fixes.css";
import "./overview.css";
import "./personalization.css";
import "./message-layout.css";
import "./workspace-tools.css";
import "./design-refresh.css";
import "./responsive-design.css";
import "./workspace-updates.css";
import "./unified-chats.css";
import "./midnight-aurora.css";
import GlobalCallListener from "@/components/GlobalCallListener";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#080D18",
};

export const metadata: Metadata = {
  title: "ClassHub — Your class. Your space.",
  description: "Ein gemeinsamer Ort für Gruppen, Chats und Zusammenarbeit.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.svg?v=5", type: "image/svg+xml" },
      { url: "/icons/classhub-ch-v4-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/classhub-ch-v4-apple-180.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "ClassHub",
    statusBarStyle: "black-translucent",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de">
      <body>
        {children}
        <GlobalCallListener />
        <script
          dangerouslySetInnerHTML={{
            __html:
              'if ("serviceWorker" in navigator) window.addEventListener("load", function(){navigator.serviceWorker.register("/sw.js").catch(function(){})});',
          }}
        />
      </body>
    </html>
  );
}
