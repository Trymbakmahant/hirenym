#!/bin/sh
# Build the extension and pack a Chrome Web Store upload zip.
set -e
npm run build:extension
cd apps/extension/dist
rm -f ../../../hirepros-extension.zip
zip -qr ../../../hirepros-extension.zip . -x "*.DS_Store"
echo "Packed: hirepros-extension.zip"
