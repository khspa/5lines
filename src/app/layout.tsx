import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '動搖',
  description:
    '無預設選項的五回合文字談判遊戲。五句之內，憑說服、交易與洞察動搖對手的決定，同時避開禁忌紅線與文字暗門。',
  icons: {
    icon: '/favicon.svg?v=20261230b',
  },
};

export const viewport: Viewport = {
  themeColor: '#f8f8f6',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant-HK">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=LXGW+WenKai+TC:wght@400;700&display=swap"
        />
      </head>
      <body className="min-h-[100dvh] bg-paper text-ink font-sans antialiased selection:bg-ink selection:text-paper">
        {children}
      </body>
    </html>
  );
}
