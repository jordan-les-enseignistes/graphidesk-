//! DossIzy — navigateur dédié (Jordan, 15/12/2026) : comptes de navigateur du graphiste (un compte = ses connexions à un site :
//! fournisseur, FreshProcess, Dolibarr…). Tout le travail est dans le connecteur (`navigateur-moteur.mjs`) : registre, profils
//! isolés, lancement de Chrome / Edge. Ici, seulement le relais depuis l'onglet « Navigateur » des réglages.
use serde_json::Value;
use std::io::Read;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::{Duration, Instant};

const ACTIONS: &[&str] = &["lister", "modeles", "ajouter", "modifier", "supprimer", "ouvrir", "fermer", "navigateur", "fp_taches", "fp_projet"];

fn moteur() -> PathBuf {
    crate::atelier_outils::outil("connecteur")
        .unwrap_or_else(|| crate::atelier_claude::depot().join("tools").join("batizy-mcp"))
        .join("navigateur-moteur.mjs")
}

fn executer(action: &str, arg: Option<&str>) -> Result<Value, String> {
    let script = moteur();
    if !script.is_file() {
        return Err("le connecteur DossIzy n'a pas encore le navigateur : mets à jour les outils (Réglages > Outils)".into());
    }
    let node = crate::atelier_outils::outil("node").unwrap_or_else(|| PathBuf::from("node"));
    let mut c = crate::atelier_claude::commande(&node);
    c.arg(&script).arg(action);
    if let Some(a) = arg { c.arg(a); }
    for (k, v) in crate::atelier_outils::environnement() { c.env(k, v); }
    c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    if let Some(d) = script.parent() { c.current_dir(d); }
    let mut enfant = c.spawn().map_err(|e| format!("lancement du navigateur impossible : {e}"))?;
    let (mut so, mut se) = (enfant.stdout.take().unwrap(), enfant.stderr.take().unwrap());
    let lo = std::thread::spawn(move || { let mut s = String::new(); let _ = so.read_to_string(&mut s); s });
    let le = std::thread::spawn(move || { let mut s = String::new(); let _ = se.read_to_string(&mut s); s });
    let debut = Instant::now();
    loop {
        if enfant.try_wait().map_err(|e| e.to_string())?.is_some() { break; }
        // lecture d'un projet FreshProcess (notes, pièces jointes téléchargées) : jusqu'à 3 minutes
        let limite = if action.starts_with("fp_") { 180 } else { 60 };
        if debut.elapsed() > Duration::from_secs(limite) { let _ = enfant.kill(); return Err(format!("le navigateur ne répond pas (plus de {} s)", limite)); }
        std::thread::sleep(Duration::from_millis(100));
    }
    let (sortie, erreurs) = (lo.join().unwrap_or_default(), le.join().unwrap_or_default());
    let v: Value = serde_json::from_str(sortie.trim())
        .map_err(|_| format!("réponse illisible du navigateur : {}", if erreurs.trim().is_empty() { sortie.trim() } else { erreurs.trim() }))?;
    if let Some(e) = v.get("erreur").and_then(Value::as_str) { return Err(e.to_string()); }
    Ok(v)
}

/// `action` : lister | modeles | ajouter (arg = JSON du compte) | modifier (arg = JSON) | supprimer (arg = id) | ouvrir (arg = id) | fermer (arg = id)
#[tauri::command]
pub async fn atelier_navigateur(action: String, arg: Option<String>) -> Result<Value, String> {
    if !ACTIONS.contains(&action.as_str()) { return Err(format!("action inconnue : {action}")); }
    tauri::async_runtime::spawn_blocking(move || executer(&action, arg.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}
