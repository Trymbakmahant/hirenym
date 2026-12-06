const registry = process.env.HIREPROS_REGISTRY_ORIGIN;
if (registry && (new URL(registry).origin !== registry || !registry.startsWith('https://'))) {
  throw Error('HIREPROS_REGISTRY_ORIGIN must be an HTTPS origin without a trailing slash.');
}

export default {
  output: 'export',
  env: { NEXT_PUBLIC_CONSOLE_ORIGIN: registry || '' },
  webpack(config) {
    // Wallet connectors run only in the browser; do not bundle Coinbase's Node payment SDK.
    config.resolve.alias['@base-org/account$'] = '@base-org/account/browser';
    config.resolve.alias['@react-native-async-storage/async-storage'] = false;
    config.resolve.extensionAlias = { ...config.resolve.extensionAlias, '.js': ['.ts', '.tsx', '.js'] };
    return config;
  },
};
