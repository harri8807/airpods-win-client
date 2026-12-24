mod airpods_ble;
mod audio_windows;
mod bt_windows;
mod state;
mod tray;
mod updater;

use airpods_ble::{AirPodsBleWatcher, AirPodsState};
use audio_windows::SmartMediaController;
use serde_json::{json, Value};
use state::{is_msix_package, now_secs, resolve_lang, CoreState};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Size, State,
    WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt as AutostartExt;
use tauri_plugin_opener::OpenerExt;

struct Runtime {
    state: Arc<Mutex<CoreState>>,
    ble_watcher: Arc<Mutex<Option<AirPodsBleWatcher>>>,
}

#[cfg(windows)]
fn query_msix_startup_enabled() -> Option<bool> {
    use windows::core::HSTRING;
    use windows::ApplicationModel::{StartupTask, StartupTaskState};
    let task_id = HSTRING::from("PodMateStartup");
    let task = StartupTask::GetAsync(&task_id).ok()?.get().ok()?;
    let st = task.State().ok()?;
    Some(matches!(
        st,
        StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy
    ))
}

#[cfg(windows)]
fn set_msix_startup_enabled(enable: bool) -> bool {
    use windows::core::HSTRING;
    use windows::ApplicationModel::{StartupTask, StartupTaskState};
    let task_id = HSTRING::from("PodMateStartup");
    let Ok(op) = StartupTask::GetAsync(&task_id) else {
        return false;
    };
    let Ok(task) = op.get() else {
        return false;
    };
    if enable {
        task.RequestEnableAsync()
            .ok()
            .and_then(|o| o.get().ok())
            .map(|s| matches!(s, StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy))
            .unwrap_or(false)
    } else {
        let _ = task.Disable();
        false
    }
}

fn show_or_focus_dashboard(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("dashboard") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn open_or_focus_wizard(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("wizard") {
        let _ = win.unminimize();
        let _ = win.center();
        let _ = win.show();
        let _ = win.set_focus();
        return;
    }
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Ok(win) = WebviewWindowBuilder::new(
            &app_clone,
            "wizard",
            WebviewUrl::App("renderer/wizard.html".into()),
        )
        .title("PodMate - First-Time Pairing Wizard")
        .inner_size(490.0, 600.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .center()
        .build()
        {
            let _ = win.show();
            let _ = win.set_focus();
        }
    });
}

fn ensure_popup_window(app: &AppHandle) -> Option<WebviewWindow> {
    if let Some(win) = app.get_webview_window("popup") {
        return Some(win);
    }
    WebviewWindowBuilder::new(app, "popup", WebviewUrl::App("renderer/popup.html".into()))
        .title("PodMate Popup")
        .inner_size(360.0, 278.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()
        .ok()
}

fn show_popup_with_payload(app: &AppHandle, state: &Arc<Mutex<CoreState>>, payload: Value) {
    let Some(win) = ensure_popup_window(app) else {
        return;
    };
    let width = 360.0;
    let height = 278.0;

    if let Ok(Some(mon)) = win.primary_monitor() {
        let scale = mon.scale_factor();
        let wa = mon.work_area();
        let wa_x = wa.position.x as f64 / scale;
        let wa_y = wa.position.y as f64 / scale;
        let wa_w = wa.size.width as f64 / scale;
        let wa_h = wa.size.height as f64 / scale;
        let x = (wa_x + wa_w - width - 20.0).round();
        let y = (wa_y + wa_h - height - 20.0).round();
        let _ = win.set_size(Size::Logical(LogicalSize::new(width, height)));
        let _ = win.set_position(Position::Logical(LogicalPosition::new(x, y)));
    }

    let (seq, hide_sec) = {
        let mut st = state.lock().unwrap();
        st.popup_seq = st.popup_seq.wrapping_add(1);
        (st.popup_seq, st.settings.popup_auto_hide_sec.max(4))
    };

    let _ = app.emit_to("popup", "popup:data", payload);
    let _ = win.show();

    let app_hide = app.clone();
    let state_hide = state.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(hide_sec)).await;
        let should_hide = state_hide.lock().map(|st| st.popup_seq == seq).unwrap_or(false);
        if should_hide {
            if let Some(w) = app_hide.get_webview_window("popup") {
                let _ = w.hide();
            }
        }
    });
}

