use crate::state::{resolve_lang, CoreState};
use tauri::image::Image as TauriImage;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::AppHandle;

struct TrayStrings {
    tooltip_default: &'static str,
    no_paired: &'static str,
    click_disconnect: &'static str,
    click_connect: &'static str,
    audio_menu: &'static str,
    no_audio: &'static str,
    open_dash: &'static str,
    open_wiz: &'static str,
    preview_pop: &'static str,
    in_ear: &'static str,
    auto_popup: &'static str,
    quit: &'static str,
    batt_l: &'static str,
    batt_r: &'static str,
    batt_c: &'static str,
}

fn tray_strings(lang: &str) -> TrayStrings {
    match lang {
        "zh" => TrayStrings {
            tooltip_default: "PodMate · AirPods 伴侣",
            no_paired: "未检测到已配对蓝牙音频设备",
            click_disconnect: "点击断开",
            click_connect: "点击连接",
            audio_menu: "切换音频输出",
            no_audio: "无可用音频设备",
            open_dash: "打开控制中心",
            open_wiz: "首次配对向导",
            preview_pop: "预览开盖弹窗",
            in_ear: "入耳检测（自动暂停/恢复）",
            auto_popup: "开盖自动弹出电量卡片",
            quit: "退出 PodMate",
            batt_l: "左",
            batt_r: "右",
            batt_c: "盒",
        },
        "zh-TW" => TrayStrings {
            tooltip_default: "PodMate · AirPods 伴侶",
            no_paired: "未偵測到已配對藍牙音訊裝置",
            click_disconnect: "點擊中斷",
            click_connect: "點擊連線",
            audio_menu: "切換音訊輸出",
            no_audio: "無可用音訊裝置",
            open_dash: "開啟控制中心",
            open_wiz: "首次配對精靈",
            preview_pop: "預覽開蓋彈窗",
            in_ear: "入耳偵測（自動暫停/恢復）",
            auto_popup: "開蓋自動彈出電量卡片",
            quit: "結束 PodMate",
            batt_l: "左",
            batt_r: "右",
            batt_c: "盒",
        },
        "ja" => TrayStrings {
            tooltip_default: "PodMate · AirPods コンパニオン",
            no_paired: "ペアリング済みオーディオ機器なし",
            click_disconnect: "クリックで切断",
            click_connect: "クリックで接続",
            audio_menu: "オーディオ出力を切替",
            no_audio: "利用可能なオーディオ機器なし",
            open_dash: "コントロールセンターを開く",
            open_wiz: "初回ペアリングウィザード",
            preview_pop: "ポップアップをプレビュー",
            in_ear: "自動耳装着検出（自動一時停止/再開）",
            auto_popup: "ケース開時の自動ポップアップ",
            quit: "PodMate を終了",
            batt_l: "左",
            batt_r: "右",
            batt_c: "ケース",
        },
        "ko" => TrayStrings {
            tooltip_default: "PodMate · AirPods 컴패니언",
            no_paired: "페어링된 오디오 기기 없음",
            click_disconnect: "클릭하여 해제",
            click_connect: "클릭하여 연결",
            audio_menu: "오디오 출력 전환",
            no_audio: "사용 가능한 오디오 기기 없음",
            open_dash: "제어 센터 열기",
            open_wiz: "초기 페어링 마법사",
            preview_pop: "팝업 미리보기",
            in_ear: "착용 감지 (자동 일시정지/재생)",
            auto_popup: "케이스 열림 자동 팝업",
            quit: "PodMate 종료",
            batt_l: "좌",
            batt_r: "우",
            batt_c: "케이스",
        },
        "de" => TrayStrings {
            tooltip_default: "PodMate · AirPods Begleiter",
            no_paired: "Keine gekoppelten Audiogeräte",
            click_disconnect: "Klicken zum Trennen",
            click_connect: "Klicken zum Verbinden",
            audio_menu: "Audioausgabe wechseln",
            no_audio: "Keine Audiogeräte verfügbar",
            open_dash: "Kontrollzentrum öffnen",
            open_wiz: "Einrichtungsassistent",
            preview_pop: "Popup-Vorschau",
            in_ear: "Ohrerkennung (Auto-Pause/Fortsetzen)",
            auto_popup: "Auto-Popup beim Öffnen",
            quit: "PodMate beenden",
            batt_l: "L",
            batt_r: "R",
            batt_c: "Case",
        },
        _ => TrayStrings {
            tooltip_default: "PodMate · AirPods Companion",
            no_paired: "No paired audio devices",
            click_disconnect: "Click to Disconnect",
            click_connect: "Click to Connect",
            audio_menu: "Switch Audio Output",
            no_audio: "No audio devices",
            open_dash: "Open Control Center",
            open_wiz: "First-Time Pairing Wizard",
            preview_pop: "Preview Open-Case Popup",
            in_ear: "In-Ear Detection (Auto Pause/Resume)",
            auto_popup: "Open-Case Battery Popup",
            quit: "Quit PodMate",
            batt_l: "L",
            batt_r: "R",
            batt_c: "C",
        },
    }
}

