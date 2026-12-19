/**
 * Electron Builder configuration for Microsoft Store MSIX packaging.
 *
 * Brand name is intentionally set to "PodMate" to avoid third-party trademarks
 * (e.g., "AirPods") in Microsoft Store metadata, package identity, and executable name.
 *
 * Before uploading to Microsoft Partner Center, set these environment variables
 * to match your reserved app identity in Partner Center -> Product Identity:
 *   - MSIX_IDENTITY_NAME           (e.g. "omesut.PodMateforWindows")
 *   - MSIX_PUBLISHER               (e.g. "CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX")
 *   - MSIX_PUBLISHER_DISPLAY_NAME  (e.g. "o_mesut")
 *   - MSIX_DISPLAY_NAME            (optional, defaults to "PodMate for Windows")
 */

const displayName = process.env.MSIX_DISPLAY_NAME || 'PodMate for Windows';
const identityName = process.env.MSIX_IDENTITY_NAME || 'omesut.PodMateforWindows';
const publisher = process.env.MSIX_PUBLISHER || 'CN=C72DA69F-7A32-466C-91B1-41402EC38FEF';
const publisherDisplayName = process.env.MSIX_PUBLISHER_DISPLAY_NAME || 'o_mesut';

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'com.huangsh.podmate',
  productName: 'PodMate',
  copyright: 'Copyright © 2026 o_mesut',
  extraMetadata: {
    name: 'podmate',
    description:
      'Wireless Bluetooth earbuds companion for Windows with live BLE battery popup, one-click connect, audio output switching, and in-ear detection.',
  },
  directories: {
    output: 'dist/msix',
    buildResources: 'build',
  },
  files: [
    'src/**/*',
    'package.json',
    'LICENSE',
  ],
  extraResources: [
    {
      from: 'native/dist/bridge.exe',
      to: 'native/bridge.exe',
    },
  ],
  win: {
    icon: 'build/icon.ico',
    target: [
      {
        target: 'appx',
        arch: ['x64'],
      },
    ],
  },
  appx: {
    applicationId: 'PodMate',
    displayName,
    identityName,
    publisher,
    publisherDisplayName,
    backgroundColor: '#1c1c1e',
    showNameOnTiles: true,
    languages: ['en-US', 'zh-CN'],
    artifactName: 'PodMate-${version}-${arch}.msix',
    minVersion: '10.0.17763.0',
    maxVersionTested: '10.0.22621.0',
    addAutoLaunchExtension: false,
  },
};
