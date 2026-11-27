// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod proxy;

use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WindowEvent,
};

static MINI_MODE: AtomicBool = AtomicBool::new(false);
// tray Play/Pause requests, consumed by the frontend poll (events are lossy)
static PLAYPAUSE_REQS: AtomicU64 = AtomicU64::new(0);
// while true, the tray thread animates the icon as a tiny equalizer
static TRAY_EQ: AtomicBool = AtomicBool::new(false);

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
    /// the active skin's window profile (default: CLASSIC)
    profile: Mutex<WindowProfile>,
    /// min/max size constraints last applied to the window, so re-applying
    /// an unchanged profile never touches them (set_min_size re-sets the
    /// inner size, which would disturb a maximized window)
    constraints: Mutex<Option<Constraints>>,
    /// a profile request that arrived while the window was minimized: stored
    /// in `profile` at once, applied to the window on the next restore (N5)
    deferred: Mutex<Option<Deferred>>,
}

/// What a deferred set_window_profile still has to apply on restore.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Deferred {
    /// the profile the window last really had (mini size comparison)
    applied: WindowProfile,
    geom: Option<Geom>,
    maximize: bool,
}

/* ---- per-skin window profiles (skin-evolution G1-G3, G5) ----
   All sizes are LOGICAL pixels (CSS px = physical / scale factor) unless a
   name says physical. The math lives in pure functions (unit-tested at the
   bottom); the window-touching code is a thin shell around them. */

/// How the full-size window may be resized by the user.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Resize {
    /// fixed size: not resizable, not maximizable
    None,
    /// width pinned (min = max = w), height free above min_h; not maximizable
    Height,
    /// freely resizable and maximizable (CLASSIC)
    Both,
}

