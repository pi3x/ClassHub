import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "ClassHub — Your class. Your space.",
  description: "Ein gemeinsamer Ort für Gruppen, Chats und Zusammenarbeit.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "ClassHub", statusBarStyle: "black-translucent" },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
