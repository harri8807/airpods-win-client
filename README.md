# PodMate (AirPods Win Client)

**English** | [简体中文](./README.zh-CN.md)

[![Microsoft Store](https://img.shields.io/badge/Microsoft%20Store-PodMate%20for%20Windows-0078D6?style=flat&logo=microsoft&logoColor=white)](https://apps.microsoft.com/detail/9NV6QN02Q3J7)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=flat&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/omesut)

> **Author**: [o_mesut](https://x.com/o_mesut_) · **License**: MIT · **Version**: `v2.0.0` (Tauri 2 + Pure Rust · ~2 MB)
>
> **Microsoft Store**: Available now on the Microsoft Store as **[PodMate for Windows](https://apps.microsoft.com/detail/9NV6QN02Q3J7)** ($2.99 — officially signed MSIX with Store-managed updates).
>
> **Verified Hardware**: Fully tested and verified on **AirPods (1st, 2nd, and 4th generation)** and **AirPods Pro (2nd generation)** — including pairing, one-click connect/disconnect, live BLE battery, open-case popup, audio output switching, and in-ear detection.

An ultra-lightweight Apple-style AirPods companion client for Windows 10/11 built with **Tauri 2 + a pure Rust native Windows WinRT / BLE / CoreAudio engine** (~2 MB installer, ~2.5 MB Store MSIX, zero Python subprocesses), featuring dark & light frosted-glass themes and GitHub Releases auto-updating.

## Screenshots

| Dark Mode (Control Center) | Light Mode (Control Center) |
| :---: | :---: |
| <img src="./docs/screenshot-home-dark.png" alt="AirPods Win Client Dark Mode" width="340" /> | <img src="./docs/screenshot-home-light.png" alt="AirPods Win Client Light Mode" width="340" /> |

## Key Features
- **System Tray & One-Click Connect / Disconnect**: Manage paired AirPods directly from the Control Center or system tray (identifies Apple hardware via Bluetooth Vendor ID `0x004C` & Audio Device Class — works with any custom device name). Includes one-click **Forget Device** (`unpair_async`).
- **Open-Case Popup & Live BLE Battery**: Listens to Apple Proximity Pairing BLE advertisements (`0x004C / 0x07`) with multi-device office interference filtering, an iOS-style bottom-right popup on lid open, and smart charging-case battery caching when earbuds are worn.
- **Connection-Aware State Sync**: Automatically pauses live BLE dashboard updates and in-ear triggers when no paired headset is connected, keeping your UI clean from nearby colleagues' AirPods.
- **Device Details Panel**: Displays Classic Bluetooth MAC, BLE RPA address, hardware model ID, live RSSI signal quality, per-ear charging & in-ear status, lid state, associated audio endpoints, and copyable raw 27-byte BLE hex frames.
- **One-Click Audio Output Switcher & Capsule Volume Slider**: Lists active Windows playback endpoints, switches default output in one click (with optional auto-switch on connect), and includes an Apple Control Center-style capsule volume slider with click/drag, scroll-wheel fine-tuning (`±4%`), keyboard shortcuts, and one-click mute that syncs automatically per output device.
- **Bluetooth Speaker & Multi-Brand Audio Support**: Distinguishes Apple AirPods from generic Bluetooth speakers and third-party headphones with dedicated vector illustrations, Windows PnP battery reporting, one-click manual speaker/headphones icon switching (persisted per MAC), and strict Apple BLE isolation so non-Apple devices never pick up nearby AirPods broadcasts.
- **In-Ear Detection (Auto Pause / Resume)**: Integrates BLE in-ear flags with Windows Global System Media Transport Controls (GSMTC) to pause media when both earbuds are removed and resume when worn again.
- **First-Time Pairing Wizard**: Step-by-step visual guide with Windows Classic Bluetooth (`AssociationEndpoint`) discovery and WinRT custom pairing (auto-connects and switches audio after pairing).
- **Dark & Light Frosted-Glass Themes**: Synchronized Apple-style dark and light themes across the Control Center, open-case popup, and pairing wizard.
- **Seamless Auto-Update via GitHub Releases**: Checks for new releases automatically, prioritizes `Setup-*.exe`, downloads with live progress, and cleanly exits the old client so the installer upgrades in place.

## Quick Start

### Option 1: Install from Microsoft Store (Official Signed MSIX)
Get **[PodMate for Windows on Microsoft Store](https://apps.microsoft.com/detail/9NV6QN02Q3J7)** ($2.99) — officially signed MSIX package with seamless Store-managed updates, and a great way to support ongoing development.

### Option 2: Download Prebuilt Windows `.exe` (Free, GitHub Releases)
Download the latest release from [GitHub Releases](https://github.com/harri8807/airpods-win-client/releases) — tiny single-binary builds ready out of the box:
- **`PodMate-Setup-*.exe`**: Standard Windows NSIS installer (~2 MB).
- **`PodMate-Portable-*.exe`**: Single-file portable executable (~5 MB).

### Option 3: Run from Source (Rust + Node.js)
1. Install Tauri CLI:
   ```powershell
   npm install
   ```
2. Launch in dev mode by double-clicking `start.bat` or running:
   ```powershell
   npm run dev
   ```
3. Build optimized Windows installer & Store MSIX:
   ```powershell
   npm run build:win
   npm run build:msix
   ```

## Automated GitHub Release Workflow
This repository includes `.github/workflows/release.yml`:
1. Bump version in `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json` (e.g., `2.0.0`).
2. Commit and push the matching tag:
   ```powershell
   git tag -a v2.0.0 -m "Release v2.0.0"
   git push origin main --tags
   ```
3. GitHub Actions automatically runs `cargo test --lib`, builds `PodMate-Setup-*.exe`, `PodMate-Portable-*.exe`, and an unsigned Microsoft Store `PodMate_*_x64.msix` artifact, extracts the release notes from [CHANGELOG.md](./CHANGELOG.md), and publishes the GitHub Release.

## Changelog
See [CHANGELOG.md](./CHANGELOG.md) or [GitHub Releases](https://github.com/harri8807/airpods-win-client/releases) for the full release history.

## Support
PodMate is free and open-source. If it saves you time every day, consider starring the repository or buying me a coffee ☕:

<a href="https://buymeacoffee.com/omesut" target="_blank">
  <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="44" />
</a>