impl Resize {
    fn parse(s: &str) -> Option<Resize> {
        match s {
            "none" => Some(Resize::None),
            "height" => Some(Resize::Height),
            "both" => Some(Resize::Both),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct FullProfile {
    w: f64,
    h: f64,
    resize: Resize,
    min_w: f64,
    min_h: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct MiniProfile {
    w: f64,
    h: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct WindowProfile {
    full: FullProfile,
    mini: MiniProfile,
}

/// largest logical dimension a profile may ask for (sanity bound)
const MAX_DIM: f64 = 16384.0;
/// "unbounded" max height for the width-only (resize: "height") profile
const TALL: f64 = 100_000.0;

impl Default for WindowProfile {
    /// CLASSIC's numbers, exactly as before profiles existed: full 430x660
    /// (only used when no geometry was saved), resizable both ways, min
    /// 360x520; mini 400x250.
    fn default() -> Self {
        WindowProfile {
            full: FullProfile {
                w: 430.0,
                h: 660.0,
                resize: Resize::Both,
                min_w: 360.0,
                min_h: 520.0,
            },
            mini: MiniProfile { w: 400.0, h: 250.0 },
        }
    }
}

fn valid_dim(v: f64) -> bool {
    v.is_finite() && v > 0.0 && v <= MAX_DIM
}

impl WindowProfile {
    /// Validated constructor (every size finite, > 0, <= MAX_DIM).
    #[allow(clippy::too_many_arguments)]
    fn new(
        full_w: f64,
        full_h: f64,
        resize: &str,
        min_w: f64,
        min_h: f64,
        mini_w: f64,
        mini_h: f64,
    ) -> Result<WindowProfile, String> {
        let resize = Resize::parse(resize)
            .ok_or_else(|| format!("profile.full.resize: unknown value {resize:?}"))?;
        for (name, v) in [
            ("full.w", full_w),
            ("full.h", full_h),
            ("full.min_w", min_w),
            ("full.min_h", min_h),
            ("mini.w", mini_w),
            ("mini.h", mini_h),
        ] {
            if !valid_dim(v) {
                return Err(format!("profile.{name}: invalid size {v}"));
            }
        }
        Ok(WindowProfile {
            full: FullProfile {
                w: full_w,
                h: full_h,
                resize,
                min_w,
                min_h,
            },
            mini: MiniProfile {
                w: mini_w,
                h: mini_h,
            },
        })
    }
}

/// Size constraints of the full window (logical px).
#[derive(Clone, Copy, Debug, PartialEq)]
struct Constraints {
    min: (f64, f64),
    max: Option<(f64, f64)>,
}

/// none: min = w x h (window is non-resizable anyway); height: width pinned
/// via min_w = max_w = w, height >= min_h; both: min_w x min_h, no max.
fn constraints_for(full: &FullProfile) -> Constraints {
    match full.resize {
        Resize::None => Constraints {
            min: (full.w, full.h),
            max: None,
        },
        Resize::Height => Constraints {
            min: (full.w, full.min_h),
            max: Some((full.w, TALL)),
        },
        Resize::Both => Constraints {
            min: (full.min_w, full.min_h),
            max: None,
        },
    }
}

/// The full-window size to apply, given the current/saved logical size
/// (None = nothing known: the profile's own size, never below its min).
fn full_target_size(full: &FullProfile, current: Option<(f64, f64)>) -> (f64, f64) {
    let c = constraints_for(full);
    match (full.resize, current) {
        (Resize::None, _) => (full.w, full.h),
        (Resize::Height, Some((_, h))) => (full.w, h.max(c.min.1)),
        (Resize::Both, Some((w, h))) => (w.max(c.min.0), h.max(c.min.1)),
        (_, None) => (full.w.max(c.min.0), full.h.max(c.min.1)),
    }
}

/// Drawer math, all in PHYSICAL px. Grows/shrinks the inner height by
/// `delta`, never below `min_h`, never taller than the work area allows
/// (`extra` = outer - inner height, the invisible frame); if the bottom would
/// leave the work area the window moves up (but never above the work area's
/// top). Returns (new inner height, new outer y).
/// Saturating arithmetic throughout: a huge delta can never overflow.
fn fit_height(
    y: i32,
    inner_h: i32,
    extra: i32,
    delta: i32,
    min_h: i32,
    work_y: i32,
    work_h: i32,
) -> (i32, i32) {
    let max_inner = work_h.saturating_sub(extra).max(min_h);
    let h = inner_h.saturating_add(delta).max(min_h).min(max_inner);
    let work_bottom = work_y.saturating_add(work_h);
    let mut ny = y;
    if ny.saturating_add(h).saturating_add(extra) > work_bottom {
        ny = work_bottom.saturating_sub(h).saturating_sub(extra).max(work_y);
    }
    (h, ny)
}

/// A logical height delta -> physical px: clamped to +-MAX_DIM first (NaN
/// counts as 0), so the i32 result is always small enough to add safely.
fn phys_delta(delta: f64, scale: f64) -> i32 {
    let d = if delta.is_nan() { 0.0 } else { delta.clamp(-MAX_DIM, MAX_DIM) };
    let s = if scale.is_finite() && scale > 0.0 { scale } else { 1.0 };
    (d * s).round() as i32
}

/// A monitor work area in PHYSICAL px.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Area {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

/// Remembered geometry (G4): the whole outer window (ow x oh) goes inside
/// the work area; a window larger than the area is pinned to its top-left.
fn clamp_onto(x: i32, y: i32, ow: i32, oh: i32, wa: Area) -> (i32, i32) {
    let fit = |p: i32, size: i32, lo: i32, len: i32| {
        let hi = lo.saturating_add(len).saturating_sub(size); // last start that fits
        if hi < lo {
            lo
        } else {
            p.clamp(lo, hi)
        }
    };
    (fit(x, ow, wa.x, wa.w), fit(y, oh, wa.y, wa.h))
}

/// A profile change that GREW the window: only a right / bottom edge that
/// left the work area is pulled back (never past the area's left / top);
/// a window the user parked partly off the left / top stays where it is.
fn pull_back(x: i32, y: i32, ow: i32, oh: i32, wa: Area) -> (i32, i32) {
    let back = |p: i32, size: i32, lo: i32, len: i32| {
        let end = lo.saturating_add(len);
        if p.saturating_add(size) > end {
            end.saturating_sub(size).max(lo)
        } else {
            p
        }
    };
    (back(x, ow, wa.x, wa.w), back(y, oh, wa.y, wa.h))
}

/// Remembered full-window geometry sent with a profile (logical px; x/y =
/// outer position, w/h = inner size, as get_window_geometry reports them).
#[derive(Clone, Copy, Debug, PartialEq)]
struct Geom {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// largest |x| / |y| a remembered position may have (sanity bound)
const MAX_POS: f64 = 100_000.0;

impl Geom {
    /// None when any value is unusable (the profile still applies without it)
    fn new(x: f64, y: f64, w: f64, h: f64) -> Option<Geom> {
        let pos_ok = |v: f64| v.is_finite() && v.abs() <= MAX_POS;
        (pos_ok(x) && pos_ok(y) && valid_dim(w) && valid_dim(h)).then_some(Geom { x, y, w, h })
    }
}

/// Reads `geom` (`{ x, y, w, h, maximized? }`) through field getters (pure,
/// unit-tested): the position/size part is None when any of x/y/w/h is
/// missing or unusable; the maximize flag is true only for `maximized: true`.
fn parse_geom_fields(
    num: impl Fn(&str) -> Option<f64>,
    flag: impl Fn(&str) -> Option<bool>,
) -> (Option<Geom>, bool) {
    let geom = (|| Geom::new(num("x")?, num("y")?, num("w")?, num("h")?))();
    (geom, flag("maximized") == Some(true))
}

/// What set_window_profile does with the window (pure, unit-tested).
#[derive(Clone, Copy, Debug, PartialEq)]
enum ProfileStep {
    /// minimized (Windows reports 0x0 at -32000): store only, apply on restore
    Defer,
    /// in mini: only the mini size is re-applied
    MiniOnly,
    /// full size: apply size/position, then maximize when `maximize`
    /// (resize "both" only); `center` = no remembered geometry under a
    /// maximized window -> the profile's default size, centred
    Full { maximize: bool, center: bool },
}

fn profile_step(minimized: bool, mini: bool, resize: Resize, want_max: bool, has_geom: bool) -> ProfileStep {
    if minimized {
        return ProfileStep::Defer;
    }
    if mini {
        return ProfileStep::MiniOnly;
    }
    let maximize = want_max && resize == Resize::Both;
    ProfileStep::Full {
        maximize,
        center: maximize && !has_geom,
    }
}

/// The reply while minimized: the geometry the profile will have once the
/// window is restored (remembered position, else the last known one),
/// flagged `"minimized":true` so JS never stores it as a real geometry.
fn deferred_geometry(full: &FullProfile, geom: Option<Geom>, last: AppliedGeometry) -> AppliedGeometry {
    let (w, h) = full_target_size(full, geom.map(|g| (g.w, g.h)));
    let (x, y) = geom.map_or((last.x, last.y), |g| (g.x, g.y));
    AppliedGeometry { w, h, x, y, ..last }
}

fn minimized_json(g: AppliedGeometry) -> String {
    let s = g.to_json();
    format!("{},\"minimized\":true}}", &s[..s.len() - 1])
}

/// get_window_geometry / set_window_profile reply (minimized appended only
/// when true, so the ordinary JSON is unchanged)
fn geometry_reply(g: AppliedGeometry, minimized: bool) -> tauri::ipc::Response {
    if minimized {
        tauri::ipc::Response::new(minimized_json(g))
    } else {
        g.response()
    }
}

/// Window geometry as JS sees it: x/y = outer position, w/h = inner (client)
/// size, all LOGICAL px (the units set_size(LogicalSize) takes; CSS px).
#[derive(Clone, Copy, Debug, PartialEq)]
struct AppliedGeometry {
    w: f64,
    h: f64,
    x: f64,
    y: f64,
    mini: bool,
    maximized: bool,
}

fn json_num(v: f64) -> String {
    if v.is_finite() {
        // 2 decimals is plenty for logical px and hides 429.99999 noise;
        // + 0.0 turns -0 into 0
        format!("{}", (v * 100.0).round() / 100.0 + 0.0)
    } else {
        "0".into()
    }
}

impl AppliedGeometry {
    /// Hand-rolled JSON (numbers + bools only, nothing to escape): the crate
    /// has no direct serde dependency and must not gain one.
    fn to_json(self) -> String {
        format!(
            "{{\"w\":{},\"h\":{},\"x\":{},\"y\":{},\"mini\":{},\"maximized\":{}}}",
            json_num(self.w),
            json_num(self.h),
            json_num(self.x),
            json_num(self.y),
            self.mini,
            self.maximized
        )
    }

    fn response(self) -> tauri::ipc::Response {
        tauri::ipc::Response::new(self.to_json())
    }
}

fn read_geometry(w: &tauri::WebviewWindow) -> AppliedGeometry {
    let scale = w.scale_factor().unwrap_or(1.0);
    let size = w
        .inner_size()
        .map(|s| s.to_logical::<f64>(scale))
        .unwrap_or(tauri::LogicalSize::new(0.0, 0.0));
    let pos = w
        .outer_position()
        .map(|p| p.to_logical::<f64>(scale))
        .unwrap_or(tauri::LogicalPosition::new(0.0, 0.0));
    AppliedGeometry {
        w: size.width,
        h: size.height,
        x: pos.x,
        y: pos.y,
        mini: MINI_MODE.load(Ordering::Relaxed),
        maximized: w.is_maximized().unwrap_or(false),
    }
}

/// Applies the full profile's min/max constraints, but only when they differ
/// from what is already applied (CLASSIC re-applying CLASSIC is a no-op).
fn apply_constraints(w: &tauri::WebviewWindow, state: &AppState, full: &FullProfile) {
    let mut applied = state.constraints.lock().unwrap();
    if let Some(c) = constraints_to_apply(&mut applied, constraints_for(full)) {
        let _ = w.set_min_size(Some(tauri::LogicalSize::new(c.min.0, c.min.1)));
        let _ = w.set_max_size(c.max.map(|(mw, mh)| tauri::LogicalSize::new(mw, mh)));
    }
}

/// Mini has no size constraints (a profile minimum such as DECK's 880x420
/// would otherwise clamp the mini size); the cache is reset so the restore
/// re-applies the profile's constraints.
fn clear_constraints(w: &tauri::WebviewWindow, state: &AppState) {
    let _ = w.set_min_size(None::<tauri::LogicalSize<f64>>);
    let _ = w.set_max_size(None::<tauri::LogicalSize<f64>>);
    forget_constraints(&mut state.constraints.lock().unwrap());
}

/// Pure cache logic: Some(c) = apply c now (and it is cached); None = c is
/// already applied, touch nothing.
fn constraints_to_apply(cache: &mut Option<Constraints>, want: Constraints) -> Option<Constraints> {
    if *cache == Some(want) {
        None
    } else {
        *cache = Some(want);
        Some(want)
    }
}

fn forget_constraints(cache: &mut Option<Constraints>) {
    *cache = None;
}

/// The current monitor's work area (physical px), primary as a fallback.
fn work_area(w: &tauri::WebviewWindow) -> Option<Area> {
    let m = w
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| w.primary_monitor().ok().flatten())?;
    let wa = m.work_area();
    Some(Area {
        x: wa.position.x,
        y: wa.position.y,
        w: i32::try_from(wa.size.width).unwrap_or(i32::MAX),
        h: i32::try_from(wa.size.height).unwrap_or(i32::MAX),
    })
}

fn main_window(app: &tauri::AppHandle) -> Result<tauri::WebviewWindow, String> {
    app.get_webview_window("main")
        .ok_or_else(|| "main window not found".to_string())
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
        let profile = *state.profile.lock().unwrap();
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
            clear_constraints(&w, &state);
            // the active profile's mini size (CLASSIC 400x250: the frameless
            // mini keeps its compact titlebar strip)
            let _ = w.set_size(tauri::LogicalSize::new(profile.mini.w, profile.mini.h));
        } else {
            let full = profile.full;
            // constraints first, while the window is still non-resizable
            // (skipped when unchanged — always the case for CLASSIC)
            apply_constraints(&w, &state, &full);
            let _ = w.set_resizable(full.resize != Resize::None);
            let _ = w.set_maximizable(full.resize == Resize::Both);
            // set_size is a no-op on a maximized window — leave that state first
            if w.is_maximized().unwrap_or(false) {
                let _ = w.unmaximize();
            }
            match (geom.take(), full.resize) {
                // freely resizable skin: put back exactly what was saved
                (Some(g), Resize::Both) => {
                    let _ = w.set_size(tauri::PhysicalSize::new(g.w, g.h));
                    let _ = w.set_position(tauri::PhysicalPosition::new(g.x, g.y));
                    if g.maximized {
                        let _ = w.maximize();
                    }
                }
                // fixed / height-only skin: the profile's size, saved position
                (Some(g), _) => {
                    let scale = w.scale_factor().unwrap_or(1.0);
                    let saved = tauri::PhysicalSize::new(g.w, g.h).to_logical::<f64>(scale);
                    let (tw, th) = full_target_size(&full, Some((saved.width, saved.height)));
                    let _ = w.set_size(tauri::LogicalSize::new(tw, th));
                    let _ = w.set_position(tauri::PhysicalPosition::new(g.x, g.y));
                }
                // nothing saved (unexpected): fall back to the profile's default size
                (None, _) => {
                    let (tw, th) = full_target_size(&full, None);
                    let _ = w.set_size(tauri::LogicalSize::new(tw, th));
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

/// Reads `{ profile: { full: { w, h, resize, min_w, min_h }, mini: { w, h },
/// geom?: { x, y, w, h } } }` straight from the IPC body (no serde derive
/// available in this crate). A missing or unusable `geom` is just None.
type ProfileRequest = (WindowProfile, Option<Geom>, bool);

fn parse_profile(req: &tauri::ipc::Request<'_>) -> Result<ProfileRequest, String> {
    let body = match req.body() {
        tauri::ipc::InvokeBody::Json(v) => v,
        _ => return Err("set_window_profile: expected a JSON body".into()),
    };
    let profile = body
        .get("profile")
        .ok_or("set_window_profile: missing profile")?;
    let full = profile.get("full").ok_or("profile.full missing")?;
    let mini = profile.get("mini").ok_or("profile.mini missing")?;
    macro_rules! num {
        ($o:expr, $path:literal, $k:literal) => {
            $o.get($k)
                .and_then(|x| x.as_f64())
                .ok_or(concat!("profile.", $path, ".", $k, " missing or not a number"))?
        };
    }
    let resize = full
        .get("resize")
        .and_then(|x| x.as_str())
        .ok_or("profile.full.resize missing or not a string")?;
    let (geom, maximize) = match profile.get("geom") {
        Some(g) => parse_geom_fields(
            |k| g.get(k).and_then(|x| x.as_f64()),
            |k| g.get(k).and_then(|x| x.as_bool()),
        ),
        None => (None, false),
    };
    let p = WindowProfile::new(
        num!(full, "full", "w"),
        num!(full, "full", "h"),
        resize,
        num!(full, "full", "min_w"),
        num!(full, "full", "min_h"),
        num!(mini, "mini", "w"),
        num!(mini, "mini", "h"),
    )?;
    Ok((p, geom, maximize))
}

/// Stores the active skin's window profile and applies it. In mini only the
/// mini size is re-applied (the full part is used by the next restore).
/// With a remembered `geom` (G4) its POSITION is always applied, clamped so
/// the window is fully inside the current monitor's work area, and its SIZE
/// only for resize "both" (w, h) / "height" (h), never below the profile
/// minimum. Without one, a change that grows the window pulls a right /
/// bottom edge that left the work area back onto it. `geom.maximized`
/// (resize "both") re-maximizes afterwards (N1). While MINIMIZED nothing is
/// applied: the profile is stored and applied on the next restore (N5).
/// Returns the geometry read back after applying (logical px); while
/// minimized the profile's own geometry flagged `"minimized":true`.
#[tauri::command]
fn set_window_profile(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let (profile, geom, maximize) = parse_profile(&request)?;
    let w = main_window(&app)?;
    let state = app.state::<AppState>();
    let old = std::mem::replace(&mut *state.profile.lock().unwrap(), profile);
    let minimized = w.is_minimized().unwrap_or(false);
    let mini = MINI_MODE.load(Ordering::Relaxed);
    let step = profile_step(minimized, mini, profile.full.resize, maximize, geom.is_some());
    if step == ProfileStep::Defer {
        // keep the profile stored; the window gets it on the next restore
        let mut d = state.deferred.lock().unwrap();
        let applied = d.map_or(old, |p| p.applied);
        *d = Some(Deferred { applied, geom, maximize });
        let g = deferred_geometry(&profile.full, geom, read_geometry(&w));
        return Ok(geometry_reply(g, true));
    }
    *state.deferred.lock().unwrap() = None;
    apply_profile_step(&w, &state, old, profile, geom, step);
    Ok(read_geometry(&w).response())
}

/// Restored after a deferred set_window_profile: apply it now.
fn apply_deferred(w: &tauri::WebviewWindow, state: &AppState) {
    if w.is_minimized().unwrap_or(false) {
        return;
    }
    let Some(d) = state.deferred.lock().unwrap().take() else {
        return;
    };
    let profile = *state.profile.lock().unwrap();
    let mini = MINI_MODE.load(Ordering::Relaxed);
    let step = profile_step(false, mini, profile.full.resize, d.maximize, d.geom.is_some());
    apply_profile_step(w, state, d.applied, profile, d.geom, step);
}

/// Stores nothing; applies one ProfileStep to the window. With a remembered
/// `geom` (G4) its POSITION is always applied, clamped so the window is fully
/// inside the current monitor's work area, and its SIZE only for resize
/// "both" (w, h) / "height" (h), never below the profile minimum. Without
/// one, a change that grows the window pulls a right / bottom edge that left
/// the work area back onto it. `maximize` (N1) re-maximizes afterwards.
fn apply_profile_step(
    w: &tauri::WebviewWindow,
    state: &AppState,
    old: WindowProfile,
    profile: WindowProfile,
    geom: Option<Geom>,
    step: ProfileStep,
) {
    let (maximize, center) = match step {
        ProfileStep::Defer => return,
        ProfileStep::MiniOnly => {
            if old.mini != profile.mini {
                let _ = w.set_size(tauri::LogicalSize::new(profile.mini.w, profile.mini.h));
            }
            return;
        }
        ProfileStep::Full { maximize, center } => (maximize, center),
    };

    let full = profile.full;
    let maximized = w.is_maximized().unwrap_or(false);
    if full.resize != Resize::Both && maximized {
        let _ = w.unmaximize();
    }
    let _ = w.set_resizable(full.resize != Resize::None);
    let _ = w.set_maximizable(full.resize == Resize::Both);
    apply_constraints(w, state, &full);

    if center && !maximized {
        // maximized CLASSIC without a remembered normal size: the default
        // size, centred, under the maximized window
        let (tw, th) = full_target_size(&full, None);
        let _ = w.set_size(tauri::LogicalSize::new(tw, th));
        let _ = w.center();
    } else if !(full.resize == Resize::Both && maximized) {
        // "both" keeps the user's size (and a maximized window as is), only
        // growing it up to the minimum; "none"/"height" get the profile's size.
        // A remembered geom stands in for the current size.
        let cur = read_geometry(w);
        let wanted = geom.map_or((cur.w, cur.h), |g| (g.w, g.h));
        let target = full_target_size(&full, Some(wanted));
        // the invisible frame (outer - inner), measured before resizing
        let extra = match (w.outer_size(), w.inner_size()) {
            (Ok(o), Ok(i)) => (
                (o.width as i32 - i.width as i32).max(0),
                (o.height as i32 - i.height as i32).max(0),
            ),
            _ => (0, 0),
        };
        let resized = full.resize != Resize::Both || target != (cur.w, cur.h);
        if resized {
            let _ = w.set_size(tauri::LogicalSize::new(target.0, target.1));
        }
        if let (Some(wa), Ok(pos)) = (work_area(w), w.outer_position()) {
            let scale = w.scale_factor().unwrap_or(1.0);
            let to_phys = |v: f64| (v * scale).round() as i32;
            let ow = to_phys(target.0).saturating_add(extra.0);
            let oh = to_phys(target.1).saturating_add(extra.1);
            let next = match geom {
                Some(g) => Some(clamp_onto(to_phys(g.x), to_phys(g.y), ow, oh, wa)),
                None if resized => Some(pull_back(pos.x, pos.y, ow, oh, wa)),
                None => None,
            };
            if let Some((nx, ny)) = next {
                if (nx, ny) != (pos.x, pos.y) {
                    let _ = w.set_position(tauri::PhysicalPosition::new(nx, ny));
                }
            }
        }
    }
    if maximize && !w.is_maximized().unwrap_or(false) {
        let _ = w.maximize();
    }
}

/// Current window geometry (logical px), for JS persistence.
#[tauri::command]
fn get_window_geometry(app: tauri::AppHandle) -> Result<tauri::ipc::Response, String> {
    let w = main_window(&app)?;
    let minimized = w.is_minimized().unwrap_or(false);
    Ok(geometry_reply(read_geometry(&w), minimized))
}

/// Drawers: grows/shrinks the full window's height by `delta` logical px,
/// clamped to the current monitor's work area (moving the window up when its
/// bottom would leave it) and never below the profile minimum. No-op in mini
/// or while maximized; always returns the geometry read back (logical px).
#[tauri::command]
fn set_window_height_delta(
    app: tauri::AppHandle,
    delta: f64,
) -> Result<tauri::ipc::Response, String> {
    if !delta.is_finite() {
        return Err("set_window_height_delta: delta must be a finite number".into());
    }
    let w = main_window(&app)?;
    if MINI_MODE.load(Ordering::Relaxed) || w.is_maximized().unwrap_or(false) || delta == 0.0 {
        return Ok(read_geometry(&w).response());
    }
    let state = app.state::<AppState>();
    let full = state.profile.lock().unwrap().full;
    let scale = w.scale_factor().unwrap_or(1.0);
    let (inner, outer, pos) = match (w.inner_size(), w.outer_size(), w.outer_position()) {
        (Ok(i), Ok(o), Ok(p)) => (i, o, p),
        _ => return Err("set_window_height_delta: window geometry unavailable".into()),
    };
    let to_phys = |v: f64| (v * scale).round() as i32;
    let min_h = to_phys(constraints_for(&full).min.1);
    let extra = (outer.height as i32 - inner.height as i32).max(0);
    let monitor = w
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| w.primary_monitor().ok().flatten());
    let (work_y, work_h) = match &monitor {
        Some(m) => {
            let wa = m.work_area();
            (wa.position.y, wa.size.height as i32)
        }
        // no monitor info: only the minimum applies
        None => (i32::MIN / 4, i32::MAX / 2),
    };
    let (h, y) = fit_height(
        pos.y,
        inner.height as i32,
        extra,
        phys_delta(delta, scale),
        min_h,
        work_y,
        work_h,
    );
    let _ = w.set_size(tauri::PhysicalSize::new(inner.width, h.max(1) as u32));
    if y != pos.y {
        let _ = w.set_position(tauri::PhysicalPosition::new(pos.x, y));
    }
    Ok(read_geometry(&w).response())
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

/* ---- frameless-window controls (invoked by the custom pixel titlebar) ---- */

#[tauri::command]
fn win_minimize(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.minimize();
    }
}

#[tauri::command]
fn win_toggle_maximize(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_maximized().unwrap_or(false) {
            let _ = w.unmaximize();
        } else {
            let _ = w.maximize();
        }
    }
}

/// goes through the normal close path, so close-to-tray still applies
#[tauri::command]
fn win_close(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.close();
    }
}

#[tauri::command]
fn win_set_always_on_top(app: tauri::AppHandle, on: bool) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_always_on_top(on);
    }
}

#[tauri::command]
fn set_tray_eq(app: tauri::AppHandle, on: bool) {
    TRAY_EQ.store(on, Ordering::Relaxed);
    if !on {
        if let Some(tray) = app.tray_by_id("main") {
            let _ = tray.set_icon(app.default_window_icon().cloned());
        }
    }
}

/* ---- animated tray equalizer: 4 procedural 32x32 pixel frames ---- */

fn eq_frame(i: usize) -> tauri::image::Image<'static> {
    const W: usize = 32;
    const H: usize = 32;
    let mut px = vec![0u8; W * H * 4];
    let mut put = |x: usize, y: usize, c: [u8; 4]| {
        let o = (y * W + x) * 4;
        px[o] = c[0];
        px[o + 1] = c[1];
        px[o + 2] = c[2];
        px[o + 3] = c[3];
    };
    for y in 0..H {
        for x in 0..W {
            let border = x == 0 || y == 0 || x == W - 1 || y == H - 1;
            put(x, y, if border { [16, 28, 14, 255] } else { [11, 13, 9, 255] });
        }
    }
    const HEIGHTS: [[usize; 4]; 4] = [
        [10, 18, 26, 14],
        [18, 26, 14, 22],
        [26, 14, 22, 10],
        [14, 22, 10, 18],
    ];
    for (b, bar) in HEIGHTS[i].iter().enumerate() {
        for dx in 0..4usize {
            for dy in 0..*bar {
                put(4 + b * 7 + dx, 27 - dy, [61, 255, 110, 255]);
            }
        }
    }
    tauri::image::Image::new_owned(px, W as u32, H as u32)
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
                profile: Mutex::new(WindowProfile::default()),
                constraints: Mutex::new(None),
                deferred: Mutex::new(None),
            });

