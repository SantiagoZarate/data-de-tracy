import { GlimmProvider, InterceptLinks } from "glimm/next";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AppPreferences } from "@/src/ui/app-preferences.tsx";
import { ReactGrab } from "@/src/ui/react-grab.tsx";
import { SiteLayout } from "@/src/ui/site-layout.tsx";
import "@pierre/words/styles.css";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Historias del podcast",
  description:
    "Reencontrá una Historia del podcast a partir de lo que recordás. Sitio hecho por fans.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <GlimmProvider palette="prism">
          <InterceptLinks />
          <AppPreferences>
            <SiteLayout>{children}</SiteLayout>
          </AppPreferences>
          {process.env.NODE_ENV === "development" && <ReactGrab />}
        </GlimmProvider>
      </body>
    </html>
  );
}
