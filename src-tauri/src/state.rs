use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const AUTHOR_NAME: &str = "o_mesut";
pub const AUTHOR_URL: &str = "https://x.com/o_mesut_";
pub const DEFAULT_GITHUB_REPO: &str = "harri8807/airpods-win-client";

pub fn now_secs() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}

pub fn get_app_data_dir() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    let root = base.join("PodMate");
    let _ = fs::create_dir_all(&root);
    root
}

pub fn is_msix_package() -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::ERROR_INSUFFICIENT_BUFFER;
        use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;
        let mut len: u32 = 0;
        let err = unsafe { GetCurrentPackageFullName(&mut len, None) };
        if err == ERROR_INSUFFICIENT_BUFFER || err.0 == 0 {
            return true;
        }
    }
    std::env::current_exe()
        .ok()
        .and_then(|p| p.to_str().map(|s| s.to_lowercase().contains("\\windowsapps\\")))
        .unwrap_or(false)
}

pub fn detect_system_locale_tag() -> String {
    #[cfg(windows)]
    {
        use windows::Win32::Globalization::{GetUserDefaultLocaleName, GetUserDefaultUILanguage};
        let mut buf = [0u16; 85];
        let len = unsafe { GetUserDefaultLocaleName(&mut buf) };
        if len > 1 {
            let tag = String::from_utf16_lossy(&buf[..(len as usize - 1)]);
            if !tag.trim().is_empty() {
                return tag;
            }
        }
        let lang_id = unsafe { GetUserDefaultUILanguage() };
        let primary = lang_id & 0x03ff;
        let sub = (lang_id >> 10) & 0x3f;
        return match primary {
            0x04 if matches!(sub, 0x01 | 0x03 | 0x05) => "zh-TW".to_string(),
            0x04 => "zh-CN".to_string(),
            0x11 => "ja-JP".to_string(),
            0x12 => "ko-KR".to_string(),
            0x07 => "de-DE".to_string(),
            _ => "en-US".to_string(),
        };
    }
    #[cfg(not(windows))]
    {
        for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
            if let Ok(val) = std::env::var(key) {
                let norm = val.split('.').next().unwrap_or("").replace('_', "-");
                if !norm.is_empty() {
                    return norm;
                }
            }
        }
        "en-US".to_string()
    }
}

pub fn lang_from_locale(locale: &str) -> &'static str {
    let low = locale.to_lowercase();
    if low.starts_with("zh-tw")
        || low.starts_with("zh-hk")
        || low.starts_with("zh-mo")
        || low.contains("hant")
    {
        return "zh-TW";
    }
    if low.starts_with("zh") {
        return "zh";
    }
    if low.starts_with("ja") {
        return "ja";
    }
    if low.starts_with("ko") {
        return "ko";
    }
    if low.starts_with("de") {
        return "de";
    }
    "en"
}

pub fn detect_system_lang() -> &'static str {
    let tag = detect_system_locale_tag();
    lang_from_locale(&tag)
}

pub fn resolve_lang(pref: &str) -> &'static str {
    match pref {
        "zh" => "zh",
        "zh-TW" => "zh-TW",
        "ja" => "ja",
        "ko" => "ko",
        "de" => "de",
        "en" => "en",
        _ => detect_system_lang(),
    }
}

fn default_true() -> bool {
    true
}
fn default_rssi_threshold() -> i32 {
    -82
}
fn default_popup_hide_sec() -> u64 {
    8
}
fn default_theme() -> String {
    "light".to_string()
}
fn default_language() -> String {
    "auto".to_string()
}
fn default_repo() -> String {
    DEFAULT_GITHUB_REPO.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_true")]
    pub in_ear_detection: bool,
    #[serde(default = "default_true")]
    pub auto_switch_audio: bool,
    #[serde(default = "default_true")]
    pub show_popup_on_lid_open: bool,
    #[serde(default = "default_rssi_threshold")]
    pub rssi_threshold: i32,
    #[serde(default)]
    pub launch_at_startup: bool,
    #[serde(default = "default_popup_hide_sec")]
    pub popup_auto_hide_sec: u64,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_true")]
    pub auto_check_update: bool,
    #[serde(default = "default_repo")]
    pub github_repo: String,
    #[serde(default)]
    pub device_type_overrides: HashMap<String, String>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            in_ear_detection: true,
            auto_switch_audio: true,
            show_popup_on_lid_open: true,
            rssi_threshold: default_rssi_threshold(),
            launch_at_startup: false,
            popup_auto_hide_sec: default_popup_hide_sec(),
            theme: default_theme(),
            language: default_language(),
            auto_check_update: true,
            github_repo: default_repo(),
            device_type_overrides: HashMap::new(),
        }
    }
}

pub struct CoreState {
    pub settings: AppSettings,
    pub settings_path: PathBuf,
    pub latest_ble_state: Option<Value>,
    pub latest_bt_devices: Vec<Value>,
    pub latest_audio_devices: Vec<Value>,
    pub latest_volume: Option<Value>,
    pub latest_update: Option<Value>,
    pub popup_seq: u64,
    pub prev_any_in_ear: Option<bool>,
    pub ble_watcher_ok: bool,
}