            // CLASSIC's minimum (360x520) at runtime: tauri.conf.json only
            // carries the smallest minimum any skin profile needs
            if let Some(w) = app.get_webview_window("main") {
                let state = app.state::<AppState>();
                let full = state.profile.lock().unwrap().full;
                apply_constraints(&w, &state, &full);
            }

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

            // tray equalizer: swaps procedurally-drawn frames while on air
            let eq_app = app.handle().clone();
            std::thread::spawn(move || {
                let mut frame = 0usize;
                loop {
                    std::thread::sleep(Duration::from_millis(400));
                    if !TRAY_EQ.load(Ordering::Relaxed) {
                        continue;
                    }
                    if let Some(tray) = eq_app.tray_by_id("main") {
                        let _ = tray.set_icon(Some(eq_frame(frame)));
                    }
                    frame = (frame + 1) % 4;
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            // restored from minimized: a profile that arrived meanwhile (N5)
            if let WindowEvent::Resized(_) | WindowEvent::Focused(true) = event {
                if window.label() == "main" {
                    if let Some(w) = window.app_handle().get_webview_window("main") {
                        apply_deferred(&w, &window.app_handle().state::<AppState>());
                    }
                }
            }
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
            set_tray_tooltip,
            set_tray_eq,
            win_minimize,
            win_toggle_maximize,
            win_close,
            win_set_always_on_top,
            set_window_profile,
            get_window_geometry,
            set_window_height_delta
        ])
        .run(tauri::generate_context!())
        .expect("error while running RADIO-TRON 3000");
}

#[cfg(test)]
mod window_profile_tests {
    use super::*;

