# PodMate（AirPods Win Client）

[English](./README.md) | **简体中文**

[![Microsoft Store](https://img.shields.io/badge/Microsoft%20Store-PodMate%20for%20Windows-0078D6?style=flat&logo=microsoft&logoColor=white)](https://apps.microsoft.com/detail/9NV6QN02Q3J7)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=flat&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/omesut)

> **Author**: [o_mesut](https://x.com/o_mesut_) · **License**: MIT · **Version**: `v1.0.7`
>
> **Microsoft Store**：现已正式上架 Windows 微软商店 — **[PodMate for Windows](https://apps.microsoft.com/detail/9NV6QN02Q3J7)**（$2.99，官方签名 MSIX 版，由商店自动托管更新）。
>
> **实测兼容设备**：已在 **AirPods 1、2、4** 以及 **AirPods Pro（第 2 代）** 上完整实测验证通过（配对、一键连接/断开、实时电量、开盖弹窗、音频切换、入耳检测）。

一款面向 Windows 10/11 的苹果蓝牙耳机伴侣桌面客户端，采用 **Electron 苹果风磨砂玻璃界面 + Python 原生 Windows 蓝牙 / BLE / 音频桥接**，支持深色 / 浅色主题与 GitHub Releases 自动在线更新。

## 界面预览

| 深色模式（控制中心） | 浅色模式（控制中心） |
| :---: | :---: |
| <img src="./docs/screenshot-home-dark.png" alt="PodMate 深色模式首页" width="340" /> | <img src="./docs/screenshot-home-light.png" alt="PodMate 浅色模式首页" width="340" /> |

## 核心功能
- **系统托盘常驻 & 一键连接 / 断开 / 忘记**：点击托盘菜单或控制中心即可直接连接、断开或一键「忘记」已配对的 AirPods（基于 Apple 硬件 VID `0x004C` 与蓝牙音频类识别，兼容任意自定义耳机名），无需反复进入 Windows 系统设置。
- **开盖弹窗 & 实时电量（BLE 广播解析）**：实时监听苹果 Proximity Pairing BLE 广播（`0x004C / 0x07`），自动锁定最近耳机防办公室多设备串扰；开盖在屏幕右下角弹出类 iOS 电量卡片，并支持取出双耳后的充电盒电量智能缓存。
- **未连接防串扰**：未连接蓝牙耳机时自动暂停刷新控制中心电量、设备详情与入耳检测，避免办公室附近他人耳机广播干扰。
- **设备详情面板**：完整展示经典蓝牙 MAC、BLE 随机地址（RPA）、硬件型号 ID、信号强度 RSSI、双耳入耳/充电状态、盒盖状态、音频通道端点以及可一键复制的原始 27 字节 Hex 广播帧。
- **音频输出一键切换 & 苹果风胶囊音量条**：列出当前可用音频输出设备，一键设为 Windows 默认输出（支持连接后自动切换）；内置控制中心同款胶囊音量滑块，支持点击/拖拽调节、鼠标滚轮 `±4%` 微调、快捷键以及一键静音，切换输出设备时自动同步系统音量。
- **蓝牙音箱与多品牌耳机适配**：区分 Apple 耳机与第三方蓝牙音箱/头戴耳机，提供专属音箱与通用耳机矢量插画、Windows 系统通用电量读取、按设备 MAC 永久记忆的一键「音箱/耳机图标」手动切换，并隔离非苹果设备的 BLE 广播监听防串扰。
- **入耳检测（自动暂停 / 恢复）**：通过 BLE 入耳状态位联动 Windows 全局媒体控制（GSMTC），摘下双耳自动暂停播放，重新佩戴后恢复。
- **首次配对向导**：内置分步图文引导、附近未配对蓝牙扫描与 WinRT 自定义配对（配对成功后自动连接并切换音频）。
- **深色 / 浅色磨砂主题**：支持一键切换苹果风深色与浅色外观，控制中心、开盖弹窗、配对向导三端同步。
- **GitHub Releases 自动检测与无缝在线更新**：启动自动检测最新版本，发现新版本后优先下载 `Setup-*.exe` 安装包并自动退出旧版本完成无缝覆盖安装。

## 快速开始

### 方式一：通过 Microsoft Store 安装（官方签名 MSIX）
前往 **[Microsoft Store 获取 PodMate for Windows](https://apps.microsoft.com/detail/9NV6QN02Q3J7)**（$2.99），采用微软官方签名 MSIX 封装、商店自动静默更新，也欢迎借此支持作者持续维护。

### 方式二：直接下载预编译 `.exe`（免费，GitHub Releases）
前往 [GitHub Releases](https://github.com/harri8807/airpods-win-client/releases) 下载最新版本，无需安装 Node.js 和 Python，开箱即用：
- **`AirPods-Win-Client-Setup-*.exe`**：标准 Windows 安装包（支持自定义安装路径与桌面快捷方式）。
- **`AirPods-Win-Client-Portable-*.exe`**：单文件绿色免安装版。

### 方式三：从源码运行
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
3. GitHub Actions 会自动编译独立 `bridge.exe`、打包 `Setup-*.exe` 与 `Portable-*.exe`，自动提取 [CHANGELOG.md](./CHANGELOG.md) 对应版本变更日志并发布 **GitHub Release**。

## 更新记录
完整版本变更日志请查看 [CHANGELOG.md](./CHANGELOG.md) 或 [GitHub Releases](https://github.com/harri8807/airpods-win-client/releases)。

## 支持作者
如果 **PodMate** 帮到了你，欢迎点个 ⭐ Star，也可以通过 Buy Me a Coffee 请作者喝杯咖啡 ☕：

<a href="https://buymeacoffee.com/omesut" target="_blank">
  <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="44" />
</a>
