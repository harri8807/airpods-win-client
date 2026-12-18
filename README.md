# AirPods Win Client

**English** | [简体中文](./README.zh-CN.md)

> **Author**: Huangsh · **License**: MIT · **Version**: `v1.0.4`
>
> **Verified Hardware**: Fully tested on **AirPods (2nd generation)** and **AirPods 4 (Active Noise Cancellation)** — including pairing, one-click connect/disconnect, live BLE battery, open-case popup, audio output switching, and in-ear detection.

A modern Apple-style AirPods companion client for Windows 10/11 built with an **Electron frosted-glass UI + native Python Windows Bluetooth / BLE / CoreAudio bridge**, featuring dark & light themes and GitHub Releases auto-updating.

## Screenshots

| Dark Mode (Control Center) | Light Mode (Control Center) |
| :---: | :---: |
| <img src="./docs/screenshot-home-dark.png" alt="AirPods Win Client Dark Mode" width="340" /> | <img src="./docs/screenshot-home-light.png" alt="AirPods Win Client Light Mode" width="340" /> |

## Key Features
- **System Tray & One-Click Connect / Disconnect**: Manage paired AirPods directly from the Control Center or system tray (identifies Apple hardware via Bluetooth Vendor ID `0x004C` & Audio Device Class — works with any custom device name). Includes one-click **Forget Device** (`unpair_async`).
- **Open-Case Popup & Live BLE Battery**: Listens to Apple Proximity Pairing BLE advertisements (`0x004C / 0x07`) with multi-device office interference filtering, an iOS-style bottom-right popup on lid open, and smart charging-case battery caching when earbuds are worn.
- **Connection-Aware State Sync**: Automatically pauses live BLE dashboard updates and in-ear triggers when no paired headset is connected, keeping your UI clean from nearby colleagues' AirPods.
- **Device Details Panel**: Displays Classic Bluetooth MAC, BLE RPA address, hardware model ID, live RSSI signal quality, per-ear charging & in-ear status, lid state, associated audio endpoints, and copyable raw 27-byte BLE hex frames.
- **One-Click Audio Output Switcher**: Lists active Windows playback endpoints and switches the default output device in one click (with optional auto-switch upon connecting AirPods).
- **In-Ear Detection (Auto Pause / Resume)**: Integrates BLE in-ear flags with Windows Global System Media Transport Controls (GSMTC) to pause media when both earbuds are removed and resume when worn again.
- **First-Time Pairing Wizard**: Step-by-step visual guide with Windows Classic Bluetooth (`AssociationEndpoint`) discovery and WinRT custom pairing (auto-connects and switches audio after pairing).
- **Dark & Light Frosted-Glass Themes**: Synchronized Apple-style dark and light themes across the Control Center, open-case popup, and pairing wizard.
- **Seamless Auto-Update via GitHub Releases**: Checks for new releases automatically, prioritizes `Setup-*.exe`, downloads with live progress, and cleanly exits the old client so the installer upgrades in place.

## Quick Start

### Option 1: Download Prebuilt Windows `.exe` (Recommended)
Download the latest release from [GitHub Releases](https://github.com/harri8807/airpods-win-client/releases) — no Node.js or Python installation required:
- **`AirPods-Win-Client-Setup-*.exe`**: Standard Windows installer with Start Menu & Desktop shortcuts.
- **`AirPods-Win-Client-Portable-*.exe`**: Single-file portable executable.

### Option 2: Run from Source
1. Install Node.js and Python dependencies:
   ```powershell
   npm install
   cd native
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   ```
2. Launch the app by double-clicking `start.bat` or running:
   ```powershell
   npm start
   ```

## Automated GitHub Release Workflow
This repository includes `.github/workflows/release.yml`:
1. Bump `"version"` in `package.json` (e.g., `1.0.5`).
2. Commit and push the matching tag:
   ```powershell
   git tag -a v1.0.5 -m "Release v1.0.5"
   git push origin main --tags
   ```
3. GitHub Actions automatically compiles `bridge.exe` (PyInstaller), builds both `Setup-*.exe` and `Portable-*.exe` (`electron-builder`), and publishes the GitHub Release.

## Changelog

### `v1.0.4`
- **Forget Device**: Added a "Forget" button next to each paired Bluetooth device with confirmation dialog, automatic service disconnect, and WinRT `unpair_async()` removal.
- **Connection-Aware Refresh**: Stopped refreshing live BLE battery, details, tray tooltip, and in-ear triggers when no paired device is connected.

### `v1.0.3`
- **Seamless Online Updater**: Prioritized `Setup-*.exe` release assets and automatically stopped `bridge.exe` & exited the running app before launching the installer.

### `v1.0.2`
- **AirPods (2nd Gen) Support**: Upgraded Classic Bluetooth discovery to WinRT `AssociationEndpoint` with late name resolution, lowered default BLE RSSI threshold to `-82 dBm`, and synced UI state automatically once `bridge.exe` boots.
- **UI & Docs Polish**: Simplified the About card, refreshed the Light Mode screenshot, and documented verified AirPods 2 & AirPods 4 support.

### `v1.0.1`
- **Standalone Windows Executables**: Added PyInstaller (`bridge.exe`) + `electron-builder` packaging for both `Setup.exe` and `Portable.exe`.

### `v1.0.0`
- Initial open-source release with frosted-glass Control Center, Dark/Light themes, system tray quick connect, BLE battery popup, Device Details panel, in-ear detection, Pairing Wizard, and GitHub Releases updater.