    #[test]
    fn default_profile_is_classic() {
        let p = WindowProfile::default();
        assert_eq!(
            p.full,
            FullProfile { w: 430.0, h: 660.0, resize: Resize::Both, min_w: 360.0, min_h: 520.0 }
        );
        assert_eq!(p.mini, MiniProfile { w: 400.0, h: 250.0 });
        // the constraints CLASSIC applies at startup = the old tauri.conf.json minimum
        assert_eq!(constraints_for(&p.full), Constraints { min: (360.0, 520.0), max: None });
        // the no-saved-geometry fallback = the old literal 430x660
        assert_eq!(full_target_size(&p.full, None), (430.0, 660.0));
        // round-trips through the validated constructor
        assert_eq!(WindowProfile::new(430.0, 660.0, "both", 360.0, 520.0, 400.0, 250.0), Ok(p));
    }

    #[test]
    fn profile_validation() {
        assert_eq!(Resize::parse("none"), Some(Resize::None));
        assert_eq!(Resize::parse("height"), Some(Resize::Height));
        assert_eq!(Resize::parse("both"), Some(Resize::Both));
        assert_eq!(Resize::parse("BOTH"), None);
        assert!(WindowProfile::new(880.0, 420.0, "diagonal", 880.0, 420.0, 400.0, 110.0).is_err());
        assert!(WindowProfile::new(f64::NAN, 420.0, "none", 880.0, 420.0, 400.0, 110.0).is_err());
        assert!(WindowProfile::new(880.0, 0.0, "none", 880.0, 420.0, 400.0, 110.0).is_err());
        assert!(WindowProfile::new(880.0, 420.0, "none", 880.0, 420.0, 400.0, -1.0).is_err());
        assert!(WindowProfile::new(99999.0, 420.0, "none", 880.0, 420.0, 400.0, 110.0).is_err());
        assert!(WindowProfile::new(440.0, 28.0, "none", 440.0, 28.0, 440.0, 28.0).is_ok());
    }

