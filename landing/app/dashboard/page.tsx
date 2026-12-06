'use client';

import dynamic from 'next/dynamic';
import { useEffect } from 'react';

const Console = dynamic(() => import('./console'), { ssr: false, loading: () => <p>Loading console…</p> });
const registry = process.env.NEXT_PUBLIC_CONSOLE_ORIGIN;

export default function DashboardRoute() {
  useEffect(() => {
    if (registry && location.origin !== registry) {
      location.replace(`${registry}/dashboard${location.search}${location.hash}`);
    }
  }, []);
  return <Console />;
}
