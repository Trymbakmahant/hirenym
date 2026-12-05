// Wallet connection for the maker mint flow. Sepolia-only; the project id is a
// placeholder because the demo path uses injected wallets, not WalletConnect relay.
import { getDefaultConfig } from '@rainbow-me/rainbowkit';
import { sepolia } from 'wagmi/chains';

export const wagmiConfig = getDefaultConfig({
  appName: 'HirePros',
  projectId: 'hirepros-local-demo',
  chains: [sepolia],
  ssr: false,
});
