import sys
# Force Windows COM Multithreaded Apartment (MTA) BEFORE importing comtypes/pycaw/bleak
# Otherwise comtypes defaults to STA and breaks BleakScanner WinRT callbacks.
sys.coinit_flags = 0

import asyncio
import json
import time
from typing import Any, Dict, Optional

from airpods_ble import AirPodsBLEScanner, AirPodsState
import bt_windows
import audio_windows


def emit(event: str, payload: Any):
    msg = json.dumps({"type": "event", "event": event, "data": payload}, ensure_ascii=False)
    sys.stdout.write(msg + "\n")
    sys.stdout.flush()


def reply(req_id: Optional[str], ok: bool, data: Any = None, error: Optional[str] = None):
    msg = json.dumps(
        {"type": "response", "id": req_id, "ok": ok, "data": data, "error": error},
        ensure_ascii=False,
    )
    sys.stdout.write(msg + "\n")
    sys.stdout.flush()


class BridgeService:
    def __init__(self):
        self.loop: Optional[asyncio.AbstractEventLoop] = None
        self.config: Dict[str, Any] = {
            "inEarDetection": True,
            "autoSwitchAudio": True,
            "rssiThreshold": -82,
            "hasConnectedDevice": False,
        }
        self.media = audio_windows.SmartMediaController()
        self._prev_any_in_ear: Optional[bool] = None
        self._scanner = AirPodsBLEScanner(
            on_update=self._on_ble_update,
            rssi_threshold=self.config["rssiThreshold"],
        )

    def _on_ble_update(self, state: AirPodsState, lid_just_opened: bool):
        emit("ble_state", {"state": state.to_dict(), "lidJustOpened": lid_just_opened})
        if self.config.get("inEarDetection", True) and self.config.get("hasConnectedDevice", False):
            self._handle_in_ear_transition(state.leftInEar, state.rightInEar)

    def _handle_in_ear_transition(self, left_in_ear: bool, right_in_ear: bool):
        any_in_ear = left_in_ear or right_in_ear
        if self._prev_any_in_ear is None:
            self._prev_any_in_ear = any_in_ear
            return

        if self._prev_any_in_ear and not any_in_ear:
            # Both removed from ear -> pause
            self._prev_any_in_ear = False
            if self.loop:
                asyncio.run_coroutine_threadsafe(self._do_in_ear_pause(), self.loop)
        elif not self._prev_any_in_ear and any_in_ear:
            # Put back in ear -> resume
            self._prev_any_in_ear = True
            if self.loop:
                asyncio.run_coroutine_threadsafe(self._do_in_ear_resume(), self.loop)

    async def _do_in_ear_pause(self):
        res = await self.media.pause_if_playing()
        emit("in_ear_action", {"inEar": False, "result": res})

    async def _do_in_ear_resume(self):
        res = await self.media.resume_if_paused_by_us()
        emit("in_ear_action", {"inEar": True, "result": res})

    async def handle_command(self, cmd: Dict[str, Any]):
        req_id = cmd.get("id")
        action = cmd.get("action")
        params = cmd.get("params") or {}

        try:
            if action == "ping":
                reply(req_id, True, {"ts": time.time()})

            elif action == "get_status":
                bt_devs = await bt_windows.list_paired_devices()
                apple_names = [d["name"] for d in bt_devs if d.get("isAppleAudio")]
                audio_devs = audio_windows.list_audio_outputs(apple_names)
                vol = audio_windows.get_master_volume()
                ble = self._scanner.last_state.to_dict() if self._scanner.last_state else None
                reply(req_id, True, {
                    "btDevices": bt_devs,
                    "audioDevices": audio_devs,
                    "volume": vol,
                    "bleState": ble,
                    "config": self.config,
                })

            elif action == "list_bt_devices":
                bt_devs = await bt_windows.list_paired_devices()
                reply(req_id, True, bt_devs)

            elif action == "connect_bt":
                mac = params.get("address", "")
                res = await bt_windows.connect_device(mac)
                if res.get("ok") and self.config.get("autoSwitchAudio", True):
                    await asyncio.sleep(1.2)
                    audio_devs = audio_windows.list_audio_outputs()
                    for dev in audio_devs:
                        if dev.get("isAppleAudio"):
                            audio_windows.set_default_audio_output(dev["id"])
                            break
                reply(req_id, bool(res.get("ok")), res, res.get("error"))

            elif action == "disconnect_bt":
                mac = params.get("address", "")
                res = await bt_windows.disconnect_device(mac)
                reply(req_id, bool(res.get("ok")), res, res.get("error"))

            elif action == "unpair_bt":
                dev_id = params.get("id", "")
                mac = params.get("address", "")
                res = await bt_windows.unpair_device(dev_id, mac)
                reply(req_id, bool(res.get("ok")), res, res.get("error"))

            elif action == "scan_unpaired":
                timeout = float(params.get("timeout", 6.0))
                devs = await bt_windows.scan_unpaired_devices(timeout)
                reply(req_id, True, devs)

            elif action == "pair_bt":
                dev_id = params.get("id", "")
                res = await bt_windows.pair_device(dev_id)
                if res.get("ok"):
                    # Wait briefly for Windows to register A2DP audio endpoint, then auto-connect & switch audio
                    await asyncio.sleep(1.5)
                    try:
                        paired_list = await bt_windows.list_paired_devices()
                        target = next((d for d in paired_list if d["id"] == dev_id), None)
                        if not target:
                            target = next((d for d in paired_list if d["isAppleAudio"]), None)
                        if target and not target.get("connected"):
                            await bt_windows.connect_device(target["address"])
                            await asyncio.sleep(1.2)
                        if self.config.get("autoSwitchAudio", True):
                            audio_devs = audio_windows.list_audio_outputs()
                            for dev in audio_devs:
                                if dev.get("isAppleAudio"):
                                    audio_windows.set_default_audio_output(dev["id"])
                                    break
                    except Exception:
                        pass
                reply(req_id, bool(res.get("ok")), res, res.get("error"))

            elif action == "list_audio_devices":
                audio_devs = audio_windows.list_audio_outputs()
                reply(req_id, True, audio_devs)

            elif action == "set_default_audio":
                dev_id = params.get("id", "")
                res = audio_windows.set_default_audio_output(dev_id)
                if res.get("ok"):
                    res["volume"] = audio_windows.get_master_volume()
                reply(req_id, bool(res.get("ok")), res, res.get("error"))

            elif action == "get_volume":
                res = audio_windows.get_master_volume()
                reply(req_id, bool(res.get("ok")), res, res.get("error"))

            elif action == "set_volume":
                level = params.get("level", 50)
                res = audio_windows.set_master_volume(level)
                reply(req_id, bool(res.get("ok")), res, res.get("error"))

            elif action == "set_mute":
                muted = bool(params.get("muted", False))
                res = audio_windows.set_master_mute(muted)
                reply(req_id, bool(res.get("ok")), res, res.get("error"))

            elif action == "set_config":
                self.config.update(params)
                if "rssiThreshold" in params:
                    self._scanner.set_rssi_threshold(int(params["rssiThreshold"]))
                reply(req_id, True, self.config)

            elif action == "simulate_popup":
                # Emit a realistic AirPods Pro 2 BLE state for UI preview & testing
                demo_state = AirPodsState(
                    address="AA:BB:CC:DD:EE:FF",
                    modelId="0x2420",
                    modelName=params.get("modelName", "AirPods Pro (第 2 代 USB-C)"),
                    modelType="airpods_pro",
                    hasCase=True,
                    rssi=-48,
                    leftBattery=params.get("leftBattery", 90),
                    rightBattery=params.get("rightBattery", 85),
                    caseBattery=params.get("caseBattery", 70),
                    leftCharging=bool(params.get("leftCharging", False)),
                    rightCharging=bool(params.get("rightCharging", False)),
                    caseCharging=bool(params.get("caseCharging", True)),
                    leftInEar=bool(params.get("leftInEar", False)),
                    rightInEar=bool(params.get("rightInEar", False)),
                    caseConnected=True,
                    caseBatteryCached=False,
                    lidOpen=True,
                    lidCounter=int(time.time()) % 7,
                    broadcastSide="左耳",
                    statusHex="0x75",
                    lidHex="0x31",
                    rawHex="071901242075984731000000000000000000000000000000000000",
                    timestamp=time.time(),
                )
                emit("ble_state", {"state": demo_state.to_dict(), "lidJustOpened": True, "simulated": True})
                reply(req_id, True, demo_state.to_dict())

            else:
                reply(req_id, False, error=f"Unknown action: {action}")
        except Exception as exc:
            reply(req_id, False, error=str(exc))

    async def run(self):
        self.loop = asyncio.get_running_loop()
        ble_res = await self._scanner.start()
        emit("ready", {"bleScanner": ble_res, "config": self.config})

        # Read JSON lines from stdin in an executor so we don't block the asyncio loop on Windows
        while True:
            line = await self.loop.run_in_executor(None, sys.stdin.readline)
            if not line:
                break
            line = line.strip()
            if not line:
                continue
            try:
                cmd = json.loads(line)
            except json.JSONDecodeError:
                continue
            asyncio.create_task(self.handle_command(cmd))

        await self._scanner.stop()


if __name__ == "__main__":
    # Ensure UTF-8 stdio on Windows
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    service = BridgeService()
    asyncio.run(service.run())