fn build_simulated_popup_payload(state: &Arc<Mutex<CoreState>>, opts: Option<Value>) -> Value {
    let model_name = opts
        .as_ref()
        .and_then(|o| o.get("modelName"))
        .and_then(|v| v.as_str())
        .unwrap_or("AirPods Pro (第 2 代 USB-C)");
    let model_type = opts
        .as_ref()
        .and_then(|o| o.get("modelType"))
        .and_then(|v| v.as_str())
        .unwrap_or("airpods_pro");

    let bt_devices = state
        .lock()
        .map(|st| st.latest_bt_devices.clone())
        .unwrap_or_default();

    json!({
        "bleState": {
            "address": "AA:BB:CC:DD:EE:FF",
            "modelId": "0x2420",
            "modelName": model_name,
            "modelType": model_type,
            "hasCase": model_type != "airpods_max",
            "rssi": -46,
            "leftBattery": 92,
            "rightBattery": 95,
            "caseBattery": 80,
            "leftCharging": false,
            "rightCharging": false,
            "caseCharging": true,
            "leftInEar": true,
            "rightInEar": true,
            "caseConnected": true,
            "caseBatteryCached": false,
            "lidOpen": true,
            "lidCounter": 1,
            "broadcastSide": "左耳",
            "statusHex": "0x2A",
            "lidHex": "0x01",
            "rawHex": "07190124202A998001000000000000000000000000000000000000",
            "timestamp": now_secs(),
        },
        "simulated": true,
        "btDevices": bt_devices,
    })
}

async fn refresh_devices_silent(
    app: AppHandle,
    state: Arc<Mutex<CoreState>>,
    ble_watcher: Arc<Mutex<Option<AirPodsBleWatcher>>>,
) -> Value {
    let snapshot = tokio::task::spawn_blocking(move || {
        let bt_devs = bt_windows::list_paired_devices();
        let apple_names: Vec<String> = bt_devs
            .iter()
            .filter(|d| d.is_apple_audio)
            .map(|d| d.name.clone())
            .collect();
        let audio_devs = audio_windows::list_audio_outputs(&apple_names);
        let volume = audio_windows::get_master_volume();
        (bt_devs, audio_devs, volume)
    })
    .await;

    let Ok((bt_devs, audio_devs, volume)) = snapshot else {
        return json!({
            "btDevices": [],
            "audioDevices": [],
            "volume": Value::Null,
            "bleState": Value::Null
        });
    };

    let bt_vals: Vec<Value> = bt_devs
        .into_iter()
        .filter_map(|d| serde_json::to_value(d).ok())
        .collect();
    let audio_vals: Vec<Value> = audio_devs
        .into_iter()
        .filter_map(|d| serde_json::to_value(d).ok())
        .collect();

    let ble_live = ble_watcher
        .lock()
        .ok()
        .and_then(|g| g.as_ref().and_then(|w| w.last_state()))
        .and_then(|s| serde_json::to_value(s).ok());

    let sync_payload = {
        let mut st = state.lock().unwrap();
        st.latest_bt_devices = bt_vals;
        st.latest_audio_devices = audio_vals;
        st.latest_volume = Some(volume.clone());

        if !st.has_connected_apple_device() {
            st.latest_ble_state = None;
            st.prev_any_in_ear = None;
        } else if let Some(b) = ble_live {
            st.latest_ble_state = Some(b);
        }

        tray::refresh_tray(&app, &st);

        json!({
            "btDevices": st.latest_bt_devices,
            "audioDevices": st.latest_audio_devices,
            "volume": st.latest_volume,
            "bleState": st.latest_ble_state,
        })
    };

    let _ = app.emit("app:statusSync", &sync_payload);
    sync_payload
}

