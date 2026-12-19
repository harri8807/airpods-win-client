import ctypes
from typing import List, Dict, Any, Optional

try:
    import comtypes
    from comtypes import CoCreateInstance, GUID, IUnknown, COMMETHOD, HRESULT
    from ctypes import POINTER, cast, c_wchar_p, c_int
    from pycaw.pycaw import AudioUtilities, EDataFlow, ERole, IAudioEndpointVolume
    AUDIO_AVAILABLE = True
except ImportError:
    AUDIO_AVAILABLE = False

try:
    from winrt.windows.media.control import (
        GlobalSystemMediaTransportControlsSessionManager as MediaManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
    )
    WINRT_MEDIA_AVAILABLE = True
except ImportError:
    WINRT_MEDIA_AVAILABLE = False


# Undocumented Windows COM IPolicyConfig interface for switching default audio output device
if AUDIO_AVAILABLE:
    CLSID_PolicyConfigClient = GUID("{870af99c-171d-4f9e-af0d-e63df40c2bc9}")
    IID_IPolicyConfig = GUID("{f8679f50-850a-41cf-9c72-430f290290c8}")

    class IPolicyConfig(IUnknown):
        _iid_ = IID_IPolicyConfig
        _methods_ = [
            COMMETHOD([], HRESULT, "GetMixFormat", (["in"], c_wchar_p, "pszDeviceName"), (["out"], POINTER(ctypes.c_void_p), "ppFormat")),
            COMMETHOD([], HRESULT, "GetDeviceFormat", (["in"], c_wchar_p, "pszDeviceName"), (["in"], c_int, "bDefault"), (["out"], POINTER(ctypes.c_void_p), "ppFormat")),
            COMMETHOD([], HRESULT, "ResetDeviceFormat", (["in"], c_wchar_p, "pszDeviceName")),
            COMMETHOD([], HRESULT, "SetDeviceFormat", (["in"], c_wchar_p, "pszDeviceName"), (["in"], ctypes.c_void_p, "pEndpointFormat"), (["in"], ctypes.c_void_p, "MixFormat")),
            COMMETHOD([], HRESULT, "GetProcessingPeriod", (["in"], c_wchar_p, "pszDeviceName"), (["in"], c_int, "bDefault"), (["out"], POINTER(ctypes.c_int64), "pmftDefaultPeriod"), (["out"], POINTER(ctypes.c_int64), "pmftMinimumPeriod")),
            COMMETHOD([], HRESULT, "SetProcessingPeriod", (["in"], c_wchar_p, "pszDeviceName"), (["in"], POINTER(ctypes.c_int64), "pmftPeriod")),
            COMMETHOD([], HRESULT, "GetShareMode", (["in"], c_wchar_p, "pszDeviceName"), (["out"], ctypes.c_void_p, "pMode")),
            COMMETHOD([], HRESULT, "SetShareMode", (["in"], c_wchar_p, "pszDeviceName"), (["in"], ctypes.c_void_p, "mode")),
            COMMETHOD([], HRESULT, "GetPropertyValue", (["in"], c_wchar_p, "pszDeviceName"), (["in"], ctypes.c_void_p, "key"), (["out"], ctypes.c_void_p, "pv")),
            COMMETHOD([], HRESULT, "SetPropertyValue", (["in"], c_wchar_p, "pszDeviceName"), (["in"], ctypes.c_void_p, "key"), (["in"], ctypes.c_void_p, "pv")),
            COMMETHOD([], HRESULT, "SetDefaultEndpoint", (["in"], c_wchar_p, "wszDeviceId"), (["in"], c_int, "eRole")),
            COMMETHOD([], HRESULT, "SetEndpointVisibility", (["in"], c_wchar_p, "wszDeviceId"), (["in"], c_int, "bVisible")),
        ]


def _coinit_mta():
    try:
        comtypes.CoInitializeEx(comtypes.COINIT_MULTITHREADED)
    except OSError:
        pass