impl CoreState {
    pub fn load() -> Self {
        let dir = get_app_data_dir();
        let settings_path = dir.join("airpods-win-settings.json");
        let settings = fs::read_to_string(&settings_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<AppSettings>(&raw).ok())
            .unwrap_or_default();

        Self {
            settings,
            settings_path,
            latest_ble_state: None,
            latest_bt_devices: Vec::new(),
            latest_audio_devices: Vec::new(),
            latest_volume: None,
            latest_update: None,
            popup_seq: 0,
            prev_any_in_ear: None,
            ble_watcher_ok: false,
        }
    }

    pub fn save_settings(&self) {
        if let Ok(json_str) = serde_json::to_string_pretty(&self.settings) {
            let _ = fs::write(&self.settings_path, json_str);
        }
    }

    pub fn apply_settings_patch(&mut self, patch: &Value) {
        let Some(obj) = patch.as_object() else {
            return;
        };
        if let Some(v) = obj.get("inEarDetection").and_then(|v| v.as_bool()) {
            self.settings.in_ear_detection = v;
        }
        if let Some(v) = obj.get("autoSwitchAudio").and_then(|v| v.as_bool()) {
            self.settings.auto_switch_audio = v;
        }
        if let Some(v) = obj.get("showPopupOnLidOpen").and_then(|v| v.as_bool()) {
            self.settings.show_popup_on_lid_open = v;
        }
        if let Some(v) = obj.get("rssiThreshold").and_then(|v| v.as_i64()) {
            self.settings.rssi_threshold = v as i32;
        }
        if let Some(v) = obj.get("launchAtStartup").and_then(|v| v.as_bool()) {
            self.settings.launch_at_startup = v;
        }
        if let Some(v) = obj.get("popupAutoHideSec").and_then(|v| v.as_u64()) {
            self.settings.popup_auto_hide_sec = v.max(3);
        }
        if let Some(v) = obj.get("theme").and_then(|v| v.as_str()) {
            if v == "dark" || v == "light" {
                self.settings.theme = v.to_string();
            }
        }
        if let Some(v) = obj.get("language").and_then(|v| v.as_str()) {
            if matches!(v, "auto" | "en" | "zh" | "zh-TW" | "ja" | "ko" | "de") {
                self.settings.language = v.to_string();
            }
        }
        if let Some(v) = obj.get("autoCheckUpdate").and_then(|v| v.as_bool()) {
            self.settings.auto_check_update = v;
        }
        if let Some(v) = obj.get("githubRepo").and_then(|v| v.as_str()) {
            if !v.trim().is_empty() {
                self.settings.github_repo = v.trim().to_string();
            }
        }
        if let Some(map) = obj.get("deviceTypeOverrides").and_then(|v| v.as_object()) {
            let mut next = HashMap::new();
            for (k, val) in map {
                if let Some(s) = val.as_str() {
                    next.insert(k.clone(), s.to_string());
                }
            }
            self.settings.device_type_overrides = next;
        }
        self.save_settings();
    }

    pub fn enriched_settings(&self) -> Value {
        let sys_locale = detect_system_locale_tag();
        let resolved = resolve_lang(&self.settings.language);
        let mut val = serde_json::to_value(&self.settings).unwrap_or_else(|_| json!({}));
        if let Some(obj) = val.as_object_mut() {
            obj.insert("systemLocale".into(), json!(sys_locale));
            obj.insert("resolvedLanguage".into(), json!(resolved));
            obj.insert("appVersion".into(), json!(APP_VERSION));
            obj.insert("author".into(), json!(AUTHOR_NAME));
            obj.insert("authorUrl".into(), json!(AUTHOR_URL));
            obj.insert("latestUpdate".into(), self.latest_update.clone().unwrap_or(Value::Null));
            obj.insert("isStoreBuild".into(), json!(is_msix_package()));
        }
        val
    }

    pub fn has_connected_apple_device(&self) -> bool {
        self.latest_bt_devices.iter().any(|d| {
            let connected = d.get("connected").and_then(|v| v.as_bool()).unwrap_or(false);
            let is_real_apple = match d.get("isApple").and_then(|v| v.as_bool()) {
                Some(b) => b,
                None => d.get("isAppleAudio").and_then(|v| v.as_bool()).unwrap_or(false),
            };
            connected && is_real_apple
        })
    }

    pub fn has_connected_audio_device(&self) -> bool {
        self.latest_bt_devices.iter().any(|d| {
            let connected = d.get("connected").and_then(|v| v.as_bool()).unwrap_or(false);
            let is_audio = d.get("isApple").and_then(|v| v.as_bool()).unwrap_or(false)
                || d.get("isAudioDevice").and_then(|v| v.as_bool()).unwrap_or(false)
                || d.get("isAppleAudio").and_then(|v| v.as_bool()).unwrap_or(false);
            connected && is_audio
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_locale_mapping() {
        assert_eq!(lang_from_locale("zh-CN"), "zh");
        assert_eq!(lang_from_locale("zh-SG"), "zh");
        assert_eq!(lang_from_locale("zh-TW"), "zh-TW");
        assert_eq!(lang_from_locale("zh-HK"), "zh-TW");
        assert_eq!(lang_from_locale("zh-Hant"), "zh-TW");
        assert_eq!(lang_from_locale("ja-JP"), "ja");
        assert_eq!(lang_from_locale("ko-KR"), "ko");
        assert_eq!(lang_from_locale("de-DE"), "de");
        assert_eq!(lang_from_locale("de-AT"), "de");
        assert_eq!(lang_from_locale("fr-FR"), "en");
        assert_eq!(lang_from_locale("en-US"), "en");
    }
}
