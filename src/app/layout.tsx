import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Neon Arena — твой ход, твоя арена",
  description: "Шахматы, русские шашки, дурак и 21. Рейтинговые матчи, тренировка и игра с друзьями в Telegram.",
  applicationName: "Neon Arena",
  appleWebApp: { capable: true, title: "Neon Arena", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#080d14",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <head>
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />
      </head>
      <body>{children}</body>
    </html>
  );
}
