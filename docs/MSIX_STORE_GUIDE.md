# Microsoft Store MSIX 打包与上架指南（PodMate for Windows · Tauri 2 + Rust）

为了避免在 Microsoft Store 审核中触发 Apple 的 **AirPods** 商标冲突，MSIX 清单与界面品牌名统一使用 **PodMate for Windows**（应用内中英文统一显示为 **PodMate**）。`v2.0.0` 起已全面迁移至 **Tauri 2 + 纯 Rust 原生引擎**，MSIX 商店包体由原 Electron 版 131.6 MB 压缩至约 **2.5 MB**。

## 1. 商标避坑与商店合规项

| 检查项 | 当前配置 | 说明 |
| :--- | :--- | :--- |
| 应用展示名 (`DisplayName`) | `PodMate for Windows`（应用内统一：`PodMate`） | 避开 `AirPods` 商标 |
| 包标识 (`Identity Name`) | `omesut.PodMateforWindows`（支持参数/环境变量覆盖） | 与 Partner Center 分配值一致，支持老用户无感平滑升级 |
| 发布者 (`Publisher`) | `CN=C72DA69F-7A32-466C-91B1-41402EC38FEF` | 与 Partner Center 发布者一致 |
| 可执行文件名 | `podmate.exe` | 纯 Rust + Tauri 2 单文件原生可执行程序 |
| 应用内自更新 | MSIX 环境下自动禁用（`is_msix_package()` 检测） | 符合 Microsoft Store 政策 10.2.5 |
| 开机自启 | WinRT `StartupTask` (`PodMateStartup`) | 商店版合规开机自启，同步到系统「任务管理器 → 启动应用」 |
| 权限声明 | `internetClient` + `runFullTrust` + `bluetooth` | 支持原生 WinRT 蓝牙 / BLE / CoreAudio 调用 |

## 2. 打包上传 Microsoft Store 的 MSIX

确保已安装 **Rust 工具链** 与 **Windows 10/11 SDK**（含 `makeappx.exe`）：

```powershell
# 一键编译 Release podmate.exe 并打包无签名商店提交版 MSIX：
.\scripts\build-msix.ps1 -RebuildApp

# 或使用 npm 脚本（如已执行过 npm run build:win）：
npm run build:msix
```

如需本地安装测试或 WACK 认证验证，可附加 `-SelfSign` 生成自签名开发证书并签名：

```powershell
.\scripts\build-msix.ps1 -SelfSign
```

构建产物位于：
`dist-store/PodMate_<version>_x64.msix`（约 **2.5 MB**）

> **说明**：提交到 Microsoft Partner Center 的 `.msix` **不需要本地商业代码签名证书**，微软商店会在认证流程中使用官方证书自动签名。
