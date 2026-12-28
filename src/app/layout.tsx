import type { Metadata, Viewport } from "next";
import "./globals.css";
import { dirOf, getLocale, t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("app.full"),
  description: t("app.dept"),
  manifest: "/manifest.webmanifest",
  icons: { icon: "/auqaf-logo.png", apple: "/auqaf-logo.png" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0b5d3b", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} dir={dirOf(locale)}>
      <body>
        {children}
        <script
          dangerouslySetInnerHTML={{
            __html: `if('serviceWorker' in navigator){window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}))}`,
          }}
        />
      </body>
    </html>
  );
}
