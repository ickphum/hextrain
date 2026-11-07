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

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![write_scad])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}