fn handle_ble_update(
    app: &AppHandle,
    state: &Arc<Mutex<CoreState>>,
    media: &Arc<SmartMediaController>,
    ble_state: AirPodsState,
    lid_just_opened: bool,
) {
    let Ok(ble_json) = serde_json::to_value(&ble_state) else {
        return;
    };

    let (connected_apple, show_popup_opt, bt_snapshot, in_ear_transition) = {
        let mut st = state.lock().unwrap();
        let connected = st.has_connected_apple_device();
        let mut transition: Option<bool> = None;

        if connected {
            st.latest_ble_state = Some(ble_json.clone());
            tray::refresh_tray(app, &st);

            if st.settings.in_ear_detection {
                let any_in_ear = ble_state.left_in_ear || ble_state.right_in_ear;
                match st.prev_any_in_ear {
                    None => st.prev_any_in_ear = Some(any_in_ear),
                    Some(prev) if prev && !any_in_ear => {
                        st.prev_any_in_ear = Some(false);
                        transition = Some(false);
                    }
                    Some(prev) if !prev && any_in_ear => {
                        st.prev_any_in_ear = Some(true);
                        transition = Some(true);
                    }
                    _ => {}
                }
            }
        }

        (
            connected,
            st.settings.show_popup_on_lid_open,
            st.latest_bt_devices.clone(),
            transition,
        )
    };

    if connected_apple {
        let _ = app.emit(
            "ble:update",
            json!({
                "state": ble_json,
                "lidJustOpened": lid_just_opened,
            }),
        );
    }

    // Trigger GSMTC media pause/resume asynchronously on an MTA worker thread
    if let Some(in_ear_now) = in_ear_transition {
        let app_media = app.clone();
        let media_ctrl = media.clone();
        tauri::async_runtime::spawn(async move {
            let res = tokio::task::spawn_blocking(move || {
                if in_ear_now {
                    media_ctrl.resume_if_paused_by_us()
                } else {
                    media_ctrl.pause_if_playing()
                }
            })
            .await
            .unwrap_or_else(|_| json!({ "ok": false }));
            let _ = app_media.emit(
                "ble:inEarAction",
                json!({ "inEar": in_ear_now, "result": res }),
            );
        });
    }

    // Show open-case popup if connected OR if an AirPods case opens right next to PC (RSSI >= -55)
    if lid_just_opened && show_popup_opt && (connected_apple || ble_state.rssi >= -55) {
        show_popup_with_payload(
            app,
            state,
            json!({
                "bleState": ble_json,
                "simulated": false,
                "btDevices": bt_snapshot,
            }),
        );
    }
}

// ==================== App Commands ====================

#[tauri::command]
fn app_get_settings(rt: State<'_, Runtime>) -> Value {
    rt.state.lock().unwrap().enriched_settings()
}

#[tauri::command]
fn app_save_settings(app: AppHandle, rt: State<'_, Runtime>, patch: Value) -> Value {
    let startup_change = patch.get("launchAtStartup").and_then(|v| v.as_bool());
    let rssi_change = patch
        .get("rssiThreshold")
        .and_then(|v| v.as_i64())
        .map(|v| v as i32);

    if let Some(rssi) = rssi_change {
        if let Ok(guard) = rt.ble_watcher.lock() {
            if let Some(w) = guard.as_ref() {
                w.set_rssi_threshold(rssi);
            }
        }
    }

    let enriched = {
        let mut st = rt.state.lock().unwrap();
        st.apply_settings_patch(&patch);

        if let Some(enable) = startup_change {
            if is_msix_package() {
                #[cfg(windows)]
                {
                    let actual = set_msix_startup_enabled(enable);
                    st.settings.launch_at_startup = actual;
                    st.save_settings();
                }
            } else {
                let mgr = app.autolaunch();
                if enable {
                    let _ = mgr.enable();
                } else {
                    let _ = mgr.disable();
                }
            }
        }

        tray::refresh_tray(&app, &st);
        st.enriched_settings()
    };

    let _ = app.emit("app:settingsChanged", &enriched);
    enriched
}

