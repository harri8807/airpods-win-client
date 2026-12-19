import asyncio
import ctypes
from ctypes import wintypes
import re
import winreg
from typing import List, Dict, Any, Optional

try:
    from winrt.windows.devices.bluetooth import BluetoothDevice, BluetoothConnectionStatus
    from winrt.windows.devices.enumeration import (
        DeviceInformation,
        DeviceInformationKind,
        DevicePairingResultStatus,
        DeviceUnpairingResultStatus,
        DevicePairingKinds,
        DevicePairingProtectionLevel,
    )
    WINRT_BT_AVAILABLE = True
except ImportError:
    WINRT_BT_AVAILABLE = False


# Win32 Bluetooth APIs from bthprops.cpl for reliable audio profile connect/disconnect
class GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", wintypes.DWORD),
        ("Data2", wintypes.WORD),
        ("Data3", wintypes.WORD),
        ("Data4", ctypes.c_ubyte * 8),
    ]


class SYSTEMTIME(ctypes.Structure):
    _fields_ = [
        ("wYear", wintypes.WORD),
        ("wMonth", wintypes.WORD),
        ("wDayOfWeek", wintypes.WORD),
        ("wDay", wintypes.WORD),
        ("wHour", wintypes.WORD),
        ("wMinute", wintypes.WORD),
        ("wSecond", wintypes.WORD),
        ("wMilliseconds", wintypes.WORD),
    ]


class BLUETOOTH_DEVICE_INFO(ctypes.Structure):
    _fields_ = [
        ("dwSize", wintypes.DWORD),
        ("Address", ctypes.c_uint64),
        ("ulClassofDevice", wintypes.ULONG),
        ("fConnected", wintypes.BOOL),
        ("fRemembered", wintypes.BOOL),
        ("fAuthenticated", wintypes.BOOL),
        ("stLastSeen", SYSTEMTIME),
        ("stLastUsed", SYSTEMTIME),
        ("szName", wintypes.WCHAR * 248),
    ]


# AudioSinkServiceClass_UUID {0000110B-0000-1000-8000-00805F9B34FB}
AUDIO_SINK_UUID = GUID(
    0x0000110B, 0x0000, 0x1000, (ctypes.c_ubyte * 8)(0x80, 0x00, 0x00, 0x80, 0x5F, 0x9B, 0x34, 0xFB)
)
# HandsfreeServiceClass_UUID {0000111E-0000-1000-8000-00805F9B34FB}
HANDSFREE_UUID = GUID(
    0x0000111E, 0x0000, 0x1000, (ctypes.c_ubyte * 8)(0x80, 0x00, 0x00, 0x80, 0x5F, 0x9B, 0x34, 0xFB)
)

BLUETOOTH_SERVICE_DISABLE = 0x00
BLUETOOTH_SERVICE_ENABLE = 0x01

APPLE_AUDIO_KEYWORDS = ("airpods", "beats", "powerbeats", "solo", "studio")
SPEAKER_KEYWORDS = (
    "speaker", "soundbar", "soundlink", "soundcore", "homepod", "marshall",
    "jbl", "harman", "beosound", "sonos", "boom", "pill", "bose sound",
    "trek", "tdk", "tribit", "megaboom", "wonderboom", "emberton",
    "acton", "stanmore", "woburn", "kilburn", "minirig", "edifier",
    "音箱", "音响", "小爱", "天猫精灵", "小度",
)
HEADPHONE_KEYWORDS = (
    "headphone", "headset", "earbud", "earphone", "buds", "pods",
    "wh-", "wf-", "quietcomfort", "momentum", "freebuds", "enco",
    "耳机", "耳麦",
)
BLUETOOTH_BATTERY_PROP = "{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2"


def _format_mac(address_int: int) -> str:
    hex_str = f"{address_int:012X}"
    return ":".join(hex_str[i:i + 2] for i in range(0, 12, 2))


def _parse_mac(mac_str: str) -> int:
    cleaned = re.sub(r"[^0-9A-Fa-f]", "", mac_str or "")
    if not cleaned:
        return 0
    return int(cleaned, 16)


