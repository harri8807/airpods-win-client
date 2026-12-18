import asyncio
import time
from dataclasses import dataclass, asdict
from typing import Callable, Optional, Dict, Any

try:
    from bleak import BleakScanner
    from bleak.backends.device import BLEDevice
    from bleak.backends.scanner import AdvertisementData
    BLEAK_AVAILABLE = True
except ImportError:
    BLEAK_AVAILABLE = False


APPLE_COMPANY_ID = 0x004C

MODEL_MAP: Dict[int, Dict[str, Any]] = {
    0x0220: {"name": "AirPods (第 1 代)", "type": "airpods", "hasCase": True},
    0x0F20: {"name": "AirPods (第 2 代)", "type": "airpods", "hasCase": True},
    0x1320: {"name": "AirPods (第 3 代)", "type": "airpods3", "hasCase": True},
    0x1920: {"name": "AirPods 4", "type": "airpods3", "hasCase": True},
    0x1B20: {"name": "AirPods 4 (主动降噪)", "type": "airpods3", "hasCase": True},
    0x0E20: {"name": "AirPods Pro", "type": "airpods_pro", "hasCase": True},
    0x1420: {"name": "AirPods Pro (第 2 代)", "type": "airpods_pro", "hasCase": True},
    0x2420: {"name": "AirPods Pro (第 2 代 USB-C)", "type": "airpods_pro", "hasCase": True},
    0x0A20: {"name": "AirPods Max", "type": "airpods_max", "hasCase": False},
    0x1F20: {"name": "AirPods Max (USB-C)", "type": "airpods_max", "hasCase": False},
    0x0520: {"name": "BeatsX", "type": "beats", "hasCase": False},
    0x0620: {"name": "Beats Solo3", "type": "beats", "hasCase": False},
    0x0B20: {"name": "Powerbeats Pro", "type": "airpods_pro", "hasCase": True},
    0x0C20: {"name": "Beats Solo Pro", "type": "beats", "hasCase": False},
    0x1020: {"name": "Beats Flex", "type": "beats", "hasCase": False},
    0x1120: {"name": "Beats Studio Buds", "type": "airpods_pro", "hasCase": True},
    0x1220: {"name": "Beats Fit Pro", "type": "airpods_pro", "hasCase": True},
    0x1620: {"name": "Beats Studio Buds +", "type": "airpods_pro", "hasCase": True},
    0x1720: {"name": "Beats Studio Pro", "type": "airpods_max", "hasCase": False},
}


@dataclass
class AirPodsState:
    address: str
    modelId: str
    modelName: str
    modelType: str
    hasCase: bool
    rssi: int
    leftBattery: Optional[int]
    rightBattery: Optional[int]
    caseBattery: Optional[int]
    leftCharging: bool
    rightCharging: bool
    caseCharging: bool
    leftInEar: bool
    rightInEar: bool
    caseConnected: bool
    caseBatteryCached: bool
    lidOpen: bool
    lidCounter: int
    broadcastSide: str
    statusHex: str
    lidHex: str
    rawHex: str
    timestamp: float

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def _decode_battery(nibble: int) -> Optional[int]:
    if nibble == 0x0F or nibble > 10:
        return None
    return min(100, max(0, nibble * 10))


