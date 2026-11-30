import type { Metadata } from "next";
import "./globals.css";
import { GeistSans } from "geist/font/sans";
import AppShell from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "TradeEdge — Trading Journal & Analytics",
  description: "A personal trading journal and analytics workstation.",
  manifest: "/manifest.json",
};

export const viewport = {
  themeColor: "#0A0C0F",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistSans.variable} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('theme')||'dark';document.documentElement.setAttribute('data-theme',t);document.documentElement.style.colorScheme=t;}catch(e){}})();`,
          }}
        />
      </head>
      <body className="font-sans antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