def _is_apple_audio_name(name: str) -> bool:
    low = (name or "").lower()
    return any(k in low for k in APPLE_AUDIO_KEYWORDS)


def _classify_device_type(name: str, is_apple: bool, is_audio_cod: bool, minor_cls: int) -> str:
    if is_apple:
        return "airpods"
    low = (name or "").lower()
    if any(k in low for k in SPEAKER_KEYWORDS):
        return "speaker"
    if any(k in low for k in HEADPHONE_KEYWORDS):
        return "headphones"
    if is_audio_cod:
        if minor_cls in (5, 7, 8, 10):
            return "speaker"
        return "headphones"
    return "other"


async def _get_pnp_battery_level(info) -> Optional[int]:
    """Read standard Windows Bluetooth battery level (0-100) via PnP ContainerId if reported."""
    try:
        props = getattr(info, "properties", None)
        if not props or not props.has_key("System.Devices.ContainerId"):
            return None
        cid = props.lookup("System.Devices.ContainerId")
        if not cid:
            return None
        cid_str = str(cid).strip("{}")
        if not cid_str:
            return None
        aqs = f'System.Devices.ContainerId:="{{{cid_str}}}"'
        devs = await DeviceInformation.find_all_async(
            aqs,
            [BLUETOOTH_BATTERY_PROP],
            DeviceInformationKind.DEVICE,
        )
        for d in devs:
            if d.properties.has_key(BLUETOOTH_BATTERY_PROP):
                val = d.properties.lookup(BLUETOOTH_BATTERY_PROP)
                if val is not None:
                    pct = int(val)
                    if 0 <= pct <= 100:
                        return pct
    except Exception:
        pass
    return None


def _is_apple_vid_in_registry(mac_str: str) -> bool:
    """Check Windows BTHENUM registry for Apple Vendor ID (0x004C) associated with this MAC."""
    mac_hex = re.sub(r"[^0-9A-Fa-f]", "", mac_str or "").upper()
    if len(mac_hex) != 12:
        return False
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Enum\BTHENUM") as root:
            idx = 0
            while True:
                try:
                    sub_name = winreg.EnumKey(root, idx)
                    idx += 1
                except OSError:
                    break
                upper_sub = sub_name.upper()
                if "VID&0001004C" in upper_sub or "VID&0002004C" in upper_sub:
                    try:
                        with winreg.OpenKey(root, sub_name) as dev_key:
                            j = 0
                            while True:
                                try:
                                    inst = winreg.EnumKey(dev_key, j)
                                    j += 1
                                except OSError:
                                    break
                                if mac_hex in inst.upper():
                                    return True
                    except OSError:
                        continue
    except OSError:
        pass
    return False


def _set_bt_audio_service_state(mac_address: str, enable: bool) -> Dict[str, Any]:
    """Enable or disable A2DP AudioSink + HFP services on a paired Bluetooth device via bthprops.cpl."""
    try:
        bthprops = ctypes.WinDLL("bthprops.cpl")
        BluetoothSetServiceState = bthprops.BluetoothSetServiceState
        BluetoothSetServiceState.argtypes = [
            wintypes.HANDLE,
            ctypes.POINTER(BLUETOOTH_DEVICE_INFO),
            ctypes.POINTER(GUID),
            wintypes.DWORD,
        ]
        BluetoothSetServiceState.restype = wintypes.DWORD
    except Exception as exc:
        return {"ok": False, "error": f"Failed to load bthprops.cpl: {exc}"}

    addr_int = _parse_mac(mac_address)
    if addr_int == 0:
        return {"ok": False, "error": "Invalid Bluetooth MAC address"}

    dev_info = BLUETOOTH_DEVICE_INFO()
    dev_info.dwSize = ctypes.sizeof(BLUETOOTH_DEVICE_INFO)
    dev_info.Address = addr_int

    flag = BLUETOOTH_SERVICE_ENABLE if enable else BLUETOOTH_SERVICE_DISABLE

    results = []
    for svc_name, guid in (("A2DP", AUDIO_SINK_UUID), ("HFP", HANDSFREE_UUID)):
        rc = BluetoothSetServiceState(None, ctypes.byref(dev_info), ctypes.byref(guid), flag)
        if enable and rc != 0:
            # Reset service state and retry once if Windows reports an existing stale handle
            BluetoothSetServiceState(None, ctypes.byref(dev_info), ctypes.byref(guid), BLUETOOTH_SERVICE_DISABLE)
            rc = BluetoothSetServiceState(None, ctypes.byref(dev_info), ctypes.byref(guid), BLUETOOTH_SERVICE_ENABLE)
        results.append((svc_name, int(rc)))

    # Return code 0 (ERROR_SUCCESS) on at least A2DP means success
    ok = any(rc == 0 for _, rc in results)
    return {
        "ok": ok,
        "results": [{"service": s, "code": c} for s, c in results],
        "error": None if ok else f"蓝牙音频服务连接失败（错误码：{results}）",
    }


