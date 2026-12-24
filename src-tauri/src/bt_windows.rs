use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const APPLE_AUDIO_KEYWORDS: &[&str] = &["airpods", "beats", "powerbeats", "solo", "studio"];
const SPEAKER_KEYWORDS: &[&str] = &[
    "speaker", "soundbar", "soundlink", "soundcore", "homepod", "marshall",
    "jbl", "harman", "beosound", "sonos", "boom", "pill", "bose sound",
    "trek", "tdk", "tribit", "megaboom", "wonderboom", "emberton",
    "acton", "stanmore", "woburn", "kilburn", "minirig", "edifier",
    "音箱", "音响", "小爱", "天猫精灵", "小度",
];
const HEADPHONE_KEYWORDS: &[&str] = &[
    "headphone", "headset", "earbud", "earphone", "buds", "pods",
    "wh-", "wf-", "quietcomfort", "momentum", "freebuds", "enco",
    "耳机", "耳麦",
];
const BLUETOOTH_BATTERY_PROP: &str = "{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BtDevice {
    pub id: String,
    pub name: String,
    pub address: String,
    pub connected: bool,
    pub paired: bool,
    pub major_class: u32,
    pub minor_class: u32,
    pub class_label: String,
    pub apple_vendor_id: String,
    pub is_apple: bool,
    pub device_type: String,
    pub battery_level: Option<u8>,
    pub is_audio_device: bool,
    pub is_apple_audio: bool,
}

pub fn format_mac(address_int: u64) -> String {
    format!(
        "{:02X}:{:02X}:{:02X}:{:02X}:{:02X}:{:02X}",
        (address_int >> 40) & 0xFF,
        (address_int >> 32) & 0xFF,
        (address_int >> 24) & 0xFF,
        (address_int >> 16) & 0xFF,
        (address_int >> 8) & 0xFF,
        address_int & 0xFF
    )
}

pub fn parse_mac(mac_str: &str) -> u64 {
    let cleaned: String = mac_str
        .chars()
        .filter(|c| c.is_ascii_hexdigit())
        .collect();
    if cleaned.is_empty() {
        return 0;
    }
    u64::from_str_radix(&cleaned, 16).unwrap_or(0)
}

fn is_apple_audio_name(name: &str) -> bool {
    let low = name.to_lowercase();
    APPLE_AUDIO_KEYWORDS.iter().any(|k| low.contains(k))
}

fn classify_device_type(name: &str, is_apple: bool, is_audio_cod: bool, minor_cls: u32) -> &'static str {
    if is_apple {
        return "airpods";
    }
    let low = name.to_lowercase();
    if SPEAKER_KEYWORDS.iter().any(|k| low.contains(k)) {
        return "speaker";
    }
    if HEADPHONE_KEYWORDS.iter().any(|k| low.contains(k)) {
        return "headphones";
    }
    if is_audio_cod {
        if matches!(minor_cls, 5 | 7 | 8 | 10) {
            return "speaker";
        }
        return "headphones";
    }
    "other"
}

fn pairing_status_zh(code: i32) -> String {
    match code {
        0 => "配对成功".into(),
        1 => "设备未处于配对模式（请确保耳机白灯闪烁）".into(),
        2 => "未完成配对".into(),
        3 => "设备已配对".into(),
        4 => "耳机拒绝了连接请求（请长按/双击重新进入白灯闪烁状态）".into(),
        5 => "已达到最大蓝牙连接数".into(),
        6 => "本机蓝牙硬件异常".into(),
        7 => "配对超时，请保持耳机盒盖开启并重试".into(),
        8 => "不允许进行身份验证".into(),
        9 => "配对验证失败，请重置耳机配对模式后重试".into(),
        10 => "未检测到支持的蓝牙配置文件".into(),
        11 => "无法满足加密保护级别".into(),
        12 => "蓝牙配对权限被拒绝".into(),
        14 => "配对已取消".into(),
        15 => "已有配对操作正在进行中，请稍候".into(),
        16 => "缺少配对处理程序".into(),
        17 => "配对请求被拒绝".into(),
        19 => "Windows 蓝牙配对失败，请确认耳机白灯持续闪烁后重试".into(),
        _ => format!("配对失败（状态码：{code}）"),
    }
}

