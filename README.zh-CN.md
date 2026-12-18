# AirPods 伴侣（AirPods Win Client）

[English](./README.md) | **简体中文**

> **Author**: Huangsh · **License**: MIT · **Version**: `v1.0.4`
>
> **实测兼容设备**：已在 **AirPods（第 2 代）** 与 **AirPods 4（主动降噪）** 上完整实测通过（配对、一键连接/断开、实时电量、开盖弹窗、音频切换、入耳检测）。

一款面向 Windows 10/11 的苹果蓝牙耳机伴侣桌面客户端，采用 **Electron 苹果风磨砂玻璃界面 + Python 原生 Windows 蓝牙 / BLE / 音频桥接**，支持深色 / 浅色主题与 GitHub Releases 自动在线更新。

## 界面预览

| 深色模式（控制中心） | 浅色模式（控制中心） |
| :---: | :---: |
| <img src="./docs/screenshot-home-dark.png" alt="AirPods 伴侣 深色模式首页" width="340" /> | <img src="./docs/screenshot-home-light.png" alt="AirPods 伴侣 浅色模式首页" width="340" /> |

## 核心功能
- **系统托盘常驻 & 一键连接 / 断开 / 忘记**：点击托盘菜单或控制中心即可直接连接、断开或一键「忘记」已配对的 AirPods（基于 Apple 硬件 VID `0x004C` 与蓝牙音频类识别，兼容任意自定义耳机名），无需反复进入 Windows 系统设置。
- **开盖弹窗 & 实时电量（BLE 广播解析）**：实时监听苹果 Proximity Pairing BLE 广播（`0x004C / 0x07`），自动锁定最近耳机防办公室多设备串扰；开盖在屏幕右下角弹出类 iOS 电量卡片，并支持取出双耳后的充电盒电量智能缓存。
- **未连接防串扰**：未连接蓝牙耳机时自动暂停刷新控制中心电量、设备详情与入耳检测，避免办公室附近他人耳机广播干扰。
- **设备详情面板**：完整展示经典蓝牙 MAC、BLE 随机地址（RPA）、硬件型号 ID、信号强度 RSSI、双耳入耳/充电状态、盒盖状态、音频通道端点以及可一键复制的原始 27 字节 Hex 广播帧。
- **音频输出一键切换**：列出当前可用音频输出设备，一键设为 Windows 默认输出；支持连接 AirPods 后自动切换。
- **入耳检测（自动暂停 / 恢复）**：通过 BLE 入耳状态位联动 Windows 全局媒体控制（GSMTC），摘下双耳自动暂停播放，重新佩戴后恢复。
- **首次配对向导**：内置分步图文引导、附近未配对蓝牙扫描与 WinRT 自定义配对（配对成功后自动连接并切换音频）。
- **深色 / 浅色磨砂主题**：支持一键切换苹果风深色与浅色外观，控制中心、开盖弹窗、配对向导三端同步。
- **GitHub Releases 自动检测与无缝在线更新**：启动自动检测最新版本，发现新版本后优先下载 `Setup-*.exe` 安装包并自动退出旧版本完成无缝覆盖安装。

## 快速开始

### 方式一：直接下载预编译 `.exe`（推荐）
前往 [GitHub Releases](https://github.com/harri8807/airpods-win-client/releases) 下载最新版本，无需安装 Node.js 和 Python，开箱即用：
- **`AirPods-Win-Client-Setup-*.exe`**：标准 Windows 安装包（支持自定义安装路径与桌面快捷方式）。
- **`AirPods-Win-Client-Portable-*.exe`**：单文件绿色免安装版。

### 方式二：从源码运行
1. 安装依赖：
   ```powershell
   npm install
   cd native
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   ```
2. 启动应用：双击 `start.bat` 或运行 `npm start`。

## GitHub 开源与自动发版说明
本项目已配置 GitHub Actions 自动发版工作流（`.github/workflows/release.yml`）：
1. 修改 `package.json` 中的 `"version"`（例如 `1.0.5`）。
2. 提交并推送对应 Tag：
   ```powershell
   git tag -a v1.0.5 -m "Release v1.0.5"
   git push origin main --tags
   ```
3. GitHub Actions 会自动编译独立 `bridge.exe`、打包 `Setup-*.exe` 与 `Portable-*.exe` 并创建对应的 **GitHub Release**。

## 更新记录（Changelog）

### `v1.0.4`
- **新增「忘记设备」功能**：在已配对蓝牙设备列表新增「忘记」按钮，二次确认后自动断开并调用 WinRT `unpair_async()` 从系统蓝牙中彻底移除配对记录。
- **未连接时不刷新设备状态**：未连接蓝牙耳机时暂停刷新控制中心电量、设备详情、托盘电量与入耳检测，避免办公室附近他人 AirPods 广播干扰；断开或忘记设备后立即清空状态。

### `v1.0.3`
- **无缝在线更新优化**：优先匹配下载 `Setup-*.exe` 安装包，并在拉起安装程序后自动停止后台桥接进程并退出旧版客户端，实现零冲突覆盖安装。

### `v1.0.2`
- **第二代 AirPods 全面适配**：改用 WinRT `AssociationEndpoint` 主动扫描并补全名称延迟解析，放宽 BLE 信号阈值至 `-82 dBm`，修复打包版 `bridge.exe` 启动时序导致的状态未同步问题。
- **界面与文档打磨**：精简「关于」卡片，更新浅色主题高清首页截图，明确标注 AirPods 2 与 AirPods 4 实测通过。

### `v1.0.1`
- **独立 Windows `.exe` 打包发布**：引入 PyInstaller（内置独立 `bridge.exe`）与 `electron-builder`，同时提供安装版（`Setup.exe`）与绿色免安装版（`Portable.exe`），终端用户无需安装 Node.js 和 Python。

### `v1.0.0`
- 首个正式开源版本：苹果风磨砂玻璃控制中心、深色/浅色主题切换、系统托盘常驻一键连接/断开、BLE 开盖弹窗与电量缓存、设备详情面板、入耳检测自动暂停/恢复、首次配对向导与 GitHub Releases 自动更新。
