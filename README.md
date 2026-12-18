# AirPods 伴侣（Windows 客户端）

> **Author**: Huangsh · **License**: MIT · **Version**: `v1.0.0`

一款面向 Windows 10/11 的苹果蓝牙耳机伴侣桌面客户端，采用 **Electron 苹果风磨砂玻璃界面 + Python 原生 Windows 蓝牙 / BLE / 音频桥接**，支持深色 / 浅色主题与 GitHub Releases 自动在线更新。

## 核心功能
- **系统托盘常驻 & 一键连接 / 断开**：点击托盘菜单或控制中心即可直接连接/断开已配对的 AirPods（兼容任意自定义耳机名，如「戴戴」等），无需反复进入 Windows 系统设置。
- **开盖弹窗 & 实时电量（BLE 广播解析）**：实时监听苹果 Proximity Pairing BLE 广播（`0x004C / 0x07`），自动锁定最近耳机防办公室多设备串扰；开盖在屏幕右下角弹出类 iOS 电量卡片，并支持取出双耳后的充电盒电量智能缓存。
- **设备详情面板**：完整展示经典蓝牙 MAC、BLE 随机地址（RPA）、硬件型号 ID、信号强度 RSSI、双耳入耳/充电状态、盒盖状态、音频通道端点以及可一键复制的原始 27 字节 Hex 广播帧。
- **音频输出一键切换**：列出当前可用音频输出设备，一键设为 Windows 默认输出；支持连接 AirPods 后自动切换。
- **入耳检测（自动暂停 / 恢复）**：通过 BLE 入耳状态位联动 Windows 全局媒体控制（GSMTC），摘下双耳自动暂停播放，重新佩戴后恢复。
- **首次配对向导**：内置分步图文引导、附近未配对蓝牙扫描与 WinRT 自定义配对（支持 AirPods 4 / AirPods Pro 2）。
- **深色 / 浅色磨砂主题**：支持一键切换苹果风深色与浅色外观，控制中心、开盖弹窗、配对向导三端同步。
- **GitHub Releases 自动检测与在线更新**：启动自动检测最新版本，发现新版本后支持一键下载 Release 安装包并启动安装（源码模式支持 `git pull` 一键拉取更新）。

## 快速开始
1. 安装依赖：
   ```powershell
   npm install
   cd native
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   ```
2. 启动应用：双击 `start.bat` 或运行 `npm start`。

## GitHub 开源与发版说明
1. 在 GitHub 上创建仓库（例如 `harri8807/airpods-win-client`），并在客户端「关于与在线更新」中确认仓库地址。
2. 每次发布新版本时，更新 `package.json` 中的 `"version"`（如 `1.1.0`），然后推送 Tag 并在 GitHub 创建对应 Release（如 `v1.1.0`），附带打包好的 `.exe` 安装包或 `.zip` 即可触发所有已安装客户端的自动更新提示与一键下载安装。