    #[test]
    fn constraints_per_resize_mode() {
        let none = FullProfile { w: 880.0, h: 420.0, resize: Resize::None, min_w: 1.0, min_h: 1.0 };
        assert_eq!(constraints_for(&none), Constraints { min: (880.0, 420.0), max: None });
        let height = FullProfile { w: 500.0, h: 600.0, resize: Resize::Height, min_w: 300.0, min_h: 400.0 };
        // width pinned: min_w == max_w == w, whatever min_w says
        assert_eq!(constraints_for(&height), Constraints { min: (500.0, 400.0), max: Some((500.0, TALL)) });
    }

    #[test]
    fn target_sizes() {
        let none = FullProfile { w: 880.0, h: 420.0, resize: Resize::None, min_w: 880.0, min_h: 420.0 };
        assert_eq!(full_target_size(&none, Some((1200.0, 900.0))), (880.0, 420.0));
        assert_eq!(full_target_size(&none, None), (880.0, 420.0));

        let height = FullProfile { w: 500.0, h: 600.0, resize: Resize::Height, min_w: 500.0, min_h: 400.0 };
        assert_eq!(full_target_size(&height, Some((900.0, 700.0))), (500.0, 700.0)); // keeps height
        assert_eq!(full_target_size(&height, Some((900.0, 300.0))), (500.0, 400.0)); // up to min
        assert_eq!(full_target_size(&height, None), (500.0, 600.0));

        let both = WindowProfile::default().full;
        assert_eq!(full_target_size(&both, Some((800.0, 900.0))), (800.0, 900.0)); // keeps size
        assert_eq!(full_target_size(&both, Some((200.0, 900.0))), (360.0, 900.0)); // clamps to min
        assert_eq!(full_target_size(&both, Some((400.0, 250.0))), (400.0, 520.0));
    }

