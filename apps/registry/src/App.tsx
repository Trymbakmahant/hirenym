import { useEffect, useState } from 'react';
import { LandingPage } from './LandingPage.js';
import { DashboardPage } from './DashboardPage.js';

export type RoutePath = '/' | '/dashboard';

function readRoute(): RoutePath {
  return window.location.pathname === '/dashboard' ? '/dashboard' : '/';
}

export function App() {
  const [route, setRoute] = useState<RoutePath>(readRoute);

  useEffect(() => {
    const onPopState = () => setRoute(readRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function navigate(to: RoutePath) {
    if (window.location.pathname !== to) {
      window.history.pushState(null, '', to);
      setRoute(to);
      window.scrollTo({ top: 0 });
    }
  }

  return route === '/dashboard'
    ? <DashboardPage onNavigate={navigate} />
    : <LandingPage onNavigate={navigate} />;
}