#[tauri::command]
async fn app_check_update(
    app: AppHandle,
    rt: State<'_, Runtime>,
    repo_override: Option<String>,
) -> Result<Value, String> {
    let (lang, default_repo) = {
        let st = rt.state.lock().unwrap();
        (
            resolve_lang(&st.settings.language),
            st.settings.github_repo.clone(),
        )
    };
    if is_msix_package() {
        return Ok(json!({
            "ok": false,
            "storeManaged": true,
            "error": if lang == "zh" {
                "Microsoft Store 版本由应用商店自动更新"
            } else {
                "Updates are managed by Microsoft Store"
            }
        }));
    }
    let repo = repo_override
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(default_repo);
    let res = updater::check_for_updates(&repo, state::APP_VERSION, lang).await;
    if res.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        rt.state.lock().unwrap().latest_update = Some(res.clone());
        let _ = app.emit("app:updateStatus", &res);
    }
    Ok(res)
}

#[tauri::command]
async fn app_install_update(
    app: AppHandle,
    rt: State<'_, Runtime>,
    update_info: Option<Value>,
) -> Result<Value, String> {
    let (lang, cached_info) = {
        let st = rt.state.lock().unwrap();
        (
            resolve_lang(&st.settings.language),
            st.latest_update.clone(),
        )
    };
    if is_msix_package() {
        return Ok(json!({
            "ok": false,
            "storeManaged": true,
            "error": if lang == "zh" {
                "Microsoft Store 版本由应用商店自动更新"
            } else {
                "Updates are managed by Microsoft Store"
            }
        }));
    }
    let Some(info) = update_info.or(cached_info) else {
        return Ok(json!({
            "ok": false,
            "error": if lang == "zh" { "请先检查更新" } else { "Please check for updates first" }
        }));
    };

    let app_prog = app.clone();
    let res = updater::download_and_install_update(&info, lang, move |progress| {
        let _ = app_prog.emit("app:updateProgress", &progress);
    })
    .await;

    if res.get("ok").and_then(|v| v.as_bool()).unwrap_or(false)
        && res
            .get("shouldQuit")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
    {
        let app_quit = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(600)).await;
            app_quit.exit(0);
        });
    }
    Ok(res)
}

#[tauri::command]
fn app_open_external(app: AppHandle, url: String) {
    if url.starts_with("https://") || url.starts_with("http://") {
        let _ = app.opener().open_url(url, None::<&str>);
    }
}

#[tauri::command]
fn app_open_wizard(app: AppHandle) {
    open_or_focus_wizard(&app);
}

#[tauri::command]
fn app_open_dashboard(app: AppHandle) {
    show_or_focus_dashboard(&app);
}

#[tauri::command]
fn app_close_popup(app: AppHandle, rt: State<'_, Runtime>) {
    if let Ok(mut st) = rt.state.lock() {
        st.popup_seq = st.popup_seq.wrapping_add(1);
    }
    if let Some(win) = app.get_webview_window("popup") {
        let _ = win.hide();
    }
}

#[tauri::command]
fn app_hide_window(window: WebviewWindow) {
    let _ = window.hide();
}

#[tauri::command]
fn app_minimize_window(window: WebviewWindow) {
    let _ = window.minimize();
}

#[tauri::command]
fn app_quit(app: AppHandle) {
    app.exit(0);
}

// ==================== Native Rust Bridge Commands ====================

#[tauri::command]
async fn bridge_get_status(app: AppHandle, rt: State<'_, Runtime>) -> Result<Value, String> {
    let res = refresh_devices_silent(app, rt.state.clone(), rt.ble_watcher.clone()).await;
    Ok(res)
}

