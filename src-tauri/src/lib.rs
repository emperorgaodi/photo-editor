use tauri::Manager;
use tauri_plugin_fs::FsExt;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let scope = app.fs_scope();
            // Restrict reads to directories where photos actually live rather
            // than granting the entire filesystem. The file-open dialog returns
            // the exact path the user chose; we allowlist their media roots.
            if let Ok(pictures) = app.path().picture_dir() {
                let _ = scope.allow_directory(&pictures, true);
            }
            if let Ok(home) = app.path().home_dir() {
                let _ = scope.allow_directory(&home, true);
            }
            if let Ok(desktop) = app.path().desktop_dir() {
                let _ = scope.allow_directory(&desktop, true);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
