use crate::state::now_secs;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

pub const APPLE_COMPANY_ID: u16 = 0x004C;

#[derive(Debug, Clone)]
struct ModelInfo {
    name: String,
    model_type: &'static str,
    has_case: bool,
}

fn lookup_model(model_id: u16) -> Option<ModelInfo> {
    let entry: Option<(&str, &'static str, bool)> = match model_id {
        0x0220 => Some(("AirPods (第 1 代)", "airpods", true)),
        0x0F20 => Some(("AirPods (第 2 代)", "airpods", true)),
        0x1320 => Some(("AirPods (第 3 代)", "airpods3", true)),
        0x1920 => Some(("AirPods 4", "airpods3", true)),
        0x1B20 => Some(("AirPods 4 (主动降噪)", "airpods3", true)),
        0x0E20 => Some(("AirPods Pro", "airpods_pro", true)),
        0x1420 => Some(("AirPods Pro (第 2 代)", "airpods_pro", true)),
        0x2420 => Some(("AirPods Pro (第 2 代 USB-C)", "airpods_pro", true)),
        0x0A20 => Some(("AirPods Max", "airpods_max", false)),
        0x1F20 => Some(("AirPods Max (USB-C)", "airpods_max", false)),
        0x0520 => Some(("BeatsX", "beats", false)),
        0x0620 => Some(("Beats Solo3", "beats", false)),
        0x0B20 => Some(("Powerbeats Pro", "airpods_pro", true)),
        0x0C20 => Some(("Beats Solo Pro", "beats", false)),
        0x1020 => Some(("Beats Flex", "beats", false)),
        0x1120 => Some(("Beats Studio Buds", "airpods_pro", true)),
        0x1220 => Some(("Beats Fit Pro", "airpods_pro", true)),
        0x1620 => Some(("Beats Studio Buds +", "airpods_pro", true)),
        0x1720 => Some(("Beats Studio Pro", "airpods_max", false)),
        _ => None,
    };

    if let Some((name, model_type, has_case)) = entry {
        return Some(ModelInfo {
            name: name.to_string(),
            model_type,
            has_case,
        });
    }

    // Unknown Apple proximity device matching AirPods/Beats family byte
    if (model_id & 0x00FF) == 0x20 {
        return Some(ModelInfo {
            name: format!("Apple 耳机 (0x{model_id:04X})"),
            model_type: "airpods_pro",
            has_case: true,
        });
    }
    None
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AirPodsState {
    pub address: String,
    pub model_id: String,
    pub model_name: String,
    pub model_type: String,
    pub has_case: bool,
    pub rssi: i32,
    pub left_battery: Option<u8>,
    pub right_battery: Option<u8>,
    pub case_battery: Option<u8>,
    pub left_charging: bool,
    pub right_charging: bool,
    pub case_charging: bool,
    pub left_in_ear: bool,
    pub right_in_ear: bool,
    pub case_connected: bool,
    pub case_battery_cached: bool,
    pub lid_open: bool,
    pub lid_counter: u8,
    pub broadcast_side: String,
    pub status_hex: String,
    pub lid_hex: String,
    pub raw_hex: String,
    pub timestamp: f64,
}

fn decode_battery(nibble: u8) -> Option<u8> {
    if nibble == 0x0F || nibble > 10 {
        return None;
    }
    Some((nibble * 10).min(100))
}

fn format_ble_mac(addr: u64) -> String {
    format!(
        "{:02X}:{:02X}:{:02X}:{:02X}:{:02X}:{:02X}",
        (addr >> 40) & 0xFF,
        (addr >> 32) & 0xFF,
        (addr >> 24) & 0xFF,
        (addr >> 16) & 0xFF,
        (addr >> 8) & 0xFF,
        addr & 0xFF
    )
}

fn bytes_to_hex_upper(data: &[u8]) -> String {
    let mut s = String::with_capacity(data.len() * 2);
    for b in data {
        use std::fmt::Write;
        let _ = write!(&mut s, "{b:02X}");
    }
    s
}

/// Parse Apple Proximity Pairing BLE manufacturer payload (company 0x004C, type 0x07, len 0x19).
pub fn parse_apple_proximity_packet(address: &str, rssi: i32, data: &[u8]) -> Option<AirPodsState> {
    if data.len() < 27 || data[0] != 0x07 || data[1] != 0x19 {
        return None;
    }

    let model_id = ((data[3] as u16) << 8) | (data[4] as u16);
    let model_info = lookup_model(model_id)?;

    let status = data[5];
    // Bit 5 (0x20) indicates which side is broadcasting (flip = true when bit 5 is 0)
    let flip = (status & 0x20) == 0;

    let in_ear_nibble = status & 0x0F;
    let left_in_ear = (in_ear_nibble & if flip { 0x02 } else { 0x08 }) != 0;
    let right_in_ear = (in_ear_nibble & if flip { 0x08 } else { 0x02 }) != 0;

    let batt_byte = data[6];
    let high_batt = (batt_byte >> 4) & 0x0F;
    let low_batt = batt_byte & 0x0F;
    let left_raw = if flip { high_batt } else { low_batt };
    let right_raw = if flip { low_batt } else { high_batt };

    let charge_and_case = data[7];
    let charge_nibble = (charge_and_case >> 4) & 0x0F;
    let case_raw = charge_and_case & 0x0F;

    let left_charging = (charge_nibble & if flip { 0x01 } else { 0x02 }) != 0;
    let right_charging = (charge_nibble & if flip { 0x02 } else { 0x01 }) != 0;
    let case_charging = (charge_nibble & 0x04) != 0;

    let left_batt = decode_battery(left_raw);
    let mut right_batt = decode_battery(right_raw);
    let case_batt = if model_info.has_case {
        decode_battery(case_raw)
    } else {
        None
    };
    let case_connected = model_info.has_case && case_batt.is_some();

    let lid_byte = data[8];
    let lid_open = case_connected && ((lid_byte & 0x08) == 0);
    let lid_counter = lid_byte & 0x07;

    // Mirror primary battery for single-unit headphones like AirPods Max
    if !model_info.has_case && left_batt.is_some() && right_batt.is_none() {
        right_batt = left_batt;
    }

    Some(AirPodsState {
        address: address.to_string(),
        model_id: format!("0x{model_id:04X}"),
        model_name: model_info.name,
        model_type: model_info.model_type.to_string(),
        has_case: model_info.has_case,
        rssi,
        left_battery: left_batt,
        right_battery: right_batt,
        case_battery: case_batt,
        left_charging,
        right_charging,
        case_charging: if case_connected { case_charging } else { false },
        left_in_ear,
        right_in_ear,
        case_connected,
        case_battery_cached: false,
        lid_open,
        lid_counter,
        broadcast_side: if flip { "左耳" } else { "右耳" }.to_string(),
        status_hex: format!("0x{status:02X}"),
        lid_hex: format!("0x{lid_byte:02X}"),
        raw_hex: bytes_to_hex_upper(data),
        timestamp: now_secs(),
    })
}

#[derive(Debug, Clone)]
struct ModelTrack {
    last_state: Option<AirPodsState>,
    last_lid_open: Option<bool>,
    last_lid_counter: Option<u8>,
    last_seen: f64,
    last_popup_ts: f64,
    rssi_ema: f64,
    cached_case_batt: Option<u8>,
    cached_case_charging: bool,
}

/// Stateful per-model BLE tracker with office multi-device anti-interference and case battery cache.
pub struct BleTracker {
    pub rssi_threshold: i32,
    pub last_state: Option<AirPodsState>,
    models: HashMap<String, ModelTrack>,
    last_emit_ts: f64,
}

impl BleTracker {
    pub fn new(rssi_threshold: i32) -> Self {
        Self {
            rssi_threshold,
            last_state: None,
            models: HashMap::new(),
            last_emit_ts: 0.0,
        }
    }

    pub fn set_rssi_threshold(&mut self, threshold: i32) {
        self.rssi_threshold = threshold;
    }

    fn pick_closest_model(&self, now: f64) -> Option<String> {
        let mut best_id: Option<String> = None;
        let mut best_rssi = -999.0_f64;
        for (mid, rec) in &self.models {
            if now - rec.last_seen > 8.0 {
                continue;
            }
            if rec.rssi_ema > best_rssi {
                best_rssi = rec.rssi_ema;
                best_id = Some(mid.clone());
            }
        }
        best_id
    }

    /// Process a raw Apple 0x004C payload. Returns `Some((state, lid_just_opened))` when an update should emit.
    pub fn process_packet(
        &mut self,
        address: &str,
        rssi: i32,
        data: &[u8],
        now: f64,
    ) -> Option<(AirPodsState, bool)> {
        if rssi < self.rssi_threshold {
            return None;
        }
        let mut state = parse_apple_proximity_packet(address, rssi, data)?;
        state.timestamp = now;

        let mid = state.model_id.clone();
        let silence_gap = {
            let rec = self.models.entry(mid.clone()).or_insert_with(|| ModelTrack {
                last_state: None,
                last_lid_open: None,
                last_lid_counter: None,
                last_seen: 0.0,
                last_popup_ts: 0.0,
                rssi_ema: rssi as f64,
                cached_case_batt: None,
                cached_case_charging: false,
            });
            if rec.last_seen > 0.0 {
                rec.rssi_ema = rec.rssi_ema * 0.65 + (rssi as f64) * 0.35;
            }
            if state.has_case {
                if let Some(cb) = state.case_battery {
                    rec.cached_case_batt = Some(cb);
                    rec.cached_case_charging = state.case_charging;
                } else if let Some(cached) = rec.cached_case_batt {
                    state.case_battery = Some(cached);
                    state.case_charging = false;
                    state.case_battery_cached = true;
                }
            }
            let gap = if rec.last_seen > 0.0 {
                now - rec.last_seen
            } else {
                999.0
            };
            rec.last_seen = now;
            gap
        };

        // Pick closest model to prevent distant coworkers' AirPods from hijacking UI/popup
        if let Some(closest_id) = self.pick_closest_model(now) {
            if closest_id != mid {
                if let Some(rec) = self.models.get_mut(&mid) {
                    rec.last_lid_open = Some(state.lid_open);
                    rec.last_lid_counter = Some(state.lid_counter);
                    rec.last_state = Some(state);
                }
                return None;
            }
        }

        let rec = self.models.get_mut(&mid)?;
        let mut lid_just_opened = false;
        if state.lid_open && rssi >= -62 {
            if rec.last_lid_open == Some(false) {
                lid_just_opened = true;
            } else if rec.last_lid_counter.is_some()
                && rec.last_lid_counter != Some(state.lid_counter)
            {
                lid_just_opened = true;
            } else if silence_gap >= 4.0 {
                lid_just_opened = true;
            }
        }

        if lid_just_opened {
            if now - rec.last_popup_ts < 5.0 {
                lid_just_opened = false;
            } else {
                rec.last_popup_ts = now;
            }
        }

        let changed = match &rec.last_state {
            None => true,
            Some(prev) => {
                lid_just_opened
                    || prev.left_battery != state.left_battery
                    || prev.right_battery != state.right_battery
                    || prev.case_battery != state.case_battery
                    || prev.left_charging != state.left_charging
                    || prev.right_charging != state.right_charging
                    || prev.case_charging != state.case_charging
                    || prev.left_in_ear != state.left_in_ear
                    || prev.right_in_ear != state.right_in_ear
                    || prev.lid_open != state.lid_open
            }
        };

        rec.last_lid_open = Some(state.lid_open);
        rec.last_lid_counter = Some(state.lid_counter);
        rec.last_state = Some(state.clone());
        self.last_state = Some(state.clone());

        if changed || (now - self.last_emit_ts >= 1.5) {
            self.last_emit_ts = now;
            Some((state, lid_just_opened))
        } else {
            None
        }
    }
}

pub struct AirPodsBleWatcher {
    tracker: Arc<Mutex<BleTracker>>,
    #[cfg(windows)]
    _watcher: Option<windows::Devices::Bluetooth::Advertisement::BluetoothLEAdvertisementWatcher>,
}

impl AirPodsBleWatcher {
    pub fn start<F>(rssi_threshold: i32, on_update: F) -> Result<Self, String>
    where
        F: Fn(AirPodsState, bool) + Send + Sync + 'static,
    {
        let tracker = Arc::new(Mutex::new(BleTracker::new(rssi_threshold)));
        #[cfg(windows)]
        {
            use windows::Devices::Bluetooth::Advertisement::{
                BluetoothLEAdvertisementReceivedEventArgs, BluetoothLEAdvertisementWatcher,
                BluetoothLEScanningMode,
            };
            use windows::Foundation::TypedEventHandler;
            use windows::Storage::Streams::DataReader;

            let watcher =
                BluetoothLEAdvertisementWatcher::new().map_err(|e| format!("BLE watcher init: {e}"))?;
            let _ = watcher.SetScanningMode(BluetoothLEScanningMode::Active);

            let tracker_cb = tracker.clone();
            let cb = Arc::new(on_update);

            let handler = TypedEventHandler::<
                BluetoothLEAdvertisementWatcher,
                BluetoothLEAdvertisementReceivedEventArgs,
            >::new(move |_sender, args| {
                let Some(args) = args.as_ref() else {
                    return Ok(());
                };
                let Ok(adv) = args.Advertisement() else {
                    return Ok(());
                };
                let Ok(mdata_list) = adv.ManufacturerData() else {
                    return Ok(());
                };
                let count = mdata_list.Size().unwrap_or(0);
                if count == 0 {
                    return Ok(());
                }

                let rssi = args.RawSignalStrengthInDBm().unwrap_or(-100) as i32;
                let addr_num = args.BluetoothAddress().unwrap_or(0);
                let address = format_ble_mac(addr_num);

                for i in 0..count {
                    let Ok(md) = mdata_list.GetAt(i) else {
                        continue;
                    };
                    if md.CompanyId().unwrap_or(0) != APPLE_COMPANY_ID {
                        continue;
                    }
                    let Ok(buf) = md.Data() else {
                        continue;
                    };
                    let len = buf.Length().unwrap_or(0) as usize;
                    if len < 27 {
                        continue;
                    }
                    let Ok(reader) = DataReader::FromBuffer(&buf) else {
                        continue;
                    };
                    let mut raw = vec![0u8; len];
                    if reader.ReadBytes(&mut raw).is_err() {
                        continue;
                    }

                    let emitted = {
                        if let Ok(mut tr) = tracker_cb.lock() {
                            tr.process_packet(&address, rssi, &raw, now_secs())
                        } else {
                            None
                        }
                    };
                    if let Some((st, lid_opened)) = emitted {
                        cb(st, lid_opened);
                    }
                }
                Ok(())
            });

            watcher
                .Received(&handler)
                .map_err(|e| format!("BLE attach handler: {e}"))?;
            watcher
                .Start()
                .map_err(|e| format!("BLE watcher start: {e}"))?;

            Ok(Self {
                tracker,
                _watcher: Some(watcher),
            })
        }

        #[cfg(not(windows))]
        {
            let _ = on_update;
            Ok(Self { tracker })
        }
    }

    pub fn set_rssi_threshold(&self, threshold: i32) {
        if let Ok(mut tr) = self.tracker.lock() {
            tr.set_rssi_threshold(threshold);
        }
    }

    pub fn last_state(&self) -> Option<AirPodsState> {
        self.tracker.lock().ok().and_then(|tr| tr.last_state.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_airpods_pro_2_packet() {
        // Synthetic 27-byte Apple Proximity Pairing packet: AirPods Pro 2 USB-C (0x2420)
        // status=0x75 (bit5=1 -> flip=false; in_ear_nibble=0x5 -> right=false, left=false)
        // batt=0x98 (high=9 right=90%, low=8 left=80%)
        // charge_and_case=0x47 (charge=0x4 case charging, case_raw=7 -> 70%)
        // lid=0x01 (bit3=0 -> lid_open=true, counter=1)
        let mut pkt = [0u8; 27];
        pkt[0] = 0x07;
        pkt[1] = 0x19;
        pkt[2] = 0x01;
        pkt[3] = 0x24;
        pkt[4] = 0x20;
        pkt[5] = 0x75;
        pkt[6] = 0x98;
        pkt[7] = 0x47;
        pkt[8] = 0x01;

        let st = parse_apple_proximity_packet("AA:BB:CC:DD:EE:FF", -48, &pkt).expect("valid packet");
        assert_eq!(st.model_id, "0x2420");
        assert_eq!(st.model_type, "airpods_pro");
        assert_eq!(st.left_battery, Some(80));
        assert_eq!(st.right_battery, Some(90));
        assert_eq!(st.case_battery, Some(70));
        assert!(st.case_charging);
        assert!(st.lid_open);
        assert_eq!(st.lid_counter, 1);
    }

    #[test]
    fn test_office_anti_interference_and_case_cache() {
        let mut tracker = BleTracker::new(-82);

        // User's AirPods Pro 2 close to PC (-45 dBm), lid open, case 80%
        let mut own = [0u8; 27];
        own[0] = 0x07;
        own[1] = 0x19;
        own[3] = 0x24;
        own[4] = 0x20;
        own[5] = 0x00; // flip=true
        own[6] = 0x99;
        own[7] = 0x48; // case 80%, charging
        own[8] = 0x01; // lid open

        let (st1, lid1) = tracker.process_packet("11:11:11:11:11:11", -45, &own, 100.0).unwrap();
        assert!(lid1);
        assert_eq!(st1.case_battery, Some(80));
        assert!(!st1.case_battery_cached);

        // Coworker's AirPods 4 further away (-74 dBm) must be filtered out
        let mut coworker = own;
        coworker[3] = 0x19;
        coworker[4] = 0x20;
        assert!(tracker
            .process_packet("22:22:22:22:22:22", -74, &coworker, 101.0)
            .is_none());

        // User takes buds out and closes case -> case nibble becomes 0x0F (unavailable) -> uses cache!
        own[7] = 0x0F;
        own[8] = 0x08;
        let (st2, lid2) = tracker.process_packet("11:11:11:11:11:11", -46, &own, 102.0).unwrap();
        assert!(!lid2);
        assert_eq!(st2.case_battery, Some(80));
        assert!(st2.case_battery_cached);
    }
}