#[tauri::command]
async fn bridge_list_bt_devices(app: AppHandle, rt: State<'_, Runtime>) -> Result<Value, String> {
    let devs = tokio::task::spawn_blocking(bt_windows::list_paired_devices)
        .await
        .map_err(|e| e.to_string())?;
    let vals: Vec<Value> = devs
        .into_iter()
        .filter_map(|d| serde_json::to_value(d).ok())
        .collect();
    {
        let mut st = rt.state.lock().unwrap();
        st.latest_bt_devices = vals.clone();
        tray::refresh_tray(&app, &st);
    }
    Ok(json!(vals))
}

#[tauri::command]
async fn bridge_connect_bt(
    app: AppHandle,
    rt: State<'_, Runtime>,
    address: String,
) -> Result<Value, String> {
    let auto_switch = rt.state.lock().unwrap().settings.auto_switch_audio;
    let res = tokio::task::spawn_blocking(move || bt_windows::connect_device(&address))
        .await
        .map_err(|e| e.to_string())?;

    if res.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) && auto_switch {
        tokio::time::sleep(Duration::from_millis(1200)).await;
        let _ = tokio::task::spawn_blocking(|| {
            let outputs = audio_windows::list_audio_outputs(&[]);
            if let Some(apple_out) = outputs.into_iter().find(|d| d.is_apple_audio) {
                audio_windows::set_default_audio_output(&apple_out.id);
            }
        })
        .await;
    }

    let app_bg = app.clone();
    let st_bg = rt.state.clone();
    let ble_bg = rt.ble_watcher.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(800)).await;
        let _ = refresh_devices_silent(app_bg, st_bg, ble_bg).await;
    });

    Ok(res)
}

#[tauri::command]
async fn bridge_disconnect_bt(
    app: AppHandle,
    rt: State<'_, Runtime>,
    address: String,
) -> Result<Value, String> {
    let res = tokio::task::spawn_blocking(move || bt_windows::disconnect_device(&address))
        .await
        .map_err(|e| e.to_string())?;

    let app_bg = app.clone();
    let st_bg = rt.state.clone();
    let ble_bg = rt.ble_watcher.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(900)).await;
        let _ = refresh_devices_silent(app_bg, st_bg, ble_bg).await;
    });

    Ok(res)
}

#[tauri::command]
async fn bridge_unpair_bt(
    app: AppHandle,
    rt: State<'_, Runtime>,
    id: Option<String>,
    address: Option<String>,
) -> Result<Value, String> {
    let dev_id = id.unwrap_or_default();
    let mac = address.unwrap_or_default();
    let res = tokio::task::spawn_blocking(move || bt_windows::unpair_device(&dev_id, &mac))
        .await
        .map_err(|e| e.to_string())?;

    let app_bg = app.clone();
    let st_bg = rt.state.clone();
    let ble_bg = rt.ble_watcher.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(700)).await;
        let _ = refresh_devices_silent(app_bg, st_bg, ble_bg).await;
    });

    Ok(res)
}

#[tauri::command]
async fn bridge_scan_unpaired(timeout: Option<f64>) -> Result<Value, String> {
    let secs = timeout.unwrap_or(6.0);
    let devs = tokio::task::spawn_blocking(move || bt_windows::scan_unpaired_devices(secs))
        .await
        .map_err(|e| e.to_string())?;
    Ok(json!(devs))
}

#[tauri::command]
async fn bridge_pair_bt(
    app: AppHandle,
    rt: State<'_, Runtime>,
    id: String,
) -> Result<Value, String> {
    let auto_switch = rt.state.lock().unwrap().settings.auto_switch_audio;
    let id_clone = id.clone();
    let res = tokio::task::spawn_blocking(move || bt_windows::pair_device(&id_clone))
        .await
        .map_err(|e| e.to_string())?;

    if res.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        let target_id = id.clone();
        let _ = tokio::task::spawn_blocking(move || {
            let paired = bt_windows::list_paired_devices();
            let target = paired
                .iter()
                .find(|d| d.id == target_id)
                .or_else(|| paired.iter().find(|d| d.is_apple_audio));
            if let Some(t) = target {
                if !t.connected {
                    let _ = bt_windows::connect_device(&t.address);
                    std::thread::sleep(Duration::from_millis(1200));
                }
            }
            if auto_switch {
                let outputs = audio_windows::list_audio_outputs(&[]);
                if let Some(apple_out) = outputs.into_iter().find(|d| d.is_apple_audio) {
                    let _ = audio_windows::set_default_audio_output(&apple_out.id);
                }
            }
        })
        .await;
    }

    let _ = refresh_devices_silent(app, rt.state.clone(), rt.ble_watcher.clone()).await;
    Ok(res)
}

