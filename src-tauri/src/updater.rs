use futures_util::StreamExt;
use serde_json::{json, Value};
use std::fs::File;
use std::io::Write;
use std::time::{Duration, Instant};

const MIRRORS: &[(&str, &str, &str)] = &[
    ("", "直连", "Direct"),
    ("https://gh-proxy.com/", "镜像加速 #1", "Mirror #1"),
    ("https://ghfast.top/", "镜像加速 #2", "Mirror #2"),
];

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let cleaned = v.trim().trim_start_matches(['v', 'V']);
    let main = cleaned.split('-').next().unwrap_or("0.0.0");
    let mut parts = main.split('.').map(|s| s.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

pub fn is_newer_version(latest: &str, current: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
}

fn format_speed(bps: f64) -> String {
    if !bps.is_finite() || bps <= 0.0 {
        return "0 KB/s".to_string();
    }
    if bps >= 1024.0 * 1024.0 {
        format!("{:.2} MB/s", bps / (1024.0 * 1024.0))
    } else {
        format!("{} KB/s", (bps / 1024.0).round() as u64)
    }
}

pub async fn check_for_updates(repo: &str, current_version: &str, lang: &str) -> Value {
    let is_zh = lang == "zh";
    let clean_repo = repo
        .trim()
        .trim_start_matches("https://github.com/")
        .trim_start_matches("http://github.com/")
        .trim_end_matches(".git")
        .trim_matches('/');

    if clean_repo.is_empty() || !clean_repo.contains('/') {
        return json!({
            "ok": false,
            "error": if is_zh {
                "GitHub 仓库格式不正确（示例：harri8807/airpods-win-client）"
            } else {
                "Invalid GitHub repository format (e.g. harri8807/airpods-win-client)"
            },
        });
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent(format!("PodMate/{current_version}"))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let api_url = format!("https://api.github.com/repos/{clean_repo}/releases/latest");
    let resp = match client
        .get(&api_url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            let msg = if e.is_timeout() {
                if is_zh {
                    "连接 GitHub 超时，请检查网络或代理设置".to_string()
                } else {
                    "GitHub connection timed out. Please check your network.".to_string()
                }
            } else if is_zh {
                format!("检查更新失败：{e}")
            } else {
                format!("Update check failed: {e}")
            };
            return json!({ "ok": false, "error": msg });
        }
    };

    if resp.status().as_u16() == 404 {
        return json!({
            "ok": true,
            "hasUpdate": false,
            "currentVersion": current_version,
            "latestVersion": current_version,
            "repo": clean_repo,
            "noReleaseYet": true,
            "message": if is_zh {
                "暂未发布 GitHub Release，当前已是最新版本"
            } else {
                "No GitHub Release published yet. You are on the latest version."
            },
        });
    }
    if !resp.status().is_success() {
        return json!({
            "ok": false,
            "error": format!("GitHub API HTTP {}", resp.status().as_u16())
        });
    }

    let rel: Value = match resp.json().await {
        Ok(v) => v,
        Err(e) => {
            return json!({
                "ok": false,
                "error": if is_zh { format!("解析更新信息失败：{e}") } else { format!("Failed to parse release info: {e}") }
            })
        }
    };

    let latest_tag = rel
        .get("tag_name")
        .or_else(|| rel.get("name"))
        .and_then(|v| v.as_str())
        .unwrap_or(current_version);
    let latest_version = latest_tag.trim_start_matches(['v', 'V']);
    let has_update = is_newer_version(latest_version, current_version);

    let assets = rel
        .get("assets")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let pick = |pred: fn(&str) -> bool| {
        assets.iter().find(|a| {
            a.get("name")
                .and_then(|n| n.as_str())
                .is_some_and(pred)
        })
    };
    let best = pick(|n| {
        let l = n.to_lowercase();
        l.contains("setup") && l.ends_with(".exe")
    })
    .or_else(|| pick(|n| n.to_lowercase().ends_with(".exe")))
    .or_else(|| pick(|n| n.to_lowercase().ends_with(".zip")));

    let asset_json = best.map(|a| {
        json!({
            "name": a.get("name").and_then(|v| v.as_str()).unwrap_or(""),
            "size": a.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
            "downloadUrl": a.get("browser_download_url").and_then(|v| v.as_str()).unwrap_or(""),
        })
    });

    let notes: String = rel
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .chars()
        .take(600)
        .collect();

    json!({
        "ok": true,
        "hasUpdate": has_update,
        "currentVersion": current_version,
        "latestVersion": latest_version,
        "tagName": latest_tag,
        "repo": clean_repo,
        "releaseName": rel.get("name").and_then(|v| v.as_str()).unwrap_or(latest_tag),
        "notes": notes,
        "htmlUrl": rel.get("html_url").and_then(|v| v.as_str()).unwrap_or(&format!("https://github.com/{clean_repo}/releases")),
        "publishedAt": rel.get("published_at").cloned().unwrap_or(Value::Null),
        "asset": asset_json,
    })
}

pub async fn download_and_install_update<F>(
    update_info: &Value,
    lang: &str,
    on_progress: F,
) -> Value
where
    F: Fn(Value) + Send + Sync,
{
    let is_zh = lang == "zh";
    let Some(asset) = update_info.get("asset").filter(|v| v.is_object()) else {
        if let Some(html_url) = update_info.get("htmlUrl").and_then(|v| v.as_str()) {
            let _ = std::process::Command::new("cmd")
                .args(["/C", "start", "", html_url])
                .spawn();
            return json!({
                "ok": true,
                "mode": "browser",
                "message": if is_zh { "已在浏览器打开 GitHub Release 下载页" } else { "Opened GitHub Release page in browser" },
            });
        }
        return json!({
            "ok": false,
            "error": if is_zh { "未找到可用的更新包地址" } else { "No downloadable release asset found" }
        });
    };

    let name = asset
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("PodMate-Setup.exe");
    let download_url = asset
        .get("downloadUrl")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let expected_size = asset.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
    if download_url.is_empty() {
        return json!({
            "ok": false,
            "error": if is_zh { "未找到可用的更新包地址" } else { "Empty release asset download URL" }
        });
    }

    let dest_path = std::env::temp_dir().join(name);
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(14))
        .user_agent("PodMate-Updater")
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let mut last_err = String::new();
    for (idx, (prefix, label_zh, label_en)) in MIRRORS.iter().enumerate() {
        let is_last = idx + 1 == MIRRORS.len();
        let label = if is_zh { *label_zh } else { *label_en };
        let url = if prefix.is_empty() {
            download_url.to_string()
        } else {
            format!("{prefix}{download_url}")
        };

        on_progress(json!({
            "percent": 0,
            "received": 0,
            "total": expected_size,
            "receivedMB": "0.0",
            "totalMB": if expected_size > 0 { format!("{:.1}", expected_size as f64 / 1048576.0) } else { "?".to_string() },
            "speedText": if is_zh { "连接中…" } else { "Connecting…" },
            "sourceLabel": label,
        }));

        let resp = match client.get(&url).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                last_err = format!("HTTP {}", r.status().as_u16());
                continue;
            }
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };

        let total = resp.content_length().unwrap_or(expected_size);
        let mut file = match File::create(&dest_path) {
            Ok(f) => f,
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };

        let mut stream = resp.bytes_stream();
        let mut received: u64 = 0;
        let mut last_speed_bytes: u64 = 0;
        let start = Instant::now();
        let mut last_speed_ts = Instant::now();
        let mut last_emit_ts = Instant::now();
        let mut slow_start: Option<Instant> = None;
        let mut failed = false;

        while let Some(chunk_res) = stream.next().await {
            match chunk_res {
                Ok(chunk) => {
                    if let Err(e) = file.write_all(&chunk) {
                        last_err = e.to_string();
                        failed = true;
                        break;
                    }
                    received += chunk.len() as u64;
                    let dt = last_speed_ts.elapsed().as_secs_f64();
                    if dt >= 0.45 {
                        let speed = (received - last_speed_bytes) as f64 / dt;
                        last_speed_bytes = received;
                        last_speed_ts = Instant::now();

                        if !is_last && start.elapsed() > Duration::from_secs(4) {
                            if speed < 80.0 * 1024.0 {
                                let ss = *slow_start.get_or_insert_with(Instant::now);
                                if ss.elapsed() >= Duration::from_secs(7) {
                                    last_err = "SLOW_DIRECT_FALLBACK".to_string();
                                    failed = true;
                                    break;
                                }
                            } else {
                                slow_start = None;
                            }
                        }

                        if last_emit_ts.elapsed() >= Duration::from_millis(250) {
                            last_emit_ts = Instant::now();
                            let pct = if total > 0 {
                                ((received as f64 / total as f64) * 100.0).round().min(100.0) as u64
                            } else {
                                0
                            };
                            on_progress(json!({
                                "percent": pct,
                                "received": received,
                                "total": total,
                                "receivedMB": format!("{:.1}", received as f64 / 1048576.0),
                                "totalMB": if total > 0 { format!("{:.1}", total as f64 / 1048576.0) } else { "?".to_string() },
                                "speedText": format_speed(speed),
                                "sourceLabel": label,
                            }));
                        }
                    }
                }
                Err(e) => {
                    last_err = e.to_string();
                    failed = true;
                    break;
                }
            }
        }

        drop(file);
        if failed {
            let _ = std::fs::remove_file(&dest_path);
            continue;
        }

        let avg_speed = received as f64 / start.elapsed().as_secs_f64().max(0.2);
        on_progress(json!({
            "percent": 100,
            "received": received,
            "total": if total > 0 { total } else { received },
            "receivedMB": format!("{:.1}", received as f64 / 1048576.0),
            "totalMB": format!("{:.1}", (if total > 0 { total } else { received }) as f64 / 1048576.0),
            "speedText": format_speed(avg_speed),
            "sourceLabel": label,
        }));

        if name.to_lowercase().ends_with(".exe") {
            let _ = std::process::Command::new(&dest_path).spawn();
            return json!({
                "ok": true,
                "mode": "installer",
                "shouldQuit": true,
                "path": dest_path.to_string_lossy().to_string(),
                "message": if is_zh {
                    "安装程序已启动，即将退出旧版本进行覆盖安装…"
                } else {
                    "Installer launched. Exiting current app to upgrade…"
                },
            });
        }
        return json!({
            "ok": true,
            "mode": "archive",
            "path": dest_path.to_string_lossy().to_string(),
            "message": if is_zh { "更新压缩包已下载" } else { "Update archive downloaded" },
        });
    }

    json!({
        "ok": false,
        "error": if is_zh {
            format!("所有下载节点均失败（{last_err}），可点击“浏览器”手动获取")
        } else {
            format!("All download mirrors failed ({last_err}). Please use Browser download.")
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_semver_compare() {
        assert!(is_newer_version("2.0.1", "2.0.0"));
        assert!(is_newer_version("v2.1.0", "2.0.9"));
        assert!(!is_newer_version("2.0.0", "2.0.0"));
        assert!(!is_newer_version("1.0.7", "2.0.0"));
    }
}
