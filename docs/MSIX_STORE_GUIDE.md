# Microsoft Store MSIX 打包与上架指南（PodMate for Windows）

为了避免在 Microsoft Store 审核中触发 Apple 的 **AirPods** 商标冲突，MSIX 打包配置与默认界面品牌名已统一使用 **PodMate for Windows**（应用内中英文统一显示为 **PodMate**），同时保留原有的 NSIS / Portable 安装包配置以兼容旧版 GitHub Releases 更新。

## 1. 商标避坑与商店合规项

| 检查项 | 当前配置 | 说明 |
| :--- | :--- | :--- |
| 应用展示名 (`DisplayName`) | `PodMate for Windows`（应用内中英文统一：`PodMate`） | 避开 `AirPods` 商标 |
| 包标识 (`Identity Name`) | 通过环境变量 `MSIX_IDENTITY_NAME` 注入（默认 `omesut.PodMateforWindows`） | 与 Partner Center 分配值保持一致 |
| 发布者显示名 (`PublisherDisplayName`) | 通过环境变量 `MSIX_PUBLISHER_DISPLAY_NAME` 注入（默认 `o_mesut`） | 与 Partner Center 发布者一致 |
| 可执行文件名 | `app\PodMate.exe` | 由 `productName: "PodMate"` 自动生成 |
| 应用描述 (`Description`) | `Wireless Bluetooth earbuds companion for Windows...` | 仅描述通用无线蓝牙耳机功能，不含 `AirPods` |
| 应用内自更新 | Store/MSIX 环境下自动禁用 | 符合 Microsoft Store 政策 10.2.5（禁止商店应用自行下载执行 `.exe` 更新） |
| 权限声明 | `runFullTrust` | 支持 `bridge.exe` 调用 Windows 蓝牙 / BLE / CoreAudio |

> **商店提审提示**：在 Microsoft Partner Center 填写商店详情页描述时，如需说明兼容设备，可使用「兼容支持 Apple 蓝牙协议的无线耳机（如兼容 AirPods 系列）」这类合规的兼容声明，切勿将 `AirPods` 作为应用名称或副标题的主体。

## 2. 生成 MSIX 视觉素材

如果更新了 `build/icon.ico`，可重新生成 `build/appx/` 下的商店磁贴与图标：

```powershell
npm run assets:msix
```

## 3. 打包上传 Microsoft Store 的 MSIX

### 3.1 从 Partner Center 获取应用标识

登录 [Microsoft Partner Center](https://partner.microsoft.com/)，进入你的应用 -> **产品管理 -> 产品标识（Product Identity）**，记录以下 3 个字段：
- `Package/Identity/Name`
- `Package/Identity/Publisher`（格式如 `CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX`）
- `Package/Properties/PublisherDisplayName`

### 3.2 执行 MSIX 打包

确保 `native/dist/bridge.exe` 已存在（如需重编请先运行 PyInstaller），然后在 PowerShell 中设置环境变量并打包：

```powershell
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
$env:MSIX_IDENTITY_NAME = "你的PartnerCenter_IdentityName"
$env:MSIX_PUBLISHER = "CN=你的PartnerCenter_Publisher_GUID"
$env:MSIX_PUBLISHER_DISPLAY_NAME = "你的发布者名称"

npm run build:msix
```

构建产物位于：
`dist/msix/PodMate-<version>-x64.msix`

> **说明**：提交到 Microsoft Store 的 `.msix` **不需要本地代码签名证书**，Partner Center 会在认证流程中使用微软官方证书自动签名。