/// Pure-Rust 32x32 RGBA AirPods silhouette icon generator (matches legacy trayIcon.js).
pub fn create_tray_icon(connected: bool) -> TauriImage<'static> {
    let w: usize = 32;
    let h: usize = 32;
    let mut rgba = vec![0u8; w * h * 4];

    let set_pixel = |buf: &mut [u8], x: i32, y: i32, r: u8, g: u8, b: u8, a: u8| {
        if x < 0 || x >= w as i32 || y < 0 || y >= h as i32 {
            return;
        }
        let idx = (y as usize * w + x as usize) * 4;
        buf[idx] = r;
        buf[idx + 1] = g;
        buf[idx + 2] = b;
        buf[idx + 3] = a;
    };

    let fill_circle = |buf: &mut [u8], cx: f32, cy: f32, radius: f32, r: u8, g: u8, b: u8, a: u8| {
        let y0 = (cy - radius - 1.0).floor() as i32;
        let y1 = (cy + radius + 1.0).ceil() as i32;
        let x0 = (cx - radius - 1.0).floor() as i32;
        let x1 = (cx + radius + 1.0).ceil() as i32;
        for y in y0..=y1 {
            for x in x0..=x1 {
                let d = ((x as f32 - cx).powi(2) + (y as f32 - cy).powi(2)).sqrt();
                if d <= radius {
                    set_pixel(buf, x, y, r, g, b, a);
                } else if d <= radius + 0.8 {
                    let alpha = (a as f32 * (1.0 - (d - radius) / 0.8).max(0.0)).round() as u8;
                    set_pixel(buf, x, y, r, g, b, alpha);
                }
            }
        }
    };

    let fill_rect = |buf: &mut [u8], x0: i32, y0: i32, x1: i32, y1: i32, r: u8, g: u8, b: u8, a: u8| {
        for y in y0..=y1 {
            for x in x0..=x1 {
                set_pixel(buf, x, y, r, g, b, a);
            }
        }
    };

    let (cr, cg, cb) = if connected {
        (255u8, 255u8, 255u8)
    } else {
        (220u8, 225u8, 235u8)
    };

    // Left AirPod head + stem + speaker dot
    fill_circle(&mut rgba, 10.0, 11.0, 5.2, cr, cg, cb, 255);
    fill_rect(&mut rgba, 10, 13, 13, 25, cr, cg, cb, 255);
    fill_circle(&mut rgba, 11.5, 25.0, 1.5, cr, cg, cb, 255);
    fill_circle(&mut rgba, 8.5, 11.0, 1.4, 40, 45, 55, 255);

    // Right AirPod head + stem + speaker dot
    fill_circle(&mut rgba, 22.0, 11.0, 5.2, cr, cg, cb, 255);
    fill_rect(&mut rgba, 19, 13, 22, 25, cr, cg, cb, 255);
    fill_circle(&mut rgba, 20.5, 25.0, 1.5, cr, cg, cb, 255);
    fill_circle(&mut rgba, 23.5, 11.0, 1.4, 40, 45, 55, 255);

    // Green status dot when connected
    if connected {
        fill_circle(&mut rgba, 26.0, 26.0, 4.2, 48, 209, 88, 255);
    }

    TauriImage::new_owned(rgba, w as u32, h as u32)
}

fn format_battery_summary(st: &CoreState, s: &TrayStrings) -> Option<String> {
    let has_apple = st.has_connected_apple_device();
    if has_apple {
        if let Some(ble) = &st.latest_ble_state {
            let mut parts = Vec::new();
            if let Some(l) = ble.get("leftBattery").and_then(|v| v.as_u64()) {
                parts.push(format!("{} {l}%", s.batt_l));
            }
            if let Some(r) = ble.get("rightBattery").and_then(|v| v.as_u64()) {
                parts.push(format!("{} {r}%", s.batt_r));
            }
            if ble.get("hasCase").and_then(|v| v.as_bool()).unwrap_or(false) {
                if let Some(c) = ble.get("caseBattery").and_then(|v| v.as_u64()) {
                    parts.push(format!("{} {c}%", s.batt_c));
                }
            }
            let model = ble
                .get("modelName")
                .and_then(|v| v.as_str())
                .unwrap_or("AirPods");
            if !parts.is_empty() {
                return Some(format!("{model} · {}", parts.join("  ")));
            }
            return Some(model.to_string());
        }
    }

    if st.has_connected_audio_device() {
        for d in &st.latest_bt_devices {
            let connected = d.get("connected").and_then(|v| v.as_bool()).unwrap_or(false);
            let is_audio = d.get("isAudioDevice").and_then(|v| v.as_bool()).unwrap_or(false)
                || d.get("isAppleAudio").and_then(|v| v.as_bool()).unwrap_or(false);
            if connected && is_audio {
                let name = d.get("name").and_then(|v| v.as_str()).unwrap_or("Audio");
                if let Some(b) = d.get("batteryLevel").and_then(|v| v.as_u64()) {
                    return Some(format!("{name} · {b}%"));
                }
                return Some(name.to_string());
            }
        }
    }
    None
}