def list_audio_outputs(extra_apple_names: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    if not AUDIO_AVAILABLE:
        return []
    import warnings
    extra_low = [n.lower() for n in (extra_apple_names or []) if n]
    try:
        _coinit_mta()
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            default_dev = AudioUtilities.GetSpeakers()
            default_id = None
            if default_dev is not None:
                default_id = getattr(default_dev, "id", None)
                if default_id is None and hasattr(default_dev, "GetId"):
                    default_id = default_dev.GetId()

            all_devices = AudioUtilities.GetAllDevices()
        outputs: List[Dict[str, Any]] = []
        for dev in all_devices:
            if not dev or not getattr(dev, "id", None):
                continue
            if not dev.id.startswith("{0.0.0."):
                continue
            state = getattr(dev, "state", None)
            if state is not None and getattr(state, "value", state) != 1:
                continue
            name = getattr(dev, "FriendlyName", None) or "未知音频设备"
            low = name.lower()
            is_airpods = any(k in low for k in ("airpods", "beats", "powerbeats")) or any(
                n in low for n in extra_low
            )
            outputs.append({
                "id": dev.id,
                "name": name,
                "isDefault": dev.id == default_id,
                "isAppleAudio": is_airpods,
            })

        outputs.sort(key=lambda d: (not d["isDefault"], not d["isAppleAudio"], d["name"].lower()))
        return outputs
    except Exception:
        return []


def set_default_audio_output(device_id: str) -> Dict[str, Any]:
    if not AUDIO_AVAILABLE:
        return {"ok": False, "error": "pycaw/comtypes unavailable"}
    try:
        _coinit_mta()
        policy = CoCreateInstance(CLSID_PolicyConfigClient, IPolicyConfig, comtypes.CLSCTX_ALL)
        # Set for Console (0), Multimedia (1), and Communications (2)
        for role in (0, 1, 2):
            policy.SetDefaultEndpoint(device_id, role)
        return {"ok": True}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_default_endpoint_volume():
    if not AUDIO_AVAILABLE:
        return None
    _coinit_mta()
    dev = AudioUtilities.GetSpeakers()
    if dev is None:
        return None
    if hasattr(dev, "EndpointVolume") and dev.EndpointVolume is not None:
        return dev.EndpointVolume
    if hasattr(dev, "Activate"):
        iface = dev.Activate(IAudioEndpointVolume._iid_, comtypes.CLSCTX_ALL, None)
        return cast(iface, POINTER(IAudioEndpointVolume))
    return None


def get_master_volume() -> Dict[str, Any]:
    if not AUDIO_AVAILABLE:
        return {"ok": False, "level": None, "muted": False, "error": "pycaw/comtypes unavailable"}
    try:
        vol = _get_default_endpoint_volume()
        if vol is None:
            return {"ok": False, "level": None, "muted": False, "error": "No default audio output"}
        scalar = float(vol.GetMasterVolumeLevelScalar())
        level = max(0, min(100, int(round(scalar * 100))))
        muted = bool(vol.GetMute())
        return {"ok": True, "level": level, "muted": muted}
    except Exception as exc:
        return {"ok": False, "level": None, "muted": False, "error": str(exc)}


def set_master_volume(level: int) -> Dict[str, Any]:
    if not AUDIO_AVAILABLE:
        return {"ok": False, "error": "pycaw/comtypes unavailable"}
    try:
        vol = _get_default_endpoint_volume()
        if vol is None:
            return {"ok": False, "error": "No default audio output"}
        clamped = max(0, min(100, int(round(float(level)))))
        vol.SetMasterVolumeLevelScalar(clamped / 100.0, None)
        if clamped > 0 and bool(vol.GetMute()):
            vol.SetMute(0, None)
        return {"ok": True, "level": clamped, "muted": bool(vol.GetMute())}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def set_master_mute(muted: bool) -> Dict[str, Any]:
    if not AUDIO_AVAILABLE:
        return {"ok": False, "error": "pycaw/comtypes unavailable"}
    try:
        vol = _get_default_endpoint_volume()
        if vol is None:
            return {"ok": False, "error": "No default audio output"}
        vol.SetMute(1 if muted else 0, None)
        scalar = float(vol.GetMasterVolumeLevelScalar())
        level = max(0, min(100, int(round(scalar * 100))))
        return {"ok": True, "level": level, "muted": bool(muted)}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _send_media_play_pause_key():
    VK_MEDIA_PLAY_PAUSE = 0xB3
    KEYEVENTF_KEYUP = 0x0002
    user32 = ctypes.windll.user32
    user32.keybd_event(VK_MEDIA_PLAY_PAUSE, 0, 0, 0)
    user32.keybd_event(VK_MEDIA_PLAY_PAUSE, 0, KEYEVENTF_KEYUP, 0)


class SmartMediaController:
    """Pause media when AirPods leave ear; resume only if we paused it."""

    def __init__(self):
        self._paused_by_us = False

    async def pause_if_playing(self) -> Dict[str, Any]:
        if WINRT_MEDIA_AVAILABLE:
            try:
                mgr = await MediaManager.request_async()
                session = mgr.get_current_session()
                if session:
                    info = session.get_playback_info()
                    if info and info.playback_status == PlaybackStatus.PLAYING:
                        await session.try_pause_async()
                        self._paused_by_us = True
                        return {"ok": True, "action": "paused"}
                    return {"ok": True, "action": "noop_not_playing"}
            except Exception:
                pass
        # Fallback if GSMTC session not exposed (e.g., some desktop players)
        _send_media_play_pause_key()
        self._paused_by_us = True
        return {"ok": True, "action": "paused_key"}

    async def resume_if_paused_by_us(self) -> Dict[str, Any]:
        if not self._paused_by_us:
            return {"ok": True, "action": "noop_not_paused_by_us"}
        self._paused_by_us = False
        if WINRT_MEDIA_AVAILABLE:
            try:
                mgr = await MediaManager.request_async()
                session = mgr.get_current_session()
                if session:
                    info = session.get_playback_info()
                    if info and info.playback_status != PlaybackStatus.PLAYING:
                        await session.try_play_async()
                        return {"ok": True, "action": "resumed"}
                    return {"ok": True, "action": "already_playing"}
            except Exception:
                pass
        _send_media_play_pause_key()
        return {"ok": True, "action": "resumed_key"}