    #[test]
    fn height_delta_math() {
        // work area y 0..1040 (taskbar 40 px), no frame
        // plain grow, fits
        assert_eq!(fit_height(100, 420, 0, 260, 420, 0, 1040), (680, 100));
        // shrink back
        assert_eq!(fit_height(100, 680, 0, -260, 420, 0, 1040), (420, 100));
        // never below min
        assert_eq!(fit_height(100, 420, 0, -500, 420, 0, 1040), (420, 100));
        // bottom would leave the work area: move up so it fits exactly
        assert_eq!(fit_height(600, 420, 0, 260, 420, 0, 1040), (680, 360));
        // taller than the work area: clamp to it, top pinned to work_y
        assert_eq!(fit_height(600, 900, 0, 400, 420, 0, 1040), (1040, 0));
        // invisible frame counts against the work area
        assert_eq!(fit_height(0, 900, 16, 400, 420, 0, 1040), (1024, 0));
        // secondary monitor with an offset work area
        assert_eq!(fit_height(1500, 420, 0, 260, 420, 1080, 1040), (680, 1440));
        // work area smaller than the minimum: minimum wins, top pinned
        assert_eq!(fit_height(50, 420, 0, 100, 600, 0, 500), (600, 0));
        // window above the work area top is left where it is when it fits
        assert_eq!(fit_height(-20, 420, 0, 10, 420, 0, 1040), (430, -20));
    }