#[tauri::command]
async fn bridge_list_audio_devices(app: AppHandle, rt: State<'_, Runtime>) -> Result<Value, String> {
    let apple_names: Vec<String> = rt
        .state
        .lock()
        .unwrap()
        .latest_bt_devices
        .iter()
        .filter(|d| d.get("isAppleAudio").and_then(|v| v.as_bool()).unwrap_or(false))
        .filter_map(|d| d.get("name").and_then(|v| v.as_str()).map(|s| s.to_string()))
        .collect();

    let devs = tokio::task::spawn_blocking(move || audio_windows::list_audio_outputs(&apple_names))
        .await
        .map_err(|e| e.to_string())?;
    let vals: Vec<Value> = devs
        .into_iter()
        .filter_map(|d| serde_json::to_value(d).ok())
        .collect();
    {
        let mut st = rt.state.lock().unwrap();
        st.latest_audio_devices = vals.clone();
        tray::refresh_tray(&app, &st);
    }
    Ok(json!(vals))
}

#[tauri::command]
async fn bridge_set_default_audio(
    app: AppHandle,
    rt: State<'_, Runtime>,
    id: String,
) -> Result<Value, String> {
    let mut res = tokio::task::spawn_blocking(move || audio_windows::set_default_audio_output(&id))
        .await
        .map_err(|e| e.to_string())?;

    if res.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        let vol = tokio::task::spawn_blocking(audio_windows::get_master_volume)
            .await
            .unwrap_or(Value::Null);
        if let Some(obj) = res.as_object_mut() {
            obj.insert("volume".into(), vol);
        }
    }

    let _ = refresh_devices_silent(app, rt.state.clone(), rt.ble_watcher.clone()).await;
    Ok(res)
}