async def list_paired_devices() -> List[Dict[str, Any]]:
    if not WINRT_BT_AVAILABLE:
        return []

    selector = BluetoothDevice.get_device_selector_from_pairing_state(True)
    infos = await DeviceInformation.find_all_async_aqs_filter(selector)
    devices: List[Dict[str, Any]] = []

    for info in infos:
        try:
            bt_dev = await BluetoothDevice.from_id_async(info.id)
            if not bt_dev:
                continue
            name = bt_dev.name or info.name or "未知蓝牙设备"
            mac = _format_mac(bt_dev.bluetooth_address)
            connected = bt_dev.connection_status == BluetoothConnectionStatus.CONNECTED
            cod = getattr(bt_dev, "class_of_device", None)
            major_cls = int(cod.major_class) if cod else 0
            minor_cls = int(cod.minor_class) if cod else 0
            is_audio_cod = major_cls == 4
            apple_vid = _is_apple_vid_in_registry(mac)
            is_apple = _is_apple_audio_name(name) or apple_vid
            device_type = _classify_device_type(name, is_apple, is_audio_cod, minor_cls)
            battery_level = await _get_pnp_battery_level(info) if connected else None
            minor_map = {
                1: "头戴式耳麦",
                2: "免提设备",
                5: "蓝牙音箱",
                6: "立体声耳机",
                7: "便携音频",
                8: "车载音频",
                10: "Hi-Fi 音频",
            }
            class_label = f"音频 / {minor_map.get(minor_cls, f'类型 {minor_cls}')}" if is_audio_cod else f"Major {major_cls} / Minor {minor_cls}"
            devices.append({
                "id": info.id,
                "name": name,
                "address": mac,
                "connected": connected,
                "paired": True,
                "majorClass": major_cls,
                "minorClass": minor_cls,
                "classLabel": class_label,
                "appleVendorId": "0x004C (Apple Inc.)" if apple_vid else ("名称匹配 Apple" if _is_apple_audio_name(name) else "标准蓝牙音频"),
                "isApple": is_apple,
                "deviceType": device_type,
                "batteryLevel": battery_level,
                "isAudioDevice": is_audio_cod or device_type in ("airpods", "speaker", "headphones"),
                "isAppleAudio": is_apple or is_audio_cod,
            })
        except Exception:
            continue

    # Sort connected devices first (Apple before generic audio), then paired Apple, then paired audio
    devices.sort(key=lambda d: (not d["connected"], not d["isApple"], not d["isAudioDevice"], d["name"].lower()))
    return devices