def parse_apple_proximity_packet(address: str, rssi: int, data: bytes) -> Optional[AirPodsState]:
    """Parse Apple Proximity Pairing BLE manufacturer payload (company 0x004C, type 0x07)."""
    if not data or len(data) < 27:
        return None
    if data[0] != 0x07 or data[1] != 0x19:
        return None

    model_id = (data[3] << 8) | data[4]
    model_info = MODEL_MAP.get(model_id)
    if not model_info:
        # Unknown Apple proximity device; still expose if it's a known AirPods/Beats family pattern
        if (model_id & 0x00FF) != 0x20:
            return None
        model_info = {
            "name": f"Apple 耳机 (0x{model_id:04X})",
            "type": "airpods_pro",
            "hasCase": True,
        }

    status = data[5]
    # Bit 5 (0x20) indicates which side is broadcasting (flip = True when bit 5 is 0)
    flip = (status & 0x20) == 0

    in_ear_nibble = status & 0x0F
    left_in_ear = bool(in_ear_nibble & (0x02 if flip else 0x08))
    right_in_ear = bool(in_ear_nibble & (0x08 if flip else 0x02))

    batt_byte = data[6]
    high_batt = (batt_byte >> 4) & 0x0F
    low_batt = batt_byte & 0x0F
    left_raw = high_batt if flip else low_batt
    right_raw = low_batt if flip else high_batt

    charge_and_case = data[7]
    charge_nibble = (charge_and_case >> 4) & 0x0F
    case_raw = charge_and_case & 0x0F

    left_charging = bool(charge_nibble & (0x01 if flip else 0x02))
    right_charging = bool(charge_nibble & (0x02 if flip else 0x01))
    case_charging = bool(charge_nibble & 0x04)

    left_batt = _decode_battery(left_raw)
    right_batt = _decode_battery(right_raw)
    case_batt = _decode_battery(case_raw) if model_info["hasCase"] else None
    case_connected = bool(model_info["hasCase"] and case_batt is not None)

    # Lid open bit is only valid while at least one AirPod is communicating with the charging case
    lid_byte = data[8]
    lid_open = bool(case_connected and ((lid_byte & 0x08) == 0))
    lid_counter = lid_byte & 0x07

    # For single-unit headphones like AirPods Max, mirror primary battery if needed
    if not model_info["hasCase"] and left_batt is not None and right_batt is None:
        right_batt = left_batt

    return AirPodsState(
        address=address,
        modelId=f"0x{model_id:04X}",
        modelName=model_info["name"],
        modelType=model_info["type"],
        hasCase=model_info["hasCase"],
        rssi=rssi,
        leftBattery=left_batt,
        rightBattery=right_batt,
        caseBattery=case_batt,
        leftCharging=left_charging,
        rightCharging=right_charging,
        caseCharging=case_charging if case_connected else False,
        leftInEar=left_in_ear,
        rightInEar=right_in_ear,
        caseConnected=case_connected,
        caseBatteryCached=False,
        lidOpen=lid_open,
        lidCounter=lid_counter,
        broadcastSide="左耳" if flip else "右耳",
        statusHex=f"0x{status:02X}",
        lidHex=f"0x{lid_byte:02X}",
        rawHex=data.hex().upper(),
        timestamp=time.time(),
    )