    #[test]
    fn height_delta_huge_values_do_not_overflow() {
        // before the fix: inner_h + delta overflowed i32 (debug panic)
        let (h, y) = fit_height(100, 420, 0, i32::MAX, 420, 0, 1040);
        assert_eq!((h, y), (1040, 0));
        let (h, y) = fit_height(100, 420, 0, i32::MIN, 420, 0, 1040);
        assert_eq!((h, y), (420, 100));
    }

    #[test]
    fn phys_delta_clamps_huge_and_nan() {
        assert_eq!(phys_delta(260.0, 1.5), 390);
        assert_eq!(phys_delta(f64::MAX, 1.0), MAX_DIM as i32);
        assert_eq!(phys_delta(-f64::MAX, 1.0), -(MAX_DIM as i32));
        assert_eq!(phys_delta(f64::NAN, 1.0), 0);
        assert_eq!(phys_delta(f64::INFINITY, 2.0), 2 * MAX_DIM as i32);
        assert_eq!(phys_delta(100.0, f64::NAN), 100); // bad scale -> 1
        // end to end: f64::MAX / -f64::MAX / NaN through the drawer math
        assert_eq!(fit_height(100, 420, 0, phys_delta(f64::MAX, 1.0), 420, 0, 1040), (1040, 0));
        assert_eq!(fit_height(100, 420, 0, phys_delta(-f64::MAX, 1.0), 420, 0, 1040), (420, 100));
        assert_eq!(fit_height(100, 420, 0, phys_delta(f64::NAN, 1.0), 420, 0, 1040), (420, 100));
        // "no monitor" sentinels + extreme inputs stay overflow-free
        let _ = fit_height(i32::MAX, i32::MAX, i32::MAX, i32::MAX, 0, i32::MIN / 4, i32::MAX / 2);
        let _ = fit_height(i32::MIN, 0, i32::MAX, i32::MIN, i32::MIN, i32::MIN, i32::MAX);
    }

    #[test]
    fn remembered_geometry_clamps_onto_work_area() {
        let wa = Area { x: 0, y: 0, w: 1920, h: 1040 };
        // fits: unchanged
        assert_eq!(clamp_onto(120, 80, 500, 700, wa), (120, 80));
        // off the right / bottom: pulled in so the whole window shows
        assert_eq!(clamp_onto(1700, 600, 500, 700, wa), (1420, 340));
        // off the left / top (e.g. a monitor that is gone): pulled in
        assert_eq!(clamp_onto(-3000, -50, 500, 700, wa), (0, 0));
        // larger than the work area: top-left pinned
        assert_eq!(clamp_onto(300, 300, 2400, 1200, wa), (0, 0));
        // secondary monitor with an offset work area
        let wa2 = Area { x: 1920, y: 0, w: 2560, h: 1400 };
        assert_eq!(clamp_onto(100, 100, 880, 420, wa2), (1920, 100));
        assert_eq!(clamp_onto(4400, 1300, 880, 420, wa2), (3600, 980));
        // extreme values never overflow
        let _ = clamp_onto(i32::MAX, i32::MIN, i32::MAX, i32::MAX, Area { x: i32::MIN, y: i32::MAX, w: i32::MAX, h: i32::MAX });
    }

    #[test]
    fn widened_window_pulled_back_on_screen() {
        let wa = Area { x: 0, y: 0, w: 1920, h: 1040 };
        // CLASSIC 430 wide at x=1400 -> DECK 880: right edge 2280 > 1920
        assert_eq!(pull_back(1400, 100, 880, 420, wa), (1040, 100));
        // bottom edge too
        assert_eq!(pull_back(100, 900, 880, 420, wa), (100, 620));
        // fits: untouched, and a window parked off the left/top stays put
        assert_eq!(pull_back(100, 100, 880, 420, wa), (100, 100));
        assert_eq!(pull_back(-200, -10, 880, 420, wa), (-200, -10));
        // wider than the area: left edge at the area's left
        assert_eq!(pull_back(500, 0, 2400, 420, wa), (0, 0));
    }

    #[test]
    fn geom_validation_and_target_size() {
        assert_eq!(Geom::new(120.0, -8.0, 500.0, 700.0), Some(Geom { x: 120.0, y: -8.0, w: 500.0, h: 700.0 }));
        assert_eq!(Geom::new(f64::NAN, 0.0, 500.0, 700.0), None);
        assert_eq!(Geom::new(0.0, 0.0, 0.0, 700.0), None);
        assert_eq!(Geom::new(1e9, 0.0, 500.0, 700.0), None);
        // CLASSIC (both): the remembered size, never below 360x520
        let classic = WindowProfile::default().full;
        assert_eq!(full_target_size(&classic, Some((500.0, 700.0))), (500.0, 700.0));
        assert_eq!(full_target_size(&classic, Some((200.0, 300.0))), (360.0, 520.0));
        // height: only h from geom; none: the profile's size
        let height = FullProfile { w: 440.0, h: 596.0, resize: Resize::Height, min_w: 440.0, min_h: 596.0 };
        assert_eq!(full_target_size(&height, Some((900.0, 800.0))), (440.0, 800.0));
        let none = FullProfile { w: 880.0, h: 420.0, resize: Resize::None, min_w: 880.0, min_h: 420.0 };
        assert_eq!(full_target_size(&none, Some((500.0, 700.0))), (880.0, 420.0));
    }