#[tauri::command]
async fn bridge_get_volume() -> Result<Value, String> {
    tokio::task::spawn_blocking(audio_windows::get_master_volume)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn bridge_set_volume(level: f64) -> Result<Value, String> {
    tokio::task::spawn_blocking(move || audio_windows::set_master_volume(level))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn bridge_set_mute(muted: bool) -> Result<Value, String> {
    tokio::task::spawn_blocking(move || audio_windows::set_master_mute(muted))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn bridge_simulate_popup(app: AppHandle, rt: State<'_, Runtime>, opts: Option<Value>) -> Value {
    let payload = build_simulated_popup_payload(&rt.state, opts);
    show_popup_with_payload(&app, &rt.state, payload);
    json!({ "ok": true })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let core_state = Arc::new(Mutex::new(CoreState::load()));
    let ble_watcher_slot: Arc<Mutex<Option<AirPodsBleWatcher>>> = Arc::new(Mutex::new(None));
    let media_ctrl = Arc::new(SmartMediaController::new());

    let core_state_setup = core_state.clone();
    let ble_slot_setup = ble_watcher_slot.clone();

    tauri::Builder::default()
        // Register managed state BEFORE any window from tauri.conf.json is created
        // so early frontend IPC calls (app_get_settings, bridge_get_status) never race.
        .manage(Runtime {
            state: core_state,
            ble_watcher: ble_watcher_slot,
        })
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_or_focus_dashboard(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            let app_handle = app.handle().clone();
            let core_state = core_state_setup;
            let ble_watcher_slot = ble_slot_setup;

            #[cfg(windows)]
            if is_msix_package() {
                if let Some(enabled) = query_msix_startup_enabled() {
                    core_state.lock().unwrap().settings.launch_at_startup = enabled;
                }
            }

            // Start native WinRT BLE watcher for Apple 0x004C Proximity Pairing packets
            let init_rssi = core_state.lock().unwrap().settings.rssi_threshold;
            let app_ble = app_handle.clone();
            let state_ble = core_state.clone();
            let media_ble = media_ctrl.clone();
            match AirPodsBleWatcher::start(init_rssi, move |ble_state, lid_opened| {
                handle_ble_update(&app_ble, &state_ble, &media_ble, ble_state, lid_opened);
            }) {
                Ok(watcher) => {
                    *ble_watcher_slot.lock().unwrap() = Some(watcher);
                    core_state.lock().unwrap().ble_watcher_ok = true;
                }
                Err(err) => {
                    eprintln!("[PodMate BLE] Failed to start BLE watcher: {err}");
                }
            }

            // Build system tray
            let init_menu = {
                let st = core_state.lock().unwrap();
                tray::build_tray_menu(&app_handle, &st)?
            };
            let tray_icon = tray::create_tray_icon(false);
            let state_menu = core_state.clone();
            let ble_menu = ble_watcher_slot.clone();

            TrayIconBuilder::with_id("main-tray")
                .icon(tray_icon)
                .tooltip("PodMate")
                .menu(&init_menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray_handle, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray_handle.app_handle();
                        if let Some(win) = app.get_webview_window("dashboard") {
                            if win.is_visible().unwrap_or(false) {
                                let _ = win.hide();
                            } else {
                                show_or_focus_dashboard(app);
                            }
                        }
                    }
                })
                .on_menu_event(move |app, event| {
                    let id = event.id().as_ref();
                    if let Some(addr) = id.strip_prefix("bt_conn::") {
                        let addr = addr.to_string();
                        let app_c = app.clone();
                        let st_c = state_menu.clone();
                        let ble_c = ble_menu.clone();
                        tauri::async_runtime::spawn(async move {
                            let auto_sw = st_c.lock().unwrap().settings.auto_switch_audio;
                            let res =
                                tokio::task::spawn_blocking(move || bt_windows::connect_device(&addr))
                                    .await;
                            if let Ok(v) = res {
                                if v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false) && auto_sw
                                {
                                    tokio::time::sleep(Duration::from_millis(1200)).await;
                                    let _ = tokio::task::spawn_blocking(|| {
                                        let outputs = audio_windows::list_audio_outputs(&[]);
                                        if let Some(a) = outputs.into_iter().find(|d| d.is_apple_audio)
                                        {
                                            let _ = audio_windows::set_default_audio_output(&a.id);
                                        }
                                    })
                                    .await;
                                }
                            }
                            let _ = refresh_devices_silent(app_c, st_c, ble_c).await;
                        });
                        return;
                    }
                    if let Some(addr) = id.strip_prefix("bt_disc::") {
                        let addr = addr.to_string();
                        let app_c = app.clone();
                        let st_c = state_menu.clone();
                        let ble_c = ble_menu.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = tokio::task::spawn_blocking(move || {
                                bt_windows::disconnect_device(&addr)
                            })
                            .await;
                            tokio::time::sleep(Duration::from_millis(800)).await;
                            let _ = refresh_devices_silent(app_c, st_c, ble_c).await;
                        });
                        return;
                    }
                    if let Some(audio_id) = id.strip_prefix("audio_set::") {
                        let audio_id = audio_id.to_string();
                        let app_c = app.clone();
                        let st_c = state_menu.clone();
                        let ble_c = ble_menu.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = tokio::task::spawn_blocking(move || {
                                audio_windows::set_default_audio_output(&audio_id)
                            })
                            .await;
                            let _ = refresh_devices_silent(app_c, st_c, ble_c).await;
                        });
                        return;
                    }

                    match id {
                        "open_dash" => show_or_focus_dashboard(app),
                        "open_wiz" => open_or_focus_wizard(app),
                        "preview_pop" => {
                            let payload = build_simulated_popup_payload(&state_menu, None);
                            show_popup_with_payload(app, &state_menu, payload);
                        }
                        "toggle_in_ear" => {
                            let enriched = {
                                let mut st = state_menu.lock().unwrap();
                                st.settings.in_ear_detection = !st.settings.in_ear_detection;
                                st.save_settings();
                                tray::refresh_tray(app, &st);
                                st.enriched_settings()
                            };
                            let _ = app.emit("app:settingsChanged", &enriched);
                        }
                        "toggle_popup" => {
                            let enriched = {
                                let mut st = state_menu.lock().unwrap();
                                st.settings.show_popup_on_lid_open =
                                    !st.settings.show_popup_on_lid_open;
                                st.save_settings();
                                tray::refresh_tray(app, &st);
                                st.enriched_settings()
                            };
                            let _ = app.emit("app:settingsChanged", &enriched);
                        }
                        "quit" => app.exit(0),
                        _ => {}
                    }
                })
                .build(app)?;

            // Intercept dashboard & wizard close -> hide to tray
            if let Some(dash) = app.get_webview_window("dashboard") {
                let dash_clone = dash.clone();
                dash.on_window_event(move |ev| {
                    if let WindowEvent::CloseRequested { api, .. } = ev {
                        api.prevent_close();
                        let _ = dash_clone.hide();
                    }
                });
                let _ = dash.show();
            }

            if let Some(wiz) = app.get_webview_window("wizard") {
                let wiz_clone = wiz.clone();
                wiz.on_window_event(move |ev| {
                    if let WindowEvent::CloseRequested { api, .. } = ev {
                        api.prevent_close();
                        let _ = wiz_clone.hide();
                    }
                });
            }

            let _ = ensure_popup_window(&app_handle);

            // Initial hardware sync + 10s background polling loop
            let app_poll = app_handle.clone();
            let st_poll = core_state.clone();
            let ble_poll = ble_watcher_slot.clone();
            tauri::async_runtime::spawn(async move {
                let enriched = st_poll.lock().unwrap().enriched_settings();
                let _ = app_poll.emit("app:settingsChanged", &enriched);
                let _ = refresh_devices_silent(app_poll.clone(), st_poll.clone(), ble_poll.clone())
                    .await;
                let mut interval = tokio::time::interval(Duration::from_secs(10));
                interval.tick().await;
                loop {
                    interval.tick().await;
                    let _ =
                        refresh_devices_silent(app_poll.clone(), st_poll.clone(), ble_poll.clone())
                            .await;
                }
            });

            // Silent auto-check for GitHub updates 8s after launch (disabled in Microsoft Store / MSIX builds)
            let app_upd = app_handle.clone();
            let st_upd = core_state.clone();
            tauri::async_runtime::spawn(async move {
                let (auto_upd, repo, lang) = {
                    let st = st_upd.lock().unwrap();
                    (
                        st.settings.auto_check_update,
                        st.settings.github_repo.clone(),
                        resolve_lang(&st.settings.language),
                    )
                };
                if !is_msix_package() && auto_upd {
                    tokio::time::sleep(Duration::from_secs(8)).await;
                    let res = updater::check_for_updates(&repo, state::APP_VERSION, lang).await;
                    if res.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
                        st_upd.lock().unwrap().latest_update = Some(res.clone());
                        let _ = app_upd.emit("app:updateStatus", &res);
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_get_settings,
            app_save_settings,
            app_check_update,
            app_install_update,
            app_open_external,
            app_open_wizard,
            app_open_dashboard,
            app_close_popup,
            app_hide_window,
            app_minimize_window,
            app_quit,
            bridge_get_status,
            bridge_list_bt_devices,
            bridge_connect_bt,
            bridge_disconnect_bt,
            bridge_unpair_bt,
            bridge_scan_unpaired,
            bridge_pair_bt,
            bridge_list_audio_devices,
            bridge_set_default_audio,
            bridge_get_volume,
            bridge_set_volume,
            bridge_set_mute,
            bridge_simulate_popup,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PodMate");
}