class AirPodsBLEScanner:
    def __init__(self, on_update: Callable[[AirPodsState, bool], None], rssi_threshold: int = -70):
        self.on_update = on_update
        self.rssi_threshold = rssi_threshold
        self._scanner: Optional[Any] = None
        self._running = False
        self._last_state: Optional[AirPodsState] = None
        # Track per-model state so nearby office AirPods never interfere with the user's own AirPods
        self._models: Dict[str, Dict[str, Any]] = {}
        self._active_model_id: Optional[str] = None
        self._last_emit_ts: float = 0.0

    @property
    def last_state(self) -> Optional[AirPodsState]:
        return self._last_state

    def set_rssi_threshold(self, threshold: int):
        self.rssi_threshold = threshold

    def _pick_closest_model(self, now: float) -> Optional[str]:
        """Select the AirPods model with the strongest recent RSSI (within last 12s)."""
        best_id = None
        best_rssi = -999
        for mid, rec in list(self._models.items()):
            if now - rec["last_seen"] > 12.0:
                continue
            if rec["rssi_ema"] > best_rssi:
                best_rssi = rec["rssi_ema"]
                best_id = mid
        return best_id

    def _detection_callback(self, device: "BLEDevice", adv: "AdvertisementData"):
        if not adv or not adv.manufacturer_data:
            return
        apple_data = adv.manufacturer_data.get(APPLE_COMPANY_ID)
        if not apple_data:
            return
        rssi = adv.rssi if adv.rssi is not None else -100
        if rssi < self.rssi_threshold:
            return

        state = parse_apple_proximity_packet(device.address, rssi, bytes(apple_data))
        if not state:
            return

        now = time.time()
        mid = state.modelId
        rec = self._models.get(mid)

        if rec is None:
            rec = {
                "last_state": None,
                "last_lid_open": None,
                "last_lid_counter": None,
                "last_seen": 0.0,
                "last_popup_ts": 0.0,
                "rssi_ema": float(rssi),
                "cached_case_batt": None,
                "cached_case_charging": False,
            }
            self._models[mid] = rec
        else:
            # Smooth RSSI with exponential moving average
            rec["rssi_ema"] = rec["rssi_ema"] * 0.65 + rssi * 0.35

        # Cache last known valid charging case battery (AirPods cases have no own BT radio)
        if state.hasCase:
            if state.caseBattery is not None:
                rec["cached_case_batt"] = state.caseBattery
                rec["cached_case_charging"] = state.caseCharging
            elif rec["cached_case_batt"] is not None:
                state.caseBattery = rec["cached_case_batt"]
                state.caseCharging = False
                state.caseBatteryCached = True

        silence_gap = now - rec["last_seen"] if rec["last_seen"] > 0 else 999.0
        rec["last_seen"] = now

        # Pick the closest AirPods to the PC so distant office AirPods don't hijack the UI
        closest_id = self._pick_closest_model(now)
        if closest_id and closest_id != mid:
            # Still update this model's baseline lid state silently, but don't hijack UI/popup
            rec["last_lid_open"] = state.lidOpen
            rec["last_lid_counter"] = state.lidCounter
            rec["last_state"] = state
            return

        self._active_model_id = mid

        # Detect lid open event:
        # 1. Closed -> Open transition
        # 2. Lid open counter incremented while open
        # 3. Reappeared after >= 4s of silence (case was closed & stopped advertising) with lid open
        lid_just_opened = False
        if state.lidOpen and rssi >= -62:
            if rec["last_lid_open"] is False:
                lid_just_opened = True
            elif rec["last_lid_counter"] is not None and state.lidCounter != rec["last_lid_counter"]:
                lid_just_opened = True
            elif silence_gap >= 4.0:
                lid_just_opened = True

        # Cooldown of 5s per model so a single lid-open burst doesn't re-trigger multiple times
        if lid_just_opened:
            if now - rec["last_popup_ts"] < 5.0:
                lid_just_opened = False
            else:
                rec["last_popup_ts"] = now

        prev = rec["last_state"]
        rec["last_lid_open"] = state.lidOpen
        rec["last_lid_counter"] = state.lidCounter
        rec["last_state"] = state

        changed = (
            prev is None
            or lid_just_opened
            or prev.leftBattery != state.leftBattery
            or prev.rightBattery != state.rightBattery
            or prev.caseBattery != state.caseBattery
            or prev.leftCharging != state.leftCharging
            or prev.rightCharging != state.rightCharging
            or prev.caseCharging != state.caseCharging
            or prev.leftInEar != state.leftInEar
            or prev.rightInEar != state.rightInEar
            or prev.lidOpen != state.lidOpen
        )

        self._last_state = state
        if changed or (now - self._last_emit_ts >= 1.5):
            self._last_emit_ts = now
            self.on_update(state, lid_just_opened)

    async def start(self) -> Dict[str, Any]:
        if not BLEAK_AVAILABLE:
            return {"ok": False, "error": "bleak library not installed"}
        if self._running:
            return {"ok": True}
        try:
            self._scanner = BleakScanner(detection_callback=self._detection_callback)
            await self._scanner.start()
            self._running = True
            return {"ok": True}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    async def stop(self):
        if self._scanner and self._running:
            try:
                await self._scanner.stop()
            except Exception:
                pass
        self._running = False
