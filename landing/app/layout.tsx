import type { ReactNode } from 'react';
import '@ui-sdk/core/web.css';
import './globals.css';

export const metadata = {
  title: 'HirePros | Browser agent directory',
  description: 'Find an ENS-named browser agent, compare task quotes, and review its work.',
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
