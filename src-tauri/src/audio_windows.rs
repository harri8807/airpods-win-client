use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioOutputDevice {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    pub is_apple_audio: bool,
}

#[cfg(windows)]
mod win_impl {
    use super::AudioOutputDevice;
    use serde_json::{json, Value};
    use std::ffi::c_void;
    use windows::core::{interface, GUID, HRESULT, HSTRING, IUnknown, IUnknown_Vtbl, PCWSTR};
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::StructuredStorage::PropVariantClear;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED,
        STGM_READ,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        keybd_event, KEYEVENTF_KEYUP, VK_MEDIA_PLAY_PAUSE,
    };

    const CLSID_POLICY_CONFIG_CLIENT: GUID =
        GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

    /// Undocumented Windows COM IPolicyConfig interface for switching default audio output device.
    #[interface("f8679f50-850a-41cf-9c72-430f290290c8")]
    unsafe trait IPolicyConfig: IUnknown {
        fn get_mix_format(&self, device_name: PCWSTR, pp_format: *mut *mut c_void) -> HRESULT;
        fn get_device_format(
            &self,
            device_name: PCWSTR,
            default_flag: i32,
            pp_format: *mut *mut c_void,
        ) -> HRESULT;
        fn reset_device_format(&self, device_name: PCWSTR) -> HRESULT;
        fn set_device_format(
            &self,
            device_name: PCWSTR,
            endpoint_format: *mut c_void,
            mix_format: *mut c_void,
        ) -> HRESULT;
        fn get_processing_period(
            &self,
            device_name: PCWSTR,
            default_flag: i32,
            default_period: *mut i64,
            min_period: *mut i64,
        ) -> HRESULT;
        fn set_processing_period(&self, device_name: PCWSTR, period: *mut i64) -> HRESULT;
        fn get_share_mode(&self, device_name: PCWSTR, mode: *mut c_void) -> HRESULT;
        fn set_share_mode(&self, device_name: PCWSTR, mode: *mut c_void) -> HRESULT;
        fn get_property_value(
            &self,
            device_name: PCWSTR,
            key: *const c_void,
            pv: *mut c_void,
        ) -> HRESULT;
        fn set_property_value(
            &self,
            device_name: PCWSTR,
            key: *const c_void,
            pv: *const c_void,
        ) -> HRESULT;
        fn set_default_endpoint(&self, device_id: PCWSTR, role: i32) -> HRESULT;
        fn set_endpoint_visibility(&self, device_id: PCWSTR, visible: i32) -> HRESULT;
    }

    fn ensure_com_mta() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
    }

    unsafe fn get_device_id(dev: &IMMDevice) -> Option<String> {
        let pwstr = dev.GetId().ok()?;
        let s = pwstr.to_string().ok();
        CoTaskMemFree(Some(pwstr.0 as *const c_void));
        s
    }

    unsafe fn get_device_friendly_name(dev: &IMMDevice) -> String {
        let Ok(store) = dev.OpenPropertyStore(STGM_READ) else {
            return "未知音频设备".to_string();
        };
        let Ok(mut pv) = store.GetValue(&PKEY_Device_FriendlyName) else {
            return "未知音频设备".to_string();
        };
        let name = pv.to_string();
        let _ = PropVariantClear(&mut pv);
        if name.trim().is_empty() {
            "未知音频设备".to_string()
        } else {
            name
        }
    }

    pub fn list_audio_outputs(extra_apple_names: &[String]) -> Vec<AudioOutputDevice> {
        ensure_com_mta();
        let extra_low: Vec<String> = extra_apple_names
            .iter()
            .filter(|s| !s.is_empty())
            .map(|s| s.to_lowercase())
            .collect();

        unsafe {
            let Ok(enumerator): Result<IMMDeviceEnumerator, _> =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            else {
                return Vec::new();
            };

            let default_id = enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .ok()
                .and_then(|d| get_device_id(&d));

            let Ok(collection) = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) else {
                return Vec::new();
            };
            let count = collection.GetCount().unwrap_or(0);
            let mut outputs = Vec::with_capacity(count as usize);

            for i in 0..count {
                let Ok(dev) = collection.Item(i) else {
                    continue;
                };
                let Some(id) = get_device_id(&dev) else {
                    continue;
                };
                if !id.starts_with("{0.0.0.") {
                    continue;
                }
                let name = get_device_friendly_name(&dev);
                let low = name.to_lowercase();
                let is_apple_audio = ["airpods", "beats", "powerbeats"]
                    .iter()
                    .any(|k| low.contains(k))
                    || extra_low.iter().any(|n| low.contains(n));

                outputs.push(AudioOutputDevice {
                    is_default: default_id.as_deref() == Some(id.as_str()),
                    id,
                    name,
                    is_apple_audio,
                });
            }

            outputs.sort_by(|a, b| {
                (!a.is_default)
                    .cmp(&(!b.is_default))
                    .then_with(|| (!a.is_apple_audio).cmp(&(!b.is_apple_audio)))
                    .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            });
            outputs
        }
    }

    pub fn set_default_audio_output(device_id: &str) -> Value {
        ensure_com_mta();
        unsafe {
            let policy: Result<IPolicyConfig, _> =
                CoCreateInstance(&CLSID_POLICY_CONFIG_CLIENT, None, CLSCTX_ALL);
            let Ok(policy) = policy else {
                return json!({ "ok": false, "error": "Failed to instantiate IPolicyConfig" });
            };
            let wide = HSTRING::from(device_id);
            let mut last_hr = HRESULT(0);
            // Console (0), Multimedia (1), Communications (2)
            for role in [0, 1, 2] {
                let hr = policy.set_default_endpoint(PCWSTR(wide.as_ptr()), role);
                if hr.is_err() {
                    last_hr = hr;
                }
            }
            if last_hr.is_err() {
                json!({ "ok": false, "error": format!("SetDefaultEndpoint failed: {last_hr:?}") })
            } else {
                json!({ "ok": true })
            }
        }
    }

    unsafe fn get_default_endpoint_volume() -> Option<IAudioEndpointVolume> {
        ensure_com_mta();
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let dev = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
        dev.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None).ok()
    }

    pub fn get_master_volume() -> Value {
        unsafe {
            let Some(vol) = get_default_endpoint_volume() else {
                return json!({ "ok": false, "level": Value::Null, "muted": false, "error": "No default audio output" });
            };
            let scalar = match vol.GetMasterVolumeLevelScalar() {
                Ok(v) => v,
                Err(e) => {
                    return json!({ "ok": false, "level": Value::Null, "muted": false, "error": e.to_string() })
                }
            };
            let muted = vol.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            let level = (scalar * 100.0).round().clamp(0.0, 100.0) as i32;
            json!({ "ok": true, "level": level, "muted": muted })
        }
    }

    pub fn set_master_volume(level: f64) -> Value {
        unsafe {
            let Some(vol) = get_default_endpoint_volume() else {
                return json!({ "ok": false, "error": "No default audio output" });
            };
            let clamped = level.round().clamp(0.0, 100.0) as i32;
            if let Err(e) = vol.SetMasterVolumeLevelScalar(clamped as f32 / 100.0, std::ptr::null())
            {
                return json!({ "ok": false, "error": e.to_string() });
            }
            if clamped > 0 && vol.GetMute().map(|b| b.as_bool()).unwrap_or(false) {
                let _ = vol.SetMute(false, std::ptr::null());
            }
            let muted = vol.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            json!({ "ok": true, "level": clamped, "muted": muted })
        }
    }

    pub fn set_master_mute(muted: bool) -> Value {
        unsafe {
            let Some(vol) = get_default_endpoint_volume() else {
                return json!({ "ok": false, "error": "No default audio output" });
            };
            if let Err(e) = vol.SetMute(muted, std::ptr::null()) {
                return json!({ "ok": false, "error": e.to_string() });
            }
            let scalar = vol.GetMasterVolumeLevelScalar().unwrap_or(0.5);
            let level = (scalar * 100.0).round().clamp(0.0, 100.0) as i32;
            json!({ "ok": true, "level": level, "muted": muted })
        }
    }

    pub fn send_media_play_pause_key() {
        unsafe {
            keybd_event(VK_MEDIA_PLAY_PAUSE.0 as u8, 0, Default::default(), 0);
            keybd_event(VK_MEDIA_PLAY_PAUSE.0 as u8, 0, KEYEVENTF_KEYUP, 0);
        }
    }

    pub fn gsmtc_pause_if_playing() -> Option<&'static str> {
        use windows::Media::Control::{
            GlobalSystemMediaTransportControlsSessionManager as MediaManager,
            GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
        };
        ensure_com_mta();
        let mgr = MediaManager::RequestAsync().ok()?.get().ok()?;
        let session = mgr.GetCurrentSession().ok()?;
        let info = session.GetPlaybackInfo().ok()?;
        if info.PlaybackStatus().ok()? == PlaybackStatus::Playing {
            let _ = session.TryPauseAsync().ok()?.get();
            Some("paused")
        } else {
            Some("noop_not_playing")
        }
    }

    pub fn gsmtc_resume_if_not_playing() -> Option<&'static str> {
        use windows::Media::Control::{
            GlobalSystemMediaTransportControlsSessionManager as MediaManager,
            GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
        };
        ensure_com_mta();
        let mgr = MediaManager::RequestAsync().ok()?.get().ok()?;
        let session = mgr.GetCurrentSession().ok()?;
        let info = session.GetPlaybackInfo().ok()?;
        if info.PlaybackStatus().ok()? != PlaybackStatus::Playing {
            let _ = session.TryPlayAsync().ok()?.get();
            Some("resumed")
        } else {
            Some("already_playing")
        }
    }
}

