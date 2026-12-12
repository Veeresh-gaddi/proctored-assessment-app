import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Proctored Technical Assessment',
  description:
    'Timed technical assessment platform with integrity telemetry and reviewer dashboard',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
