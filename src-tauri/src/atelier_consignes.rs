//! DossIzy — consignes COMMUNES à toute l'équipe (Jordan, 11/12/2026 : « rien dans mon profil, des règles communes à tous »).
//!
//! La source de vérité est la table Supabase `dossizy_consignes` (méthode, recettes de FAB, scripts, images d'exemple).
//! GraphiDesk en tient une copie sur chaque poste, `<racine>\_consignes\`, lue par l'IA à la place du skill du profil Claude.
//! Les règles que l'IA apprend sont déposées par le connecteur dans `<racine>\_propositions\*.json` ; GraphiDesk (connecté)
//! les envoie en base « proposée », et Jordan les valide dans Réglages. Une proposition ne bloque jamais un dossier.
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

use crate::atelier::racine;

/// Extensions copiées telles quelles (texte) ; les images d'exemple voyagent en base64
const TEXTE: [&str; 9] = ["md", "txt", "js", "jsx", "py", "ts", "mjs", "html", "json"];
const IMAGE: [&str; 3] = ["png", "jpg", "jpeg"];
const PREFIXE_B64: &str = "base64:";

#[derive(Serialize, Deserialize, Clone)]
pub struct FichierConsigne { pub chemin: String, pub contenu: String }

fn dossier_consignes() -> Result<PathBuf, String> { Ok(racine()?.join("_consignes")) }
fn dossier_propositions() -> Result<PathBuf, String> { Ok(racine()?.join("_propositions")) }

/// Chemin relatif sûr (lettres, chiffres, _ . - /), jamais de remontée
fn chemin_sur(c: &str) -> bool {
    !c.is_empty() && !c.contains("..") && !c.starts_with('/')
        && c.chars().all(|x| x.is_ascii_alphanumeric() || "_./-".contains(x))
}

fn extension(p: &Path) -> String { p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default() }

/// Lit un dossier de consignes (texte tel quel, BOM compris ; images en base64)
fn lire_dossier(base: &Path) -> Vec<FichierConsigne> {
    fn parcourir(base: &Path, d: &Path, v: &mut Vec<FichierConsigne>) {
        let Ok(rd) = fs::read_dir(d) else { return };
        for e in rd.flatten() {
            let p = e.path();
            let nom = e.file_name().to_string_lossy().to_string();
            if nom.starts_with('.') || nom == "__pycache__" || nom == "node_modules" { continue; }
            if p.is_dir() { parcourir(base, &p, v); continue; }
            let Ok(rel) = p.strip_prefix(base) else { continue };
            let chemin = rel.to_string_lossy().replace('\\', "/");
            if !chemin_sur(&chemin) { continue; }
            let ext = extension(&p);
            let contenu = if TEXTE.contains(&ext.as_str()) {
                match fs::read(&p) { Ok(o) => String::from_utf8_lossy(&o).to_string(), Err(_) => continue }
            } else if IMAGE.contains(&ext.as_str()) {
                match fs::read(&p) { Ok(o) => format!("{PREFIXE_B64}{}", base64::engine::general_purpose::STANDARD.encode(o)), Err(_) => continue }
            } else { continue };
            v.push(FichierConsigne { chemin, contenu });
        }
    }
    let mut v = vec![];
    parcourir(base, base, &mut v);
    v.sort_by(|a, b| a.chemin.cmp(&b.chemin));
    v
}

/// Consignes du profil Claude de CE poste (`~\.claude\skills\dossier-auto-bat`) : sert UNE fois, à l'import initial par Jordan
#[tauri::command]
pub fn atelier_consignes_du_poste() -> Result<Vec<FichierConsigne>, String> {
    let profil = std::env::var("USERPROFILE").map_err(|_| "Variable USERPROFILE introuvable".to_string())?;
    let d = Path::new(&profil).join(".claude").join("skills").join("dossier-auto-bat");
    if !d.join("SKILL.md").exists() { return Err("Aucune consigne DossIzy sur ce poste (skill dossier-auto-bat absent)".into()); }
    Ok(lire_dossier(&d))
}

/// Empreinte de la copie locale (vide si aucune copie)
#[tauri::command]
pub fn atelier_consignes_empreinte() -> Result<String, String> {
    Ok(fs::read_to_string(dossier_consignes()?.join(".empreinte")).unwrap_or_default().trim().to_string())
}

fn ecrire_fichiers(d: &Path, fichiers: &[FichierConsigne]) -> Result<(), String> {
    for f in fichiers {
        if !chemin_sur(&f.chemin) { return Err(format!("Chemin de consigne refusé : {}", f.chemin)); }
        let p = d.join(&f.chemin);
        if let Some(parent) = p.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
        let octets = match f.contenu.strip_prefix(PREFIXE_B64) {
            Some(b) if IMAGE.contains(&extension(&p).as_str()) =>
                base64::engine::general_purpose::STANDARD.decode(b).map_err(|e| format!("{} : {e}", f.chemin))?,
            _ => f.contenu.as_bytes().to_vec(),
        };
        fs::write(&p, octets).map_err(|e| format!("{} : {e}", f.chemin))?;
    }
    Ok(())
}

