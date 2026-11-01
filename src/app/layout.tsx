import type { Metadata } from 'next';
import './globals.css';
import { ThemeProvider } from '@/components/theme-provider';
import { NotificationHost } from '@/components/ui/notification-host';
import { HmisBatchResultsHost } from '@/components/hmis/hmis-batch-results-modal';
import { DesktopClientHost } from '@/components/desktop/DesktopClientHost';

export const metadata: Metadata = {
  title: 'Rad Suite — Advanced Radiology Reporting Workstation',
  description: 'Hospital-grade radiology reporting, PACS imaging, voice dictation, and HMIS bridge.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Literata:ital,opsz,wght@0,7..72,400..700;1,7..72,400..700&family=Nunito+Sans:ital,opsz,wght@0,6..12,300..800;1,6..12,300..800&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body suppressHydrationWarning className="antialiased font-body min-h-screen bg-background text-on-surface select-none">
        <ThemeProvider>
          {children}
          <NotificationHost />
          <HmisBatchResultsHost />
          <DesktopClientHost />
        </ThemeProvider>
      </body>
    </html>
  );
}
