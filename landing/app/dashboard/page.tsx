'use client';

import dynamic from 'next/dynamic';

const Console = dynamic(() => import('./console'), { ssr: false, loading: () => <p>Loading console…</p> });

export default function DashboardRoute() {
  return <Console />;
}
