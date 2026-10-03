use tauri_plugin_fs::FsExt;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            // Allow reading any path so users can open RAW files from anywhere on disk.
            app.fs_scope().allow_directory("/", true);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
