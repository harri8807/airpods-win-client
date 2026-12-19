# Changelog

All notable changes to **PodMate (AirPods Win Client)** are documented in this file.

## v1.0.7
- **Apple-Style Capsule Volume Control**: Added a macOS/iOS Control Center-style capsule volume slider at the top of the Audio Output card with smooth click/drag, mouse-wheel fine-tuning (`±4%`), keyboard control, one-click mute, and automatic volume sync when switching audio output devices.
- **Bluetooth Speaker & Generic Audio Device Adaptation**: Split Apple hardware detection (`isApple`) from device form factor (`airpods` / `speaker` / `headphones`), added dedicated speaker & headphones vector illustrations, Windows PnP generic Bluetooth battery reading, one-click persisted icon switching (`Speaker` ↔ `Headphones`), and strict BLE isolation for non-Apple devices.
- **Unified `PodMate` Branding & Microsoft Store Readiness**: Unified the app name as **PodMate** across English and Chinese UI, added Microsoft Store MSIX packaging configuration (`PodMate for Windows`), updated verified hardware list (AirPods 1, 2, 4 & AirPods Pro 2), and linked the author profile (`o_mesut`) to `https://x.com/o_mesut_`.
- **苹果控制中心同款胶囊音量条**：在音频输出卡片顶部新增胶囊音量滑块，支持点击/拖拽、滚轮 `±4%` 微调、键盘快捷键与一键静音，切换输出设备自动同步系统音量。
- **蓝牙音箱与多品牌蓝牙耳机自适应**：拆分 Apple 协议归属与设备形态识别，新增蓝牙音箱/通用耳机插画、Windows 系统通用电量读取、一键切换并记忆音箱/耳机图标，并隔离非苹果设备的 BLE 串扰；详情页自动隐藏无关的 Apple BLE 区块。
- **品牌统一与 Microsoft Store 上架准备**：中英文界面统一命名为 **PodMate**，完善 MSIX 微软商店打包配置（**PodMate for Windows**），更新实测机型（AirPods 1/2/4 及 AirPods Pro 2 代）与作者信息（`o_mesut`）。

## v1.0.6
- **Faster System-Proxy & Mirror Updater**: Switched update checks and downloads to Electron's native `net.fetch` (automatically honoring Windows system proxy / PAC), added automatic GitHub mirror fallback (`gh-proxy.com` / `ghfast.top`) when direct downloads stall or fail, displayed real-time download size & speed (`MB/s`), and added a one-click **Browser** download fallback button.
- **极速在线更新升级**：改用 Electron 原生 `net.fetch` 自动遵循 Windows 系统代理/PAC，新增直连失败/低速自动切换国内 GitHub 加速镜像回退，实时显示已下载大小、网速与当前节点，并新增「浏览器下载」兜底按钮。

## v1.0.5
- **Full Bilingual i18n (English & Simplified Chinese)**: Automatically follows the Windows system locale by default (Chinese locales display Simplified Chinese; all other unmatched locales default to English).
- **Live Language Switcher**: Added a quick `EN / 中` toggle in the titlebar and an `Auto / English / 简体中文` selector in Settings, synchronized in real time across the Control Center, Device Details, Open-Case Popup, Pairing Wizard, System Tray menu, and updater notifications.
- **完整中英文双语版本**：默认跟随系统语言自动展示（中文系统显示简体中文，其余未匹配语言默认展示英语），标题栏与设置页支持随时一键切换，所有窗口与系统托盘菜单实时联动。

## v1.0.4
- **Forget Device (`unpair_async`)**: Added a "Forget" button next to each paired Bluetooth device with a confirmation dialog, automatic A2DP/HFP service disconnect, and WinRT `unpair_async()` removal from Windows Bluetooth.
- **Connection-Aware BLE Sync**: Paused live BLE battery, Device Details, tray tooltip, and in-ear detection updates whenever no paired headset is connected, eliminating office multi-AirPods interference.
- **新增「忘记设备」**：支持在已配对列表一键断开并彻底移除系统蓝牙配对记录。
- **未连接时不刷新状态**：断开或未连接耳机时立即清空并暂停 BLE 电量与入耳检测刷新，防止周围他人耳机串扰。

## v1.0.3
- **Seamless Online Updater**: Prioritized downloading `Setup-*.exe` release installers and automatically stopped `bridge.exe` & exited the running app before launching the installer for zero-conflict upgrades.
- **无缝在线更新优化**：优先下载 `Setup-*.exe` 安装包，拉起安装向导后自动退出旧客户端实现零冲突覆盖安装。

## v1.0.2
- **AirPods (2nd Gen) Support**: Upgraded Classic Bluetooth discovery to WinRT `AssociationEndpoint` with late name resolution, lowered default BLE RSSI threshold to `-82 dBm`, and synced UI state automatically once `bridge.exe` boots.
- **UI & Docs Polish**: Simplified the About card, refreshed the Light Mode screenshot, and documented verified AirPods 2 & AirPods 4 support.
- **第二代 AirPods 全面适配**：优化经典蓝牙扫描与延迟名称解析、放宽 BLE 信号阈值、修复打包版启动同步时序，并精简关于页与更新浅色截图。

## v1.0.1
- **Standalone Windows Executables**: Added PyInstaller (`bridge.exe`) and `electron-builder` packaging for both `AirPods-Win-Client-Setup-*.exe` and `AirPods-Win-Client-Portable-*.exe` with zero Node.js/Python runtime requirements.
- **独立 Windows `.exe` 打包**：同时发布安装版（Setup.exe）与绿色免安装版（Portable.exe），内置 `bridge.exe` 开箱即用。

## v1.0.0
- Initial open-source release with frosted-glass Control Center, Dark/Light themes, system tray quick connect, BLE open-case battery popup, Device Details panel, in-ear detection, Pairing Wizard, and GitHub Releases auto-updater.
- 首个正式开源版本：苹果风控制中心、深浅双主题、托盘一键连接、BLE 开盖弹窗与电量缓存、设备详情面板、入耳检测、首次配对向导与自动更新。