pub fn build_tray_menu(app: &AppHandle, st: &CoreState) -> tauri::Result<Menu<tauri::Wry>> {
    let lang = resolve_lang(&st.settings.language);
    let s = tray_strings(lang);
    let menu = Menu::new(app)?;

    if let Some(batt_line) = format_battery_summary(st, &s) {
        let info_item = MenuItem::with_id(app, "info_batt", &batt_line, false, None::<&str>)?;
        menu.append(&info_item)?;
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }

    let audio_bt: Vec<&serde_json::Value> = st
        .latest_bt_devices
        .iter()
        .filter(|d| {
            d.get("isApple").and_then(|v| v.as_bool()).unwrap_or(false)
                || d.get("isAudioDevice").and_then(|v| v.as_bool()).unwrap_or(false)
                || d.get("isAppleAudio").and_then(|v| v.as_bool()).unwrap_or(false)
        })
        .collect();

    if audio_bt.is_empty() {
        let empty = MenuItem::with_id(app, "bt_empty", s.no_paired, false, None::<&str>)?;
        menu.append(&empty)?;
    } else {
        for dev in audio_bt {
            let name = dev.get("name").and_then(|v| v.as_str()).unwrap_or("Bluetooth");
            let addr = dev.get("address").and_then(|v| v.as_str()).unwrap_or("");
            let connected = dev.get("connected").and_then(|v| v.as_bool()).unwrap_or(false);
            let label = if connected {
                format!("●  {name} ({})", s.click_disconnect)
            } else {
                format!("○  {name} ({})", s.click_connect)
            };
            let id = if connected {
                format!("bt_disc::{addr}")
            } else {
                format!("bt_conn::{addr}")
            };
            let item = MenuItem::with_id(app, id, label, true, None::<&str>)?;
            menu.append(&item)?;
        }
    }

    menu.append(&PredefinedMenuItem::separator(app)?)?;

    let audio_submenu = Submenu::new(app, s.audio_menu, true)?;
    if st.latest_audio_devices.is_empty() {
        let none_item = MenuItem::with_id(app, "audio_empty", s.no_audio, false, None::<&str>)?;
        audio_submenu.append(&none_item)?;
    } else {
        for a in &st.latest_audio_devices {
            let id = a.get("id").and_then(|v| v.as_str()).unwrap_or("");
            let name = a.get("name").and_then(|v| v.as_str()).unwrap_or("Audio");
            let is_def = a.get("isDefault").and_then(|v| v.as_bool()).unwrap_or(false);
            let label = format!("{}{name}", if is_def { "✓ " } else { "   " });
            let item = MenuItem::with_id(app, format!("audio_set::{id}"), label, true, None::<&str>)?;
            audio_submenu.append(&item)?;
        }
    }
    menu.append(&audio_submenu)?;

    let open_dash = MenuItem::with_id(app, "open_dash", s.open_dash, true, None::<&str>)?;
    let open_wiz = MenuItem::with_id(app, "open_wiz", s.open_wiz, true, None::<&str>)?;
    let preview_pop = MenuItem::with_id(app, "preview_pop", s.preview_pop, true, None::<&str>)?;
    menu.append(&open_dash)?;
    menu.append(&open_wiz)?;
    menu.append(&preview_pop)?;

    menu.append(&PredefinedMenuItem::separator(app)?)?;

    let chk_in_ear = CheckMenuItem::with_id(
        app,
        "toggle_in_ear",
        s.in_ear,
        true,
        st.settings.in_ear_detection,
        None::<&str>,
    )?;
    let chk_popup = CheckMenuItem::with_id(
        app,
        "toggle_popup",
        s.auto_popup,
        true,
        st.settings.show_popup_on_lid_open,
        None::<&str>,
    )?;
    menu.append(&chk_in_ear)?;
    menu.append(&chk_popup)?;

    menu.append(&PredefinedMenuItem::separator(app)?)?;

    let quit = MenuItem::with_id(app, "quit", s.quit, true, None::<&str>)?;
    menu.append(&quit)?;

    Ok(menu)
}

pub fn refresh_tray(app: &AppHandle, st: &CoreState) {
    let Some(tray) = app.tray_by_id("main-tray") else {
        return;
    };
    let connected = st.has_connected_audio_device();
    let _ = tray.set_icon(Some(create_tray_icon(connected)));

    let lang = resolve_lang(&st.settings.language);
    let s = tray_strings(lang);
    let tooltip = match format_battery_summary(st, &s) {
        Some(line) => format!("PodMate\n{line}"),
        None => s.tooltip_default.to_string(),
    };
    let _ = tray.set_tooltip(Some(tooltip));

    if let Ok(menu) = build_tray_menu(app, st) {
        let _ = tray.set_menu(Some(menu));
    }
}
