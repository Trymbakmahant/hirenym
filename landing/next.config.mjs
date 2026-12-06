export default {
  output: 'export',
  webpack(config) {
    // Wallet connectors run only in the browser; do not bundle Coinbase's Node payment SDK.
    config.resolve.alias['@base-org/account$'] = '@base-org/account/browser';
    config.resolve.alias['@react-native-async-storage/async-storage'] = false;
    config.resolve.extensionAlias = { ...config.resolve.extensionAlias, '.js': ['.ts', '.tsx', '.js'] };
    return config;
  },
};
