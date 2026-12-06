'use client';

import '@rainbow-me/rainbowkit/styles.css';
import { RainbowKitProvider, lightTheme } from '@rainbow-me/rainbowkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WagmiProvider } from 'wagmi';
import { DashboardPage } from './DashboardPage';
import { wagmiConfig } from './wagmi';

const queries = new QueryClient();
export default function Console() {
  return <WagmiProvider config={wagmiConfig}><QueryClientProvider client={queries}>
    <RainbowKitProvider theme={lightTheme({ accentColor: '#203e33', accentColorForeground: '#dcf576', borderRadius: 'none' })}>
      <DashboardPage />
    </RainbowKitProvider>
  </QueryClientProvider></WagmiProvider>;
}
