// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod proxy;

use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WindowEvent,
};

static MINI_MODE: AtomicBool = AtomicBool::new(false);
// tray Play/Pause requests, consumed by the frontend poll (events are lossy)
static PLAYPAUSE_REQS: AtomicU64 = AtomicU64::new(0);

/// Geometry saved when the window shrinks to mini size, so RESTORE can put
/// it back exactly where it was (including maximized state).
#[derive(Clone, Copy)]
struct SavedGeom {
    maximized: bool,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
}

struct AppState {
    close_to_tray: Mutex<Option<CheckMenuItem<tauri::Wry>>>,
    saved_geom: Mutex<Option<SavedGeom>>,
    proxy_port: AtomicU16,
    last_title: Arc<Mutex<Option<String>>>,
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn apply_mini(app: &tauri::AppHandle, on: bool) {
    if let Some(w) = app.get_webview_window("main") {
        let state = app.state::<AppState>();
        let mut geom = state.saved_geom.lock().unwrap();
        if on {
            let was_max = w.is_maximized().unwrap_or(false);
            if was_max {
                let _ = w.unmaximize();
            }
            if geom.is_none() {
                if let (Ok(p), Ok(s)) = (w.outer_position(), w.inner_size()) {
                    *geom = Some(SavedGeom {
                        maximized: was_max,
                        x: p.x,
                        y: p.y,
                        w: s.width,
                        h: s.height,
                    });
                }
            }
            let _ = w.set_resizable(false);
            let _ = w.set_maximizable(false); // a maximized mini window is a broken state
            let _ = w.set_size(tauri::LogicalSize::new(400.0, 205.0));
        } else {
            let _ = w.set_resizable(true);
            let _ = w.set_maximizable(true);
            // set_size is a no-op on a maximized window — leave that state first
            if w.is_maximized().unwrap_or(false) {
                let _ = w.unmaximize();
            }
            match geom.take() {
                Some(g) => {
                    let _ = w.set_size(tauri::PhysicalSize::new(g.w, g.h));
                    let _ = w.set_position(tauri::PhysicalPosition::new(g.x, g.y));
                    if g.maximized {
                        let _ = w.maximize();
                    }
                }
                // nothing saved (unexpected): fall back to the default geometry
                None => {
                    let _ = w.set_size(tauri::LogicalSize::new(430.0, 660.0));
                    let _ = w.center();
                }
            }
        }
    }
}

fn toggle_mini(app: &tauri::AppHandle) -> bool {
    let on = !MINI_MODE.load(Ordering::Relaxed);
    MINI_MODE.store(on, Ordering::Relaxed);
    apply_mini(app, on);
    let _ = app.emit_to("main", "mini-mode", on); // best-effort fast path; JS polls too
    on
}

#[tauri::command]
fn toggle_mini_mode(app: tauri::AppHandle) -> bool {
    toggle_mini(&app)
}

#[tauri::command]
fn get_mini_mode() -> bool {
    MINI_MODE.load(Ordering::Relaxed)
}

#[tauri::command]
fn get_proxy_port(state: tauri::State<'_, AppState>) -> u16 {
    state.proxy_port.load(Ordering::Relaxed)
}

#[tauri::command]
fn get_last_title(state: tauri::State<'_, AppState>) -> Option<String> {
    state.last_title.lock().unwrap().clone()
}

#[tauri::command]
fn get_playpause_count() -> u64 {
    PLAYPAUSE_REQS.load(Ordering::Relaxed)
}

#[tauri::command]
fn set_tray_tooltip(app: tauri::AppHandle, text: String) {
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(text.as_str()));
    }
}

fn main() {
    tauri::Builder::default()
        // second launch focuses the running instance instead of stacking
        // a second radio on top (must be the first registered plugin)
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let handle = proxy::start_proxy(app.handle().clone());
            app.manage(AppState {
                close_to_tray: Mutex::new(None),
                saved_geom: Mutex::new(None),
                proxy_port: AtomicU16::new(handle.port),
                last_title: handle.last_title,
            });

            let show = MenuItem::with_id(app, "show", "Show RADIO-TRON", true, None::<&str>)?;
            let playpause = MenuItem::with_id(app, "playpause", "Play / Pause", true, None::<&str>)?;
            let mini = MenuItem::with_id(app, "mini", "Toggle mini size", true, None::<&str>)?;
            let close_to_tray = CheckMenuItem::with_id(
                app,
                "closetotray",
                "Close button hides to tray",
                true,
                true,
                None::<&str>,
            )?;
            let quit = MenuItem::with_id(app, "quit", "Quit RADIO-TRON", true, None::<&str>)?;

            *app.state::<AppState>().close_to_tray.lock().unwrap() = Some(close_to_tray.clone());

            let menu = Menu::with_items(app, &[&show, &playpause, &mini, &close_to_tray, &quit])?;

            TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("RADIO-TRON 3000 - worldwide radio")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main(app),
                    // events proved lossy — the frontend polls these instead
                    "playpause" => {
                        PLAYPAUSE_REQS.fetch_add(1, Ordering::Relaxed);
                    }
                    "mini" => {
                        toggle_mini(app);
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            if MINI_MODE.load(Ordering::Relaxed) {
                apply_mini(app.handle(), true);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    let hide = window
                        .app_handle()
                        .state::<AppState>()
                        .close_to_tray
                        .lock()
                        .unwrap()
                        .as_ref()
                        .and_then(|item| item.is_checked().ok())
                        .unwrap_or(true);
                    if hide {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            toggle_mini_mode,
            get_mini_mode,
            get_proxy_port,
            get_last_title,
            get_playpause_count,
            set_tray_tooltip
        ])
        .run(tauri::generate_context!())
        .expect("error while running RADIO-TRON 3000");
}