async def scan_unpaired_devices(timeout_sec: float = 10.0) -> List[Dict[str, Any]]:
    """Discover nearby unpaired Classic Bluetooth devices for the Pairing Wizard."""
    if not WINRT_BT_AVAILABLE:
        return []

    found: Dict[str, Dict[str, Any]] = {}
    selector = (
        'System.Devices.Aep.ProtocolId:="{e0cbf06c-cd8b-4647-bb8a-263b43f0f974}" '
        'AND System.Devices.Aep.IsPaired:=System.StructuredQueryType.Boolean#False'
    )
    req_props = [
        "System.ItemNameDisplay",
        "System.Devices.Aep.DeviceAddress",
        "System.Devices.Aep.IsConnected",
        "System.Devices.Aep.CanPair",
        "System.Devices.Aep.Bluetooth.IssueInquiry",
    ]

    try:
        watcher = DeviceInformation.create_watcher_with_kind_aqs_filter_and_additional_properties(
            selector,
            req_props,
            DeviceInformationKind.ASSOCIATION_ENDPOINT,
        )

        def on_added(_w, info):
            name = (info.name or "").strip()
            found[info.id] = {
                "id": info.id,
                "name": name,
                "paired": False,
                "isAppleAudio": _is_apple_audio_name(name),
                "canPair": bool(info.pairing and info.pairing.can_pair),
            }

        def on_updated(_w, update):
            entry = found.get(update.id)
            if not entry:
                return
            try:
                props = update.properties
                if props and props.has_key("System.ItemNameDisplay"):
                    new_name = str(props.lookup("System.ItemNameDisplay") or "").strip()
                    if new_name:
                        entry["name"] = new_name
                        entry["isAppleAudio"] = _is_apple_audio_name(new_name)
                if props and props.has_key("System.Devices.Aep.CanPair"):
                    entry["canPair"] = bool(props.lookup("System.Devices.Aep.CanPair"))
            except Exception:
                pass

        token_added = watcher.add_added(on_added)
        token_updated = watcher.add_updated(on_updated)
        watcher.start()
        await asyncio.sleep(timeout_sec)
        watcher.stop()
        watcher.remove_added(token_added)
        watcher.remove_updated(token_updated)
    except Exception:
        # Fallback to one-shot query
        try:
            infos = await DeviceInformation.find_all_async_aqs_filter(selector)
            for info in infos:
                name = (info.name or "").strip()
                found[info.id] = {
                    "id": info.id,
                    "name": name,
                    "paired": False,
                    "isAppleAudio": _is_apple_audio_name(name),
                    "canPair": bool(info.pairing and info.pairing.can_pair),
                }
        except Exception:
            pass

    # Resolve real names & audio class for discovered devices (Classic BT often resolves names late)
    resolved: List[Dict[str, Any]] = []
    for dev_id, entry in list(found.items()):
        try:
            bt_dev = await BluetoothDevice.from_id_async(dev_id)
            if bt_dev:
                bt_name = (bt_dev.name or "").strip()
                if bt_name:
                    entry["name"] = bt_name
                cod = getattr(bt_dev, "class_of_device", None)
                is_audio_cod = bool(cod and int(cod.major_class) == 4)
                mac = _format_mac(bt_dev.bluetooth_address)
                entry["address"] = mac
                entry["isAudioDevice"] = is_audio_cod
                entry["isAppleAudio"] = _is_apple_audio_name(entry["name"]) or is_audio_cod
        except Exception:
            pass

        if entry["name"]:
            resolved.append(entry)
        elif entry.get("isAudioDevice") and entry.get("address"):
            entry["name"] = f"蓝牙音频设备 ({entry['address']})"
            resolved.append(entry)

    resolved.sort(key=lambda d: (not d["isAppleAudio"], not d.get("isAudioDevice", False), d["name"].lower()))
    return resolved


PAIRING_STATUS_ZH = {
    0: "配对成功",
    1: "设备未处于配对模式（请确保耳机白灯闪烁）",
    2: "未完成配对",
    3: "设备已配对",
    4: "耳机拒绝了连接请求（请长按/双击重新进入白灯闪烁状态）",
    5: "已达到最大蓝牙连接数",
    6: "本机蓝牙硬件异常",
    7: "配对超时，请保持耳机盒盖开启并重试",
    8: "不允许进行身份验证",
    9: "配对验证失败，请重置耳机配对模式后重试",
    10: "未检测到支持的蓝牙配置文件",
    11: "无法满足加密保护级别",
    12: "蓝牙配对权限被拒绝",
    14: "配对已取消",
    15: "已有配对操作正在进行中，请稍候",
    16: "缺少配对处理程序",
    17: "配对请求被拒绝",
    19: "Windows 蓝牙配对失败，请确认耳机白灯持续闪烁后重试",
}