pub fn list_audio_outputs(extra_apple_names: &[String]) -> Vec<AudioOutputDevice> {
    #[cfg(windows)]
    {
        win_impl::list_audio_outputs(extra_apple_names)
    }
    #[cfg(not(windows))]
    {
        let _ = extra_apple_names;
        Vec::new()
    }
}

pub fn set_default_audio_output(device_id: &str) -> Value {
    #[cfg(windows)]
    {
        win_impl::set_default_audio_output(device_id)
    }
    #[cfg(not(windows))]
    {
        let _ = device_id;
        json!({ "ok": false, "error": "Unsupported platform" })
    }
}

pub fn get_master_volume() -> Value {
    #[cfg(windows)]
    {
        win_impl::get_master_volume()
    }
    #[cfg(not(windows))]
    {
        json!({ "ok": false, "level": Value::Null, "muted": false })
    }
}

pub fn set_master_volume(level: f64) -> Value {
    #[cfg(windows)]
    {
        win_impl::set_master_volume(level)
    }
    #[cfg(not(windows))]
    {
        let _ = level;
        json!({ "ok": false })
    }
}

pub fn set_master_mute(muted: bool) -> Value {
    #[cfg(windows)]
    {
        win_impl::set_master_mute(muted)
    }
    #[cfg(not(windows))]
    {
        let _ = muted;
        json!({ "ok": false })
    }
}

