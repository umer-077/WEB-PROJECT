import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Brew House Cafe | Order at your table',
  description: 'Fresh coffee and cafe favourites. Scan, order, and relax.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
