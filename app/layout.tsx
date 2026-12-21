import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css'; // Global styles

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0a0e17',
};

export const metadata: Metadata = {
  title: 'Community OS — Multi-Community Operating System',
  description: 'Multi-community operating system turning conversations into structured needs, verified work, mutual trust, and portable outcomes across Discord, Telegram, and Web.',
  openGraph: {
    title: 'Community OS — Multi-Community Operating System',
    description: 'Multi-community operating system turning conversations into structured needs, verified work, mutual trust, and portable outcomes across Discord, Telegram, and Web.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Community OS — Multi-Community Operating System',
    description: 'Multi-community operating system turning conversations into structured needs, verified work, mutual trust, and portable outcomes across Discord, Telegram, and Web.',
  },
};

export default function RootLayout({children}: {children: React.ReactNode}) {
  return (
    <html lang="en" className={`${plusJakartaSans.variable} ${jetbrainsMono.variable}`}>
      <body className="font-sans antialiased bg-[#0a0e17] text-slate-100" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