/// Pauses media when earbuds leave ears and resumes only if we initiated the pause.
pub struct SmartMediaController {
    paused_by_us: AtomicBool,
}

impl SmartMediaController {
    pub fn new() -> Self {
        Self {
            paused_by_us: AtomicBool::new(false),
        }
    }

    pub fn pause_if_playing(&self) -> Value {
        #[cfg(windows)]
        {
            if let Some(action) = win_impl::gsmtc_pause_if_playing() {
                if action == "paused" {
                    self.paused_by_us.store(true, Ordering::SeqCst);
                }
                return json!({ "ok": true, "action": action });
            }
            win_impl::send_media_play_pause_key();
            self.paused_by_us.store(true, Ordering::SeqCst);
            json!({ "ok": true, "action": "paused_key" })
        }
        #[cfg(not(windows))]
        {
            json!({ "ok": false })
        }
    }

    pub fn resume_if_paused_by_us(&self) -> Value {
        if !self.paused_by_us.swap(false, Ordering::SeqCst) {
            return json!({ "ok": true, "action": "noop_not_paused_by_us" });
        }
        #[cfg(windows)]
        {
            if let Some(action) = win_impl::gsmtc_resume_if_not_playing() {
                return json!({ "ok": true, "action": action });
            }
            win_impl::send_media_play_pause_key();
            json!({ "ok": true, "action": "resumed_key" })
        }
        #[cfg(not(windows))]
        {
            json!({ "ok": false })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_audio_outputs_and_volume() {
        let outputs = list_audio_outputs(&[]);
        let vol = get_master_volume();
        println!("Audio outputs: {}, volume: {vol}", outputs.len());
        assert!(vol.get("ok").is_some());
    }
}