/// Remplace la copie locale par les consignes de la base. Écrit d'abord à côté, puis bascule : l'IA ne lit jamais une copie
/// à moitié écrite. Si la bascule est impossible (un fichier ouvert), mise à jour fichier par fichier + retrait des anciens.
#[tauri::command]
pub fn atelier_consignes_ecrire(fichiers: Vec<FichierConsigne>, empreinte: String) -> Result<usize, String> {
    if fichiers.is_empty() || !fichiers.iter().any(|f| f.chemin == "SKILL.md") {
        return Err("Consignes incomplètes (SKILL.md absent) : copie précédente gardée".into());
    }
    let d = dossier_consignes()?;
    let neuf = d.with_file_name("_consignes.nouveau");
    let ancien = d.with_file_name("_consignes.ancien");
    let _ = fs::remove_dir_all(&neuf);
    let _ = fs::remove_dir_all(&ancien);
    ecrire_fichiers(&neuf, &fichiers)?;
    fs::write(neuf.join(".empreinte"), &empreinte).map_err(|e| e.to_string())?;
    let bascule = if d.exists() { fs::rename(&d, &ancien).is_ok() && fs::rename(&neuf, &d).is_ok() } else { fs::rename(&neuf, &d).is_ok() };
    if bascule {
        let _ = fs::remove_dir_all(&ancien);
    } else {
        if !d.exists() && ancien.exists() { let _ = fs::rename(&ancien, &d); }
        ecrire_fichiers(&d, &fichiers)?;
        let gardes: std::collections::HashSet<String> = fichiers.iter().map(|f| f.chemin.clone()).collect();
        for f in lire_dossier(&d) { if !gardes.contains(&f.chemin) { let _ = fs::remove_file(d.join(&f.chemin)); } }
        fs::write(d.join(".empreinte"), &empreinte).map_err(|e| e.to_string())?;
        let _ = fs::remove_dir_all(&neuf);
    }
    Ok(fichiers.len())
}

/// Préférences PERSONNELLES du graphiste (ses règles « juste pour moi », validées par lui) : copie locale lue par l'IA,
/// en complément des consignes de l'équipe (Jordan, 11/12/2026). Texte vide = fichier retiré.
#[tauri::command]
pub fn atelier_preferences_ecrire(texte: String) -> Result<(), String> {
    let f = racine()?.join("_preferences.md");
    if texte.trim().is_empty() { let _ = fs::remove_file(&f); return Ok(()); }
    fs::create_dir_all(racine()?).map_err(|e| e.to_string())?;
    let tmp = f.with_extension("md.tmp");
    fs::write(&tmp, texte).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &f).map_err(|e| e.to_string())
}

/// Laissez-passer du relais Street View (Jordan, 12/12/2026) : adresse du serveur + jeton de session du compte GraphiDesk
/// connecté (valable une heure, renouvelé chaque minute par GraphiDesk). La clé Google, elle, reste sur le serveur.
#[tauri::command]
pub fn atelier_session_ecrire(contenu: Value) -> Result<(), String> {
    let f = racine()?.join("_session.json");
    fs::create_dir_all(racine()?).map_err(|e| e.to_string())?;
    crate::atelier::ecrire_json(&f, &contenu)
}

#[derive(Serialize)]
pub struct Proposition { pub nom: String, pub contenu: Value }

/// Règles proposées par l'IA et pas encore envoyées en base
#[tauri::command]
pub fn atelier_propositions_lire() -> Result<Vec<Proposition>, String> {
    let d = dossier_propositions()?;
    let Ok(rd) = fs::read_dir(&d) else { return Ok(vec![]) };
    let mut v: Vec<Proposition> = rd.flatten()
        .filter(|e| e.path().is_file() && extension(&e.path()) == "json")
        .filter_map(|e| Some(Proposition { nom: e.file_name().to_string_lossy().to_string(), contenu: crate::atelier::lire_json(&e.path())? }))
        .collect();
    v.sort_by(|a, b| a.nom.cmp(&b.nom));
    Ok(v)
}

/// Proposition envoyée en base : rangée dans `_propositions\envoyees\` (trace locale, jamais renvoyée)
#[tauri::command]
pub fn atelier_proposition_envoyee(nom: String) -> Result<(), String> {
    if !chemin_sur(&nom) || nom.contains('/') { return Err(format!("Nom refusé : {nom}")); }
    let d = dossier_propositions()?;
    let faites = d.join("envoyees");
    fs::create_dir_all(&faites).map_err(|e| e.to_string())?;
    fs::rename(d.join(&nom), faites.join(&nom)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chemins_refuses() {
        assert!(chemin_sur("fab/01_COMMUN.md"));
        assert!(!chemin_sur("../x.md"));
        assert!(!chemin_sur("/x.md"));
        assert!(!chemin_sur("a\\b.md"));
        assert!(!chemin_sur(""));
    }

    #[test]
    fn aller_retour_texte_et_image() {
        let base = std::env::temp_dir().join("dossizy_consignes_test");
        let _ = fs::remove_dir_all(&base);
        let fichiers = vec![
            FichierConsigne { chemin: "SKILL.md".into(), contenu: "\u{feff}# Règles\r\nété".into() },
            FichierConsigne { chemin: "exemples/a.png".into(), contenu: format!("{PREFIXE_B64}{}", base64::engine::general_purpose::STANDARD.encode([137u8, 80, 78, 71, 0, 255])) },
        ];
        ecrire_fichiers(&base, &fichiers).unwrap();
        let relus = lire_dossier(&base);
        assert_eq!(relus.len(), 2);
        assert_eq!(relus.iter().find(|f| f.chemin == "SKILL.md").unwrap().contenu, "\u{feff}# Règles\r\nété");
        assert_eq!(fs::read(base.join("exemples/a.png")).unwrap(), vec![137u8, 80, 78, 71, 0, 255]);
        let _ = fs::remove_dir_all(&base);
    }
}
