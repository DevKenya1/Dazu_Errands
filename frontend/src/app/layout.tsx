import type { Metadata, Viewport } from "next";
import "./globals.css";
import { RegisterServiceWorker } from "@/components/RegisterServiceWorker";
import { DemoBanner } from "@/components/DemoBanner";
import { OfflineBanner } from "@/components/OfflineBanner";
import { LangProvider } from "@/lib/i18n";
import { SessionProvider } from "@/lib/session";

export const metadata: Metadata = {
  title: "Dazu Errands",
  description: "Trusted errands and deliveries in Nairobi. Verified runners, built-in safety.",
  applicationName: "Dazu Errands",
  appleWebApp: { capable: true, title: "Dazu", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#0f766e",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-zinc-50 text-zinc-900">
        <LangProvider>
          <SessionProvider>
            <OfflineBanner />
            <DemoBanner />
            {children}
          </SessionProvider>
        </LangProvider>
        <RegisterServiceWorker />
      </body>
    </html>
  );
}
