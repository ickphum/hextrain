use std::fs;

#[tauri::command]
fn write_scad(heights: Vec<i32>, sidelen: i32) -> Result<(), String> {
    let heights_str = heights.iter()
        .map(|h| h.to_string())
        .collect::<Vec<_>>()
        .join(",");
    
    let content = format!(
        "include <terrain.scad>;\nheights = [{}];\nhexTerrain( heights, {}, -1 );\n",
        heights_str, sidelen
    );
    
    fs::write("/home/ikm/git/geo/hextrain.scad", content)
        .map_err(|e| e.to_string())
}

// Used by Open / Save / Save As in the app: the dialog plugin picks the path,
// these read and write it. They aren't subject to the fs plugin's path scope.
#[tauri::command]
fn save_terrain(path: String, contents: String) -> Result<(), String> {
    fs::write(&path, contents)
        .map_err(|e| format!("{}: {}", path, e))
}

#[tauri::command]
fn load_terrain(path: String) -> Result<String, String> {
    fs::read_to_string(&path)
        .map_err(|e| format!("{}: {}", path, e))
}

fn main() {
    tauri::Builder::default()
        .plugin( tauri_plugin_dialog::init() )
        .invoke_handler(tauri::generate_handler![write_scad, save_terrain, load_terrain])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}