fn unpairing_status_zh(code: i32) -> String {
    match code {
        0 => "已成功忘记设备".into(),
        1 => "该设备未处于已配对状态".into(),
        2 => "已有取消配对操作正在进行中".into(),
        3 => "当前权限不足，无法移除该蓝牙设备".into(),
        4 => "移除蓝牙配对失败，请重试".into(),
        _ => format!("取消配对失败（状态码：{code}）"),
    }
}

#[cfg(windows)]
mod win_impl {
    use super::*;
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex};
    use std::time::Duration;
    use windows::core::{BOOL, GUID, HSTRING, Interface, PCSTR, PCWSTR, PWSTR};
    use windows::Devices::Bluetooth::{BluetoothConnectionStatus, BluetoothDevice};
    use windows::Devices::Enumeration::{
        DeviceInformation, DeviceInformationKind, DeviceInformationUpdate, DevicePairingKinds,
        DevicePairingProtectionLevel, DevicePairingRequestedEventArgs, DevicePairingResultStatus,
        DeviceUnpairingResultStatus, DeviceWatcher,
    };
    use windows::Foundation::{IPropertyValue, PropertyType, TypedEventHandler};
    use windows::Win32::Foundation::{FreeLibrary, ERROR_SUCCESS, HANDLE, SYSTEMTIME};
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ,
    };
    use windows_collections::IIterable;

    #[repr(C)]
    struct BluetoothDeviceInfo {
        dw_size: u32,
        address: u64,
        ul_class_of_device: u32,
        f_connected: BOOL,
        f_remembered: BOOL,
        f_authenticated: BOOL,
        st_last_seen: SYSTEMTIME,
        st_last_used: SYSTEMTIME,
        sz_name: [u16; 248],
    }

    type FnBluetoothSetServiceState = unsafe extern "system" fn(
        h_radio: HANDLE,
        pbtdi: *const BluetoothDeviceInfo,
        p_guid_service: *const GUID,
        dw_service_flags: u32,
    ) -> u32;

    const AUDIO_SINK_UUID: GUID = GUID::from_u128(0x0000110B_0000_1000_8000_00805F9B34FB);
    const HANDSFREE_UUID: GUID = GUID::from_u128(0x0000111E_0000_1000_8000_00805F9B34FB);
    const BLUETOOTH_SERVICE_DISABLE: u32 = 0x00;
    const BLUETOOTH_SERVICE_ENABLE: u32 = 0x01;

    fn ensure_com_mta() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
    }

    fn enum_subkeys(parent: HKEY) -> Vec<String> {
        let mut keys = Vec::new();
        let mut idx = 0u32;
        let mut buf = [0u16; 260];
        loop {
            let mut len = buf.len() as u32;
            let rc = unsafe {
                RegEnumKeyExW(
                    parent,
                    idx,
                    Some(PWSTR(buf.as_mut_ptr())),
                    &mut len,
                    None,
                    None,
                    None,
                    None,
                )
            };
            if rc != ERROR_SUCCESS {
                break;
            }
            keys.push(String::from_utf16_lossy(&buf[..len as usize]));
            idx += 1;
        }
        keys
    }

    pub fn is_apple_vid_in_registry(mac_str: &str) -> bool {
        let mac_hex: String = mac_str
            .chars()
            .filter(|c| c.is_ascii_hexdigit())
            .collect::<String>()
            .to_uppercase();
        if mac_hex.len() != 12 {
            return false;
        }
        let root_path = HSTRING::from(r"SYSTEM\CurrentControlSet\Enum\BTHENUM");
        let mut root_key = HKEY::default();
        let rc = unsafe {
            RegOpenKeyExW(
                HKEY_LOCAL_MACHINE,
                PCWSTR(root_path.as_ptr()),
                Some(0),
                KEY_READ,
                &mut root_key,
            )
        };
        if rc != ERROR_SUCCESS {
            return false;
        }

        let mut found = false;
        for sub_name in enum_subkeys(root_key) {
            let upper_sub = sub_name.to_uppercase();
            if upper_sub.contains("VID&0001004C") || upper_sub.contains("VID&0002004C") {
                let sub_h = HSTRING::from(&sub_name);
                let mut dev_key = HKEY::default();
                let rc2 = unsafe {
                    RegOpenKeyExW(
                        root_key,
                        PCWSTR(sub_h.as_ptr()),
                        Some(0),
                        KEY_READ,
                        &mut dev_key,
                    )
                };
                if rc2 == ERROR_SUCCESS {
                    for inst in enum_subkeys(dev_key) {
                        if inst.to_uppercase().contains(&mac_hex) {
                            found = true;
                            break;
                        }
                    }
                    unsafe {
                        let _ = RegCloseKey(dev_key);
                    }
                }
                if found {
                    break;
                }
            }
        }
        unsafe {
            let _ = RegCloseKey(root_key);
        }
        found
    }

    fn prop_to_string(obj: &windows::core::IInspectable) -> Option<String> {
        let pv = obj.cast::<IPropertyValue>().ok()?;
        match pv.Type().ok()? {
            PropertyType::String => pv.GetString().ok().map(|h| h.to_string()),
            PropertyType::Guid => pv.GetGuid().ok().map(|g| format!("{g:?}")),
            _ => None,
        }
    }

    fn prop_to_u8(obj: &windows::core::IInspectable) -> Option<u8> {
        let pv = obj.cast::<IPropertyValue>().ok()?;
        match pv.Type().ok()? {
            PropertyType::UInt8 => pv.GetUInt8().ok(),
            PropertyType::UInt16 => pv.GetUInt16().ok().and_then(|v| u8::try_from(v).ok()),
            PropertyType::UInt32 => pv.GetUInt32().ok().and_then(|v| u8::try_from(v).ok()),
            PropertyType::Int32 => pv.GetInt32().ok().and_then(|v| u8::try_from(v).ok()),
            _ => None,
        }
    }

    fn prop_to_bool(obj: &windows::core::IInspectable) -> Option<bool> {
        let pv = obj.cast::<IPropertyValue>().ok()?;
        if pv.Type().ok()? == PropertyType::Boolean {
            pv.GetBoolean().ok()
        } else {
            None
        }
    }

    fn get_pnp_battery_level(info: &DeviceInformation) -> Option<u8> {
        let props = info.Properties().ok()?;
        let cid_key = HSTRING::from("System.Devices.ContainerId");
        if !props.HasKey(&cid_key).unwrap_or(false) {
            return None;
        }
        let cid_val = props.Lookup(&cid_key).ok()?;
        let cid_raw = prop_to_string(&cid_val)?;
        let cid_clean = cid_raw.trim_matches(|c| c == '{' || c == '}');
        if cid_clean.is_empty() {
            return None;
        }

        let aqs = HSTRING::from(format!(r#"System.Devices.ContainerId:="{{{cid_clean}}}""#));
        let req_props: IIterable<HSTRING> = vec![HSTRING::from(BLUETOOTH_BATTERY_PROP)].into();
        let devs = DeviceInformation::FindAllAsyncWithKindAqsFilterAndAdditionalProperties(
            &aqs,
            &req_props,
            DeviceInformationKind::Device,
        )
        .ok()?
        .get()
        .ok()?;

        let batt_key = HSTRING::from(BLUETOOTH_BATTERY_PROP);
        for i in 0..devs.Size().unwrap_or(0) {
            let Ok(d) = devs.GetAt(i) else { continue };
            let Ok(dprops) = d.Properties() else { continue };
            if dprops.HasKey(&batt_key).unwrap_or(false) {
                if let Ok(val) = dprops.Lookup(&batt_key) {
                    if let Some(pct) = prop_to_u8(&val) {
                        if pct <= 100 {
                            return Some(pct);
                        }
                    }
                }
            }
        }
        None
    }

    pub fn set_bt_audio_service_state(mac_address: &str, enable: bool) -> Value {
        let addr_int = parse_mac(mac_address);
        if addr_int == 0 {
            return json!({ "ok": false, "error": "Invalid Bluetooth MAC address" });
        }

        unsafe {
            let lib_name = HSTRING::from("bthprops.cpl");
            let hmod = match LoadLibraryW(PCWSTR(lib_name.as_ptr())) {
                Ok(m) => m,
                Err(e) => {
                    return json!({ "ok": false, "error": format!("Failed to load bthprops.cpl: {e}") });
                }
            };
            let proc = GetProcAddress(hmod, PCSTR(b"BluetoothSetServiceState\0".as_ptr()));
            let Some(proc_fn) = proc else {
                let _ = FreeLibrary(hmod);
                return json!({ "ok": false, "error": "BluetoothSetServiceState not found" });
            };
            let set_service_state: FnBluetoothSetServiceState = std::mem::transmute(proc_fn);

            let dev_info = BluetoothDeviceInfo {
                dw_size: std::mem::size_of::<BluetoothDeviceInfo>() as u32,
                address: addr_int,
                ul_class_of_device: 0,
                f_connected: BOOL(0),
                f_remembered: BOOL(0),
                f_authenticated: BOOL(0),
                st_last_seen: SYSTEMTIME::default(),
                st_last_used: SYSTEMTIME::default(),
                sz_name: [0u16; 248],
            };

            let flag = if enable {
                BLUETOOTH_SERVICE_ENABLE
            } else {
                BLUETOOTH_SERVICE_DISABLE
            };

            let mut results = Vec::new();
            for (svc_name, guid) in [("A2DP", AUDIO_SINK_UUID), ("HFP", HANDSFREE_UUID)] {
                let mut rc = set_service_state(HANDLE(std::ptr::null_mut()), &dev_info, &guid, flag);
                if enable && rc != 0 {
                    // Reset service state and retry once on stale handle
                    let _ = set_service_state(
                        HANDLE(std::ptr::null_mut()),
                        &dev_info,
                        &guid,
                        BLUETOOTH_SERVICE_DISABLE,
                    );
                    rc = set_service_state(
                        HANDLE(std::ptr::null_mut()),
                        &dev_info,
                        &guid,
                        BLUETOOTH_SERVICE_ENABLE,
                    );
                }
                results.push((svc_name, rc));
            }

            let _ = FreeLibrary(hmod);

            let ok = results.iter().any(|(_, rc)| *rc == 0);
            let results_json: Vec<Value> = results
                .iter()
                .map(|(s, c)| json!({ "service": s, "code": c }))
                .collect();
            json!({
                "ok": ok,
                "results": results_json,
                "error": if ok { Value::Null } else { json!(format!("蓝牙音频服务连接失败（错误码：{results:?}）")) }
            })
        }
    }

    pub fn list_paired_devices() -> Vec<BtDevice> {
        ensure_com_mta();
        let Ok(selector) = BluetoothDevice::GetDeviceSelectorFromPairingState(true) else {
            return Vec::new();
        };
        let Ok(infos) = DeviceInformation::FindAllAsyncAqsFilter(&selector)
            .and_then(|op| op.get())
        else {
            return Vec::new();
        };

        let mut devices = Vec::new();
        let count = infos.Size().unwrap_or(0);
        for i in 0..count {
            let Ok(info) = infos.GetAt(i) else { continue };
            let Ok(id_h) = info.Id() else { continue };
            let Ok(bt_dev) = BluetoothDevice::FromIdAsync(&id_h).and_then(|op| op.get()) else {
                continue;
            };

            let bt_name = bt_dev.Name().map(|s| s.to_string()).unwrap_or_default();
            let info_name = info.Name().map(|s| s.to_string()).unwrap_or_default();
            let name = if !bt_name.is_empty() {
                bt_name
            } else if !info_name.is_empty() {
                info_name
            } else {
                "未知蓝牙设备".to_string()
            };

            let addr_u64 = bt_dev.BluetoothAddress().unwrap_or(0);
            let mac = format_mac(addr_u64);
            let connected = bt_dev
                .ConnectionStatus()
                .map(|s| s == BluetoothConnectionStatus::Connected)
                .unwrap_or(false);

            let (major_cls, minor_cls) = bt_dev
                .ClassOfDevice()
                .map(|cod| {
                    (
                        cod.MajorClass().map(|m| m.0 as u32).unwrap_or(0),
                        cod.MinorClass().map(|m| m.0 as u32).unwrap_or(0),
                    )
                })
                .unwrap_or((0, 0));

            let is_audio_cod = major_cls == 4;
            let apple_vid = is_apple_vid_in_registry(&mac);
            let name_apple = is_apple_audio_name(&name);
            let is_apple = name_apple || apple_vid;
            let device_type = classify_device_type(&name, is_apple, is_audio_cod, minor_cls);
            let battery_level = if connected {
                get_pnp_battery_level(&info)
            } else {
                None
            };

            let class_label = if is_audio_cod {
                let minor_name = match minor_cls {
                    1 => "头戴式耳麦".to_string(),
                    2 => "免提设备".to_string(),
                    5 => "蓝牙音箱".to_string(),
                    6 => "立体声耳机".to_string(),
                    7 => "便携音频".to_string(),
                    8 => "车载音频".to_string(),
                    10 => "Hi-Fi 音频".to_string(),
                    other => format!("类型 {other}"),
                };
                format!("音频 / {minor_name}")
            } else {
                format!("Major {major_cls} / Minor {minor_cls}")
            };

            let apple_vendor_id = if apple_vid {
                "0x004C (Apple Inc.)".to_string()
            } else if name_apple {
                "名称匹配 Apple".to_string()
            } else {
                "标准蓝牙音频".to_string()
            };

            let is_audio_device =
                is_audio_cod || matches!(device_type, "airpods" | "speaker" | "headphones");

            devices.push(BtDevice {
                id: id_h.to_string(),
                name,
                address: mac,
                connected,
                paired: true,
                major_class: major_cls,
                minor_class: minor_cls,
                class_label,
                apple_vendor_id,
                is_apple,
                device_type: device_type.to_string(),
                battery_level,
                is_audio_device,
                is_apple_audio: is_apple || is_audio_cod,
            });
        }

        devices.sort_by(|a, b| {
            (!a.connected)
                .cmp(&(!b.connected))
                .then_with(|| (!a.is_apple).cmp(&(!b.is_apple)))
                .then_with(|| (!a.is_audio_device).cmp(&(!b.is_audio_device)))
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        devices
    }

    pub fn scan_unpaired_devices(timeout_sec: f64) -> Vec<Value> {
        ensure_com_mta();
        let selector = HSTRING::from(
            r#"System.Devices.Aep.ProtocolId:="{e0cbf06c-cd8b-4647-bb8a-263b43f0f974}" AND System.Devices.Aep.IsPaired:=System.StructuredQueryType.Boolean#False"#,
        );
        let req_props: IIterable<HSTRING> = vec![
            HSTRING::from("System.ItemNameDisplay"),
            HSTRING::from("System.Devices.Aep.DeviceAddress"),
            HSTRING::from("System.Devices.Aep.IsConnected"),
            HSTRING::from("System.Devices.Aep.CanPair"),
            HSTRING::from("System.Devices.Aep.Bluetooth.IssueInquiry"),
        ]
        .into();

        #[derive(Clone)]
        struct FoundEntry {
            id: String,
            name: String,
            address: String,
            is_audio_device: bool,
            is_apple_audio: bool,
            can_pair: bool,
        }

        let found: Arc<Mutex<HashMap<String, FoundEntry>>> = Arc::new(Mutex::new(HashMap::new()));

        if let Ok(watcher) = DeviceInformation::CreateWatcherWithKindAqsFilterAndAdditionalProperties(
            &selector,
            &req_props,
            DeviceInformationKind::AssociationEndpoint,
        ) {
            let f_add = found.clone();
            let added_handler =
                TypedEventHandler::<DeviceWatcher, DeviceInformation>::new(move |_w, info| {
                    if let Some(info) = info.as_ref() {
                        let id = info.Id().map(|s| s.to_string()).unwrap_or_default();
                        let name = info
                            .Name()
                            .map(|s| s.to_string().trim().to_string())
                            .unwrap_or_default();
                        let can_pair = info
                            .Pairing()
                            .and_then(|p| p.CanPair())
                            .unwrap_or(false);
                        if !id.is_empty() {
                            if let Ok(mut map) = f_add.lock() {
                                map.insert(
                                    id.clone(),
                                    FoundEntry {
                                        id,
                                        is_apple_audio: is_apple_audio_name(&name),
                                        name,
                                        address: String::new(),
                                        is_audio_device: false,
                                        can_pair,
                                    },
                                );
                            }
                        }
                    }
                    Ok(())
                });

            let f_upd = found.clone();
            let updated_handler =
                TypedEventHandler::<DeviceWatcher, DeviceInformationUpdate>::new(move |_w, upd| {
                    if let Some(upd) = upd.as_ref() {
                        let id = upd.Id().map(|s| s.to_string()).unwrap_or_default();
                        if let Ok(mut map) = f_upd.lock() {
                            if let Some(entry) = map.get_mut(&id) {
                                if let Ok(props) = upd.Properties() {
                                    let name_k = HSTRING::from("System.ItemNameDisplay");
                                    if props.HasKey(&name_k).unwrap_or(false) {
                                        if let Ok(v) = props.Lookup(&name_k) {
                                            if let Some(new_name) = prop_to_string(&v) {
                                                let trimmed = new_name.trim().to_string();
                                                if !trimmed.is_empty() {
                                                    entry.name = trimmed;
                                                    entry.is_apple_audio =
                                                        is_apple_audio_name(&entry.name);
                                                }
                                            }
                                        }
                                    }
                                    let cp_k = HSTRING::from("System.Devices.Aep.CanPair");
                                    if props.HasKey(&cp_k).unwrap_or(false) {
                                        if let Ok(v) = props.Lookup(&cp_k) {
                                            if let Some(b) = prop_to_bool(&v) {
                                                entry.can_pair = b;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    Ok(())
                });

            let tok_add = watcher.Added(&added_handler).ok();
            let tok_upd = watcher.Updated(&updated_handler).ok();
            let _ = watcher.Start();
            std::thread::sleep(Duration::from_secs_f64(timeout_sec.clamp(2.0, 20.0)));
            let _ = watcher.Stop();
            if let Some(t) = tok_add {
                let _ = watcher.RemoveAdded(t);
            }
            if let Some(t) = tok_upd {
                let _ = watcher.RemoveUpdated(t);
            }
        }

        let snapshot: Vec<FoundEntry> = found
            .lock()
            .map(|m| m.values().cloned().collect())
            .unwrap_or_default();

        let mut resolved = Vec::new();
        for mut entry in snapshot {
            let id_h = HSTRING::from(&entry.id);
            if let Ok(bt_dev) = BluetoothDevice::FromIdAsync(&id_h).and_then(|op| op.get()) {
                if let Ok(bt_name) = bt_dev.Name() {
                    let s = bt_name.to_string().trim().to_string();
                    if !s.is_empty() {
                        entry.name = s;
                    }
                }
                let is_audio_cod = bt_dev
                    .ClassOfDevice()
                    .and_then(|cod| cod.MajorClass())
                    .map(|m| m.0 == 4)
                    .unwrap_or(false);
                if let Ok(addr) = bt_dev.BluetoothAddress() {
                    if addr != 0 {
                        entry.address = format_mac(addr);
                    }
                }
                entry.is_audio_device = is_audio_cod;
                entry.is_apple_audio = is_apple_audio_name(&entry.name) || is_audio_cod;
            }

            if entry.name.is_empty() && entry.is_audio_device && !entry.address.is_empty() {
                entry.name = format!("蓝牙音频设备 ({})", entry.address);
            }
            if !entry.name.is_empty() {
                resolved.push(entry);
            }
        }

        resolved.sort_by(|a, b| {
            (!a.is_apple_audio)
                .cmp(&(!b.is_apple_audio))
                .then_with(|| (!a.is_audio_device).cmp(&(!b.is_audio_device)))
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });

        resolved
            .into_iter()
            .map(|e| {
                json!({
                    "id": e.id,
                    "name": e.name,
                    "address": e.address,
                    "paired": false,
                    "isAudioDevice": e.is_audio_device,
                    "isAppleAudio": e.is_apple_audio,
                    "canPair": e.can_pair,
                })
            })
            .collect()
    }

    pub fn pair_device(device_id: &str) -> Value {
        ensure_com_mta();
        let id_h = HSTRING::from(device_id);
        let Ok(info) = DeviceInformation::CreateFromIdAsync(&id_h).and_then(|op| op.get()) else {
            return json!({ "ok": false, "error": "未找到该蓝牙设备" });
        };
        let Ok(pairing) = info.Pairing() else {
            return json!({ "ok": false, "error": "设备不支持配对接口" });
        };
        if pairing.IsPaired().unwrap_or(false) {
            return json!({ "ok": true, "status": "AlreadyPaired" });
        }
        let Ok(custom) = pairing.Custom() else {
            return json!({ "ok": false, "error": "无法获取自定义配对接口" });
        };

        let kinds = DevicePairingKinds::ConfirmOnly
            | DevicePairingKinds::ConfirmPinMatch
            | DevicePairingKinds::DisplayPin
            | DevicePairingKinds::ProvidePin;

        let handler = TypedEventHandler::<
            windows::Devices::Enumeration::DeviceInformationCustomPairing,
            DevicePairingRequestedEventArgs,
        >::new(move |_sender, args| {
            if let Some(args) = args.as_ref() {
                if args.PairingKind().ok() == Some(DevicePairingKinds::ProvidePin) {
                    let pin = HSTRING::from("0000");
                    let _ = args.AcceptWithPin(&pin);
                } else {
                    let _ = args.Accept();
                }
            }
            Ok(())
        });

        let token = custom.PairingRequested(&handler).ok();
        let mut last_status_val = 19i32;

        let levels = [
            DevicePairingProtectionLevel::Encryption,
            DevicePairingProtectionLevel::Default,
            DevicePairingProtectionLevel::None,
        ];

        for level in levels {
            if let Ok(res) = custom
                .PairWithProtectionLevelAsync(kinds, level)
                .and_then(|op| op.get())
            {
                if let Ok(st) = res.Status() {
                    last_status_val = st.0;
                    if st == DevicePairingResultStatus::Paired
                        || st == DevicePairingResultStatus::AlreadyPaired
                    {
                        if let Some(tok) = token {
                            let _ = custom.RemovePairingRequested(tok);
                        }
                        return json!({ "ok": true, "status": format!("{st:?}") });
                    }
                    if st == DevicePairingResultStatus::ConnectionRejected
                        || st == DevicePairingResultStatus::AuthenticationTimeout
                        || st == DevicePairingResultStatus::NotReadyToPair
                    {
                        break;
                    }
                }
            }
        }

        if let Some(tok) = token {
            let _ = custom.RemovePairingRequested(tok);
        }

        json!({
            "ok": false,
            "status": last_status_val,
            "error": pairing_status_zh(last_status_val),
        })
    }

    pub fn unpair_device(device_id: &str, mac_address: &str) -> Value {
        ensure_com_mta();
        if !mac_address.is_empty() {
            let _ = set_bt_audio_service_state(mac_address, false);
            std::thread::sleep(Duration::from_millis(400));
        }

        let id_h = HSTRING::from(device_id);
        let Ok(info) = DeviceInformation::CreateFromIdAsync(&id_h).and_then(|op| op.get()) else {
            return json!({ "ok": false, "error": "未找到该蓝牙设备" });
        };
        let Ok(pairing) = info.Pairing() else {
            return json!({ "ok": false, "error": "设备不支持配对接口" });
        };
        if !pairing.IsPaired().unwrap_or(false) {
            return json!({ "ok": true, "status": "AlreadyUnpaired" });
        }

        match pairing.UnpairAsync().and_then(|op| op.get()) {
            Ok(res) => {
                let st = res.Status().unwrap_or(DeviceUnpairingResultStatus::Failed);
                let ok = st == DeviceUnpairingResultStatus::Unpaired
                    || st == DeviceUnpairingResultStatus::AlreadyUnpaired;
                json!({
                    "ok": ok,
                    "status": st.0,
                    "error": if ok { Value::Null } else { json!(unpairing_status_zh(st.0)) }
                })
            }
            Err(e) => json!({ "ok": false, "error": e.to_string() }),
        }
    }
}

pub fn list_paired_devices() -> Vec<BtDevice> {
    #[cfg(windows)]
    {
        win_impl::list_paired_devices()
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

pub fn scan_unpaired_devices(timeout_sec: f64) -> Vec<Value> {
    #[cfg(windows)]
    {
        win_impl::scan_unpaired_devices(timeout_sec)
    }
    #[cfg(not(windows))]
    {
        let _ = timeout_sec;
        Vec::new()
    }
}

pub fn pair_device(device_id: &str) -> Value {
    #[cfg(windows)]
    {
        win_impl::pair_device(device_id)
    }
    #[cfg(not(windows))]
    {
        let _ = device_id;
        json!({ "ok": false, "error": "Unsupported platform" })
    }
}

pub fn connect_device(mac_address: &str) -> Value {
    #[cfg(windows)]
    {
        win_impl::set_bt_audio_service_state(mac_address, true)
    }
    #[cfg(not(windows))]
    {
        let _ = mac_address;
        json!({ "ok": false, "error": "Unsupported platform" })
    }
}

pub fn disconnect_device(mac_address: &str) -> Value {
    #[cfg(windows)]
    {
        win_impl::set_bt_audio_service_state(mac_address, false)
    }
    #[cfg(not(windows))]
    {
        let _ = mac_address;
        json!({ "ok": false, "error": "Unsupported platform" })
    }
}

pub fn unpair_device(device_id: &str, mac_address: &str) -> Value {
    #[cfg(windows)]
    {
        win_impl::unpair_device(device_id, mac_address)
    }
    #[cfg(not(windows))]
    {
        let _ = (device_id, mac_address);
        json!({ "ok": false, "error": "Unsupported platform" })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_mac_and_classification() {
        assert_eq!(format_mac(0xBC_B8_63_1D_55_3C), "BC:B8:63:1D:55:3C");
        assert_eq!(parse_mac("BC:B8:63:1D:55:3C"), 0xBC_B8_63_1D_55_3C);
        assert_eq!(classify_device_type("TREK Max", false, true, 5), "speaker");
        assert_eq!(classify_device_type("AirPods Pro", true, true, 6), "airpods");
    }

    #[test]
    fn test_list_paired_bt_devices() {
        let devs = list_paired_devices();
        println!("Paired Bluetooth devices found: {}", devs.len());
    }
}