    #[test]
    fn constraint_cache_mini_round_trip() {
        let classic = constraints_for(&WindowProfile::default().full);
        let mut cache = None;
        // startup: CLASSIC's minimum applied once
        assert_eq!(constraints_to_apply(&mut cache, classic), Some(classic));
        // re-applying an unchanged profile touches nothing
        assert_eq!(constraints_to_apply(&mut cache, classic), None);
        // entering mini clears the constraints and the cache …
        forget_constraints(&mut cache);
        assert_eq!(cache, None);
        // … so restore re-applies them: CLASSIC ends with min 360x520
        assert_eq!(constraints_to_apply(&mut cache, classic), Some(classic));
        assert_eq!(cache.map(|c| c.min), Some((360.0, 520.0)));
        assert_eq!(cache.map(|c| c.max), Some(None));
        // a DECK-like profile in between: switch, mini, restore, back to CLASSIC
        let deck = constraints_for(&FullProfile { w: 880.0, h: 420.0, resize: Resize::None, min_w: 880.0, min_h: 420.0 });
        assert_eq!(constraints_to_apply(&mut cache, deck), Some(deck));
        forget_constraints(&mut cache);
        assert_eq!(constraints_to_apply(&mut cache, deck), Some(deck));
        assert_eq!(constraints_to_apply(&mut cache, classic), Some(classic));
        assert_eq!(cache.map(|c| c.min), Some((360.0, 520.0)));
    }

    #[test]
    fn geometry_json() {
        let g = AppliedGeometry { w: 430.0, h: 659.999_999, x: -0.0, y: 12.346, mini: false, maximized: true };
        assert_eq!(g.to_json(), r#"{"w":430,"h":660,"x":0,"y":12.35,"mini":false,"maximized":true}"#);
        let g = AppliedGeometry { w: f64::NAN, h: f64::INFINITY, x: -8.0, y: 1.5, mini: true, maximized: false };
        assert_eq!(g.to_json(), r#"{"w":0,"h":0,"x":-8,"y":1.5,"mini":true,"maximized":false}"#);
    }
}

/* T6.1 final review fixes N1 (re-maximize CLASSIC) + N5 (minimized window) */
#[cfg(test)]
mod final_fix_tests {
    use super::*;

    fn fields(
        pairs: &'static [(&'static str, f64)],
        max: Option<bool>,
    ) -> (impl Fn(&str) -> Option<f64>, impl Fn(&str) -> Option<bool>) {
        (
            move |k: &str| pairs.iter().find(|(n, _)| *n == k).map(|(_, v)| *v),
            move |k: &str| if k == "maximized" { max } else { None },
        )
    }

    #[test]
    fn geom_maximized_flag_parsing() {
        let xywh: &[(&str, f64)] = &[("x", 120.0), ("y", 80.0), ("w", 500.0), ("h", 700.0)];
        let (n, f) = fields(xywh, Some(true));
        assert_eq!(parse_geom_fields(n, f), (Some(Geom { x: 120.0, y: 80.0, w: 500.0, h: 700.0 }), true));
        // plain geometry, flag absent / false
        let (n, f) = fields(xywh, None);
        assert!(!parse_geom_fields(n, f).1);
        let (n, f) = fields(xywh, Some(false));
        assert!(!parse_geom_fields(n, f).1);
        // maximized with no normal geometry: flag only
        let (n, f) = fields(&[], Some(true));
        assert_eq!(parse_geom_fields(n, f), (None, true));
        // unusable size: geometry dropped, flag kept
        let (n, f) = fields(&[("x", 1.0), ("y", 2.0), ("w", f64::NAN), ("h", 700.0)], Some(true));
        assert_eq!(parse_geom_fields(n, f), (None, true));
    }

    #[test]
    fn profile_step_decisions() {
        use ProfileStep::*;
        // N5: minimized defers everything, whatever else is asked
        assert_eq!(profile_step(true, false, Resize::None, false, true), Defer);
        assert_eq!(profile_step(true, true, Resize::Both, true, false), Defer);
        assert_eq!(profile_step(false, true, Resize::Both, true, true), MiniOnly);
        // N1: re-maximize only for "both"; centred default when no geometry
        assert_eq!(profile_step(false, false, Resize::Both, true, true), Full { maximize: true, center: false });
        assert_eq!(profile_step(false, false, Resize::Both, true, false), Full { maximize: true, center: true });
        assert_eq!(profile_step(false, false, Resize::None, true, false), Full { maximize: false, center: false });
        assert_eq!(profile_step(false, false, Resize::Height, true, true), Full { maximize: false, center: false });
        assert_eq!(profile_step(false, false, Resize::Both, false, false), Full { maximize: false, center: false });
    }

    #[test]
    fn minimized_reply_is_the_profile_geometry_flagged() {
        // Windows: a minimized window reads 0x0 at -32000
        let last = AppliedGeometry { w: 0.0, h: 0.0, x: -32000.0, y: -32000.0, mini: false, maximized: false };
        let deck = FullProfile { w: 880.0, h: 420.0, resize: Resize::None, min_w: 880.0, min_h: 420.0 };
        let g = deferred_geometry(&deck, None, last);
        assert_eq!((g.w, g.h), (880.0, 420.0));
        assert_eq!(
            minimized_json(g),
            r#"{"w":880,"h":420,"x":-32000,"y":-32000,"mini":false,"maximized":false,"minimized":true}"#
        );
        let classic = WindowProfile::default().full;
        let geom = Geom { x: 120.0, y: 80.0, w: 500.0, h: 700.0 };
        let g = deferred_geometry(&classic, Some(geom), last);
        assert_eq!((g.w, g.h, g.x, g.y), (500.0, 700.0, 120.0, 80.0));
    }
}
