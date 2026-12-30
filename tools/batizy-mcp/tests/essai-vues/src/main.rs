// Essai isolé : fenêtre hors de l'écran + VRAI module des vues ; dossier DOSSIZY_NAVIGATEUR à part
mod atelier { pub(crate) fn lire_json(p: &std::path::Path) -> Option<serde_json::Value> { serde_json::from_str(std::fs::read_to_string(p).ok()?.trim_start_matches('\u{feff}')).ok() } }
mod atelier_outils { pub(crate) fn racine_outils() -> Result<std::path::PathBuf, String> { Err("essai".into()) } }
#[path = "../../../../../src-tauri/src/atelier_navigateur_vue.rs"]
#[allow(dead_code)]
mod atelier_navigateur_vue;
fn main() {
    let d = std::path::PathBuf::from(std::env::var("DOSSIZY_NAVIGATEUR").expect("DOSSIZY_NAVIGATEUR obligatoire"));
    tauri::Builder::default().setup(move |app| {
        tauri::WindowBuilder::new(app, "main").position(-20000.0, -20000.0).inner_size(1400.0, 900.0).skip_taskbar(true).focused(false).build()?;
        let h = app.handle().clone();
        atelier_navigateur_vue::demarrer(h.clone());
        // état des vues écrit chaque demi-seconde ; « archiver.txt » = dossier à archiver
        std::thread::spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_millis(500));
            let v = atelier_navigateur_vue::atelier_navigateur_vues(h.clone());
            let _ = std::fs::write(d.join("vues.json"), serde_json::to_string(&v).unwrap());
            if let Ok(id) = std::fs::read_to_string(d.join("archiver.txt")) { let _ = std::fs::remove_file(d.join("archiver.txt")); atelier_navigateur_vue::fermer_dossier(&h, id.trim()); }
        });
        Ok(())
    }).run(tauri::generate_context!()).unwrap();
}