async def pair_device(device_id: str) -> Dict[str, Any]:
    if not WINRT_BT_AVAILABLE:
        return {"ok": False, "error": "WinRT Bluetooth unavailable"}
    try:
        info = await DeviceInformation.create_from_id_async(device_id)
        if not info:
            return {"ok": False, "error": "未找到该蓝牙设备"}
        if info.pairing.is_paired:
            return {"ok": True, "status": "AlreadyPaired"}

        custom = info.pairing.custom
        kinds = (
            DevicePairingKinds.CONFIRM_ONLY
            | DevicePairingKinds.CONFIRM_PIN_MATCH
            | DevicePairingKinds.DISPLAY_PIN
            | DevicePairingKinds.PROVIDE_PIN
        )

        def on_pairing_requested(_sender, args):
            try:
                if args.pairing_kind == DevicePairingKinds.PROVIDE_PIN:
                    args.accept_with_pin("0000")
                else:
                    args.accept()
            except Exception:
                pass

        token = custom.add_pairing_requested(on_pairing_requested)
        last_status_val = 19
        try:
            # Try Encryption first (AirPods SSP / Just Works), then Default, then None
            levels = (
                DevicePairingProtectionLevel.ENCRYPTION,
                DevicePairingProtectionLevel.DEFAULT,
                DevicePairingProtectionLevel.NONE,
            )
            for level in levels:
                res = await custom.pair_with_protection_level_async(kinds, level)
                last_status_val = int(res.status)
                if res.status in (
                    DevicePairingResultStatus.PAIRED,
                    DevicePairingResultStatus.ALREADY_PAIRED,
                ):
                    return {"ok": True, "status": str(res.status)}
                # If device explicitly rejected or timed out, stop retrying lower levels
                if res.status in (
                    DevicePairingResultStatus.CONNECTION_REJECTED,
                    DevicePairingResultStatus.AUTHENTICATION_TIMEOUT,
                    DevicePairingResultStatus.NOT_READY_TO_PAIR,
                ):
                    break
        finally:
            try:
                custom.remove_pairing_requested(token)
            except Exception:
                pass

        msg = PAIRING_STATUS_ZH.get(last_status_val, f"配对失败（状态码：{last_status_val}）")
        return {"ok": False, "status": last_status_val, "error": msg}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


async def connect_device(mac_address: str) -> Dict[str, Any]:
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(None, _set_bt_audio_service_state, mac_address, True)


async def disconnect_device(mac_address: str) -> Dict[str, Any]:
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(None, _set_bt_audio_service_state, mac_address, False)


UNPAIRING_STATUS_ZH = {
    0: "已成功忘记设备",
    1: "该设备未处于已配对状态",
    2: "已有取消配对操作正在进行中",
    3: "当前权限不足，无法移除该蓝牙设备",
    4: "移除蓝牙配对失败，请重试",
}


async def unpair_device(device_id: str, mac_address: str = "") -> Dict[str, Any]:
    if not WINRT_BT_AVAILABLE:
        return {"ok": False, "error": "WinRT Bluetooth unavailable"}
    try:
        if mac_address:
            try:
                await disconnect_device(mac_address)
                await asyncio.sleep(0.4)
            except Exception:
                pass

        info = await DeviceInformation.create_from_id_async(device_id)
        if not info:
            return {"ok": False, "error": "未找到该蓝牙设备"}
        if not info.pairing.is_paired:
            return {"ok": True, "status": "AlreadyUnpaired"}

        res = await info.pairing.unpair_async()
        status_val = int(res.status)
        ok = res.status in (
            DeviceUnpairingResultStatus.UNPAIRED,
            DeviceUnpairingResultStatus.ALREADY_UNPAIRED,
        )
        msg = UNPAIRING_STATUS_ZH.get(status_val, f"取消配对失败（状态码：{status_val}）")
        return {"ok": ok, "status": status_val, "error": None if ok else msg}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
