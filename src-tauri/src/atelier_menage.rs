//! BATizy Atelier : place disque. Un dossier de test (Lourdes) prenait 358 Mo sur le PC : journaux de l'IA pleins d'images
//! en base64 (75 Mo), aperçus (38 Mo), fichiers de travail (224 Mo : versions intermédiaires, rendus du simulateur).
//!   - au fil de l'eau : chaque journal de tour terminé est ALLÉGÉ (images base64 retirées, texte gardé : la mesure des temps
//!     et le résultat sont déjà rangés dans etat.json) ;
//!   - à l'archivage d'un dossier : travail\, sources\, dossier_extrait\, scripts\, journaux et aperçus qui ne sont plus
//!     affichés sont supprimés ; restent la conversation (session.json, entrées, photos) et les aperçus des livrables.
//! Les livrables eux-mêmes sont dans le dossier client (Y:/Z:) : jamais touchés ici.
use crate::atelier::dossier;
use std::fs;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// Taille d'un dossier (octets)
pub(crate) fn taille(p: &Path) -> u64 {
    let Ok(m) = fs::symlink_metadata(p) else { return 0 };
    if m.is_file() { return m.len(); }
    if !m.is_dir() { return 0; }
    fs::read_dir(p).map(|rd| rd.flatten().map(|e| taille(&e.path())).sum()).unwrap_or(0)
}

/// Retire d'une ligne de journal les longues chaînes base64 (`"data":"…"` des images) ; le reste est gardé tel quel
fn sans_images(ligne: &str) -> String {
    const CLE: &str = "\"data\":\"";
    let mut out = String::with_capacity(ligne.len().min(4096));
    let mut reste = ligne;
    while let Some(i) = reste.find(CLE) {
        let debut = i + CLE.len();
        out.push_str(&reste[..debut]);
        let apres = &reste[debut..];
        let fin = apres.find('"').unwrap_or(apres.len());
        if fin > 2000 { out.push_str("(image retirée)"); } else { out.push_str(&apres[..fin]); }
        reste = &apres[fin..];
    }
    out.push_str(reste);
    out
}

/// Allège un journal de tour terminé ; renvoie les octets gagnés
pub(crate) fn alleger_journal(p: &Path) -> u64 {
    let Ok(t) = fs::read_to_string(p) else { return 0 };
    let avant = t.len() as u64;
    let nouveau: String = t.lines().map(sans_images).collect::<Vec<_>>().join("\n");
    if (nouveau.len() as u64) >= avant { return 0; }
    let tmp = p.with_extension("jsonl.tmp");
    if fs::write(&tmp, &nouveau).is_err() || fs::rename(&tmp, p).is_err() { let _ = fs::remove_file(&tmp); return 0; }
    avant - nouveau.len() as u64
}

/// Ferme, en arrière-plan, les processus ORPHELINS lancés depuis `depuis_ms` (ex. le serveur vite du simulateur lancé
/// en tâche de fond par l'IA : son tour est fini, il reste et bloque `travail\sim`). Orphelin = son parent n'existe plus ;
/// seuls node, bash, python, cmd, powershell et esbuild lancés pour l'IA (vite, simulateur, shells de l'IA, BATizy) sont visés
/// — jamais un programme de l'utilisateur. Les processus d'un tour en cours ont encore leur
/// parent (l'IA, le connecteur) : ils ne sont jamais touchés.
pub(crate) fn tuer_orphelins(depuis_ms: u64) {
    if depuis_ms == 0 { return; }
    let script = format!(
        "$d=[DateTimeOffset]::FromUnixTimeMilliseconds({depuis_ms}).LocalDateTime; if (-not $d) {{ exit }};\
         $t=Get-CimInstance Win32_Process; $ids=@{{}}; $t|%{{$ids[[int]$_.ProcessId]=1}};\
         $t|?{{$_.CreationDate -ge $d -and -not $ids[[int]$_.ParentProcessId] -and \
         @('node.exe','bash.exe','python.exe','cmd.exe','powershell.exe','esbuild.exe') -contains $_.Name.ToLower() -and \n         $_.CommandLine -match 'vite|simulateur|shell-snapshots|batizy|GraphiDesk'}}|\
         %{{taskkill /PID $_.ProcessId /T /F | Out-Null}}");
    let _ = crate::atelier_claude::commande(Path::new("powershell.exe"))
        .args(["-NoProfile", "-NonInteractive", "-Command", &script]).spawn();
}

/// Archivage : ne garde QUE le texte de la conversation (demande, état des étapes, actions, temps mesurés) — quelques
/// centaines de Ko — et ALLÈGE la conversation de l'IA (images retirées, tout le texte gardé : reprenable). Travail, sources, scripts, journaux, aperçus et photos sont supprimés : les livrables sont dans le
/// dossier client. Au mieux : un fichier encore ouvert (PSD dans Photoshop…) est laissé, le reste part quand même.
/// Renvoie les octets libérés.
pub(crate) fn menage_archive(id: &str) -> Result<u64, String> {
    let d = dossier(id)?;
    let avant = taille(&d);
    fermer_orphelins_et_attendre(&d);
    const GARDES: [&str; 5] = ["demande.json", "session.json", "archive.json", "suivi_dossier.json", "entrees"];
    // dossier PAS rangé sur le serveur : on garde la copie du dossier client et le travail (fichiers finaux), seulement là —
    // sinon une demande de modification après la sortie des archives n'aurait plus rien d'où repartir (Jordan, 26/11/2026)
    const SANS_RANGEMENT: [&str; 4] = ["dossier_client", "travail", "photos", "scripts"];
    let range = dossier_range(&d);
    if let Ok(rd) = fs::read_dir(&d) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if GARDES.contains(&n.as_str()) || (!range && SANS_RANGEMENT.contains(&n.as_str())) { continue; }
            let p = e.path();
            if n == "claude" {
                // de l'IA, on ne garde que l'historique des tours (résultats + temps mesurés)
                if let Ok(rc) = fs::read_dir(&p) {
                    for f in rc.flatten() {
                        let nf = f.file_name().to_string_lossy().to_string();
                        if nf != "etat.json" && nf != "attente_adobe.jsonl" && nf != "en_cours.json" { let _ = supprimer(&f.path()); }
                    }
                }
                continue;
            }
            let _ = supprimer(&p);
        }
    }
    // conversation de l'IA : JAMAIS supprimée ; seulement allégée (images retirées, texte gardé, reprise vérifiée le 11/12/2026)
    let mut allege = 0u64;
    for f in conversations_du_dossier(&d) { allege += alleger_conversation(&f).unwrap_or(0); }
    Ok(avant.saturating_sub(taille(&d)) + allege)
}

/// Nom du dossier de conversations que Claude Code donne à un dossier de travail
pub(crate) fn code_projet(d: &Path) -> String {
    d.to_string_lossy().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect()
}

/// Conversations Claude Code d'un dossier (`<profil>/projects/<chemin du dossier encodé>/…/*.jsonl`), dans tous les profils
/// où elles peuvent être : celui de l'utilisateur (ou CLAUDE_CONFIG_DIR) et le profil réservé à DossIzy
pub(crate) fn conversations_du_dossier(d: &Path) -> Vec<PathBuf> {
    let code = code_projet(d);
    let mut profils: Vec<PathBuf> = vec![];
    if let Ok(c) = std::env::var("CLAUDE_CONFIG_DIR") { profils.push(PathBuf::from(c)); }
    if let Ok(u) = std::env::var("USERPROFILE") { profils.push(Path::new(&u).join(".claude")); }
    if let Ok(o) = crate::atelier_outils::racine_outils() { profils.push(o.join("claude-profil")); }
    fn jsonl(p: &Path, v: &mut Vec<PathBuf>) {
        let Ok(rd) = fs::read_dir(p) else { return };
        for e in rd.flatten() {
            let q = e.path();
            if q.is_dir() { jsonl(&q, v); } else if q.extension().map(|x| x == "jsonl").unwrap_or(false) { v.push(q); }
        }
    }
    let mut v = vec![];
    profils.sort(); profils.dedup();
    for p in profils { jsonl(&p.join("projects").join(&code), &mut v); }
    v
}

/// Attente du retour client (le BAT est parti, Jordan 26/11/2026) : on garde ce qui s'affiche (conversation, photos collées,
/// aperçus des livrables) et les scripts (utiles à la V2) ; la copie du dossier client, le travail et les aperçus qui ne
/// s'affichent plus sont supprimés — tout est rangé sur le serveur, la V2 repartira de là. Pas rangé : seuls les aperçus
/// inutiles partent (rien d'autre n'existe ailleurs). Renvoie les octets libérés.
pub(crate) fn menage_attente(id: &str) -> Result<u64, String> { Ok(menage_attente_dans(&dossier(id)?)) }

fn menage_attente_dans(d: &Path) -> u64 {
    let d = d.to_path_buf();
    let avant = taille(&d);
    fermer_orphelins_et_attendre(&d);
    if dossier_range(&d) {
        for n in ["dossier_client", "dossier_extrait", "travail", "sources"] { let p = d.join(n); if p.exists() { let _ = supprimer(&p); } }
        // fichiers de travail rangés ailleurs par l'IA (BAT\, MAQUETTE\, MISE_EN_SITUATION\… à la racine) : seulement ceux
        // dont le serveur a la copie, une version plus récente du même fichier, ou une version plus haute (Jordan, 11/12/2026)
        for (f, _) in plan_travail_attente(&d) { let _ = supprimer(&f); }
        retirer_dossiers_vides(&d);
    }
    // un aperçu qui ne figure plus dans la session (étapes, journal) ne s'affiche nulle part : il part
    let texte = fs::read_to_string(d.join("session.json")).unwrap_or_default();
    if let Ok(rd) = fs::read_dir(d.join("apercus")) {
        for f in rd.flatten() {
            let n = f.file_name().to_string_lossy().to_string();
            if !texte.contains(&n) { let _ = supprimer(&f.path()); }
        }
    }
    avant.saturating_sub(taille(&d))
}

/// Ce qui reste TOUJOURS dans un dossier en attente : la conversation et ce qui s'affiche ou resservira
const GARDES_ATTENTE: [&str; 9] = ["session.json", "demande.json", "entrees", "photos", "pieces", "scripts", "apercus", "claude", "streetview_tuiles"];

/// Un chemin de sauvegarde (copie volontaire d'anciennes versions) n'est jamais supprimé en attente
fn est_sauvegarde(rel: &Path) -> bool {
    rel.components().any(|c| {
        let n = c.as_os_str().to_string_lossy().to_lowercase();
        ["archive", "ancien", "sauvegarde", "backup"].iter().any(|m| n.contains(m))
    })
}

/// Nom sans extension → (famille, numéro de version) : « MAQUETTE_X_V11 » → (« maquette_x », 11) ; sans « _V<n> » → version 1
fn famille_version(nom: &str) -> (String, u32) {
    let base = Path::new(nom).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let bas = base.to_lowercase();
    if let Some(i) = bas.rfind("_v") {
        let n = &bas[i + 2..];
        if !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()) {
            if let Ok(v) = n.parse() { return (bas[..i].to_string(), v); }
        }
    }
    (bas, 1)
}

fn date(m: &fs::Metadata) -> SystemTime { m.modified().unwrap_or(SystemTime::UNIX_EPOCH) }

/// Fichiers de travail d'un dossier EN ATTENTE qui peuvent partir, avec la raison. Uniquement si le serveur a :
///   1. la même copie (même nom, même taille) ;
///   2. le même nom en version plus récente ou de même date ;
///   3. une version plus haute du même fichier (V12 sur Z: → V1 à V11 en local).
/// Tout le reste est gardé : fichier inconnu du serveur, dossiers de sauvegarde, conversation, photos, scripts…
pub(crate) fn plan_travail_attente(d: &Path) -> Vec<(PathBuf, String)> {
    let Some(serveur) = crate::atelier::lire_json(&d.join("demande.json"))
        .and_then(|v| v["dossier"]["chemin"].as_str().map(PathBuf::from)) else { return vec![] };
    if !serveur.is_dir() { return vec![]; }       // serveur injoignable : rien ne part
    let mut par_nom: HashMap<String, Vec<(u64, SystemTime)>> = HashMap::new();
    let mut versions: HashMap<String, u32> = HashMap::new();
    fn indexer(p: &Path, par_nom: &mut HashMap<String, Vec<(u64, SystemTime)>>, versions: &mut HashMap<String, u32>) {
        let Ok(rd) = fs::read_dir(p) else { return };
        for e in rd.flatten() {
            let Ok(m) = e.metadata() else { continue };
            if m.is_dir() { indexer(&e.path(), par_nom, versions); continue; }
            let n = e.file_name().to_string_lossy().to_string();
            par_nom.entry(n.to_lowercase()).or_default().push((m.len(), date(&m)));
            let (f, v) = famille_version(&n);
            let max = versions.entry(f).or_insert(0);
            if v > *max { *max = v; }
        }
    }
    indexer(&serveur, &mut par_nom, &mut versions);

    let mut plan = vec![];
    fn parcourir(racine: &Path, p: &Path, par_nom: &HashMap<String, Vec<(u64, SystemTime)>>, versions: &HashMap<String, u32>, plan: &mut Vec<(PathBuf, String)>) {
        let Ok(rd) = fs::read_dir(p) else { return };
        for e in rd.flatten() {
            let chemin = e.path();
            let Ok(rel) = chemin.strip_prefix(racine) else { continue };
            if est_sauvegarde(rel) { continue; }
            let Ok(m) = e.metadata() else { continue };
            if m.is_dir() { parcourir(racine, &chemin, par_nom, versions, plan); continue; }
            let n = e.file_name().to_string_lossy().to_string();
            let raison = if let Some(l) = par_nom.get(&n.to_lowercase()) {
                if l.iter().any(|(t, _)| *t == m.len()) { Some("copie identique sur le serveur".to_string()) }
                else if l.iter().any(|(_, dt)| *dt >= date(&m)) { Some("version plus récente sur le serveur (même nom)".to_string()) }
                else { None }                       // la copie locale est la plus récente : on la garde
            } else {
                let (f, v) = famille_version(&n);
                versions.get(&f).filter(|max| **max > v).map(|max| format!("version intermédiaire V{v} (V{max} sur le serveur)"))
            };
            if let Some(r) = raison { plan.push((chemin, r)); }
        }
    }
    if let Ok(rd) = fs::read_dir(d) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            let p = e.path();
            if GARDES_ATTENTE.contains(&n.as_str()) || !p.is_dir() { continue; }   // fichiers de la racine (.json…) : gardés
            parcourir(d, &p, &par_nom, &versions, &mut plan);
        }
    }
    plan
}

/// Retire les dossiers de travail devenus vides (jamais ceux qui contiennent encore quelque chose)
fn retirer_dossiers_vides(d: &Path) {
    fn vider(p: &Path) -> bool {
        let Ok(rd) = fs::read_dir(p) else { return false };
        let mut vide = true;
        for e in rd.flatten() {
            let q = e.path();
            if q.is_dir() { if vider(&q) { let _ = fs::remove_dir(&q); } else { vide = false; } } else { vide = false; }
        }
        vide
    }
    if let Ok(rd) = fs::read_dir(d) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if e.path().is_dir() && !GARDES_ATTENTE.contains(&n.as_str()) && vider(&e.path()) { let _ = fs::remove_dir(e.path()); }
        }
    }
}

/// Allège une conversation Claude Code (fichier .jsonl) d'un dossier ARCHIVÉ (Jordan, 11/12/2026 : « on conserve toute la
/// discussion, les pièces jointes locales peuvent se vider ») : chaque image ou document collé (base64) devient une courte
/// note texte ; tout le texte des échanges est gardé, la conversation reste reprenable. Écrit d'abord à côté, puis remplace.
/// Renvoie les octets gagnés.
pub(crate) fn alleger_conversation(p: &Path) -> Result<u64, String> {
    use serde_json::Value;
    fn nettoyer(v: &mut Value) -> bool {
        match v {
            Value::Object(o) => {
                let bloc_lourd = matches!(o.get("type").and_then(|t| t.as_str()), Some("image") | Some("document"))
                    && o.get("source").and_then(|s| s.get("type")).and_then(|t| t.as_str()) == Some("base64");
                if bloc_lourd {
                    let quoi = if o.get("type").and_then(|t| t.as_str()) == Some("image") { "image" } else { "document" };
                    *v = serde_json::json!({ "type": "text", "text": format!("[{quoi} retiré(e) à l'archivage du dossier]") });
                    return true;
                }
                let mut change = false;
                for (k, x) in o.iter_mut() {
                    // copies d'affichage (résultat d'outil) : longues chaînes base64 vidées
                    if (k == "base64" || k == "data") && x.as_str().map(|s| s.len() > 2000).unwrap_or(false) {
                        *x = Value::String("(retiré à l'archivage)".into()); change = true; continue;
                    }
                    change |= nettoyer(x);
                }
                change
            }
            Value::Array(a) => a.iter_mut().fold(false, |c, x| nettoyer(x) | c),
            _ => false,
        }
    }
    let texte = fs::read_to_string(p).map_err(|e| format!("{} : {e}", p.display()))?;
    let avant = texte.len() as u64;
    let mut sortie = String::with_capacity(texte.len() / 4);
    for ligne in texte.lines() {
        if ligne.contains("base64") {
            if let Ok(mut v) = serde_json::from_str::<Value>(ligne) {
                if nettoyer(&mut v) { sortie.push_str(&v.to_string()); sortie.push('\n'); continue; }
            }
        }
        sortie.push_str(ligne);
        sortie.push('\n');
    }
    if (sortie.len() as u64) >= avant { return Ok(0); }
    let tmp = p.with_extension("jsonl.allege");
    fs::write(&tmp, &sortie).map_err(|e| e.to_string())?;
    fs::rename(&tmp, p).map_err(|e| { let _ = fs::remove_file(&tmp); e.to_string() })?;
    Ok(avant - sortie.len() as u64)
}

/// Le dossier est-il rangé sur le serveur (étape « rangement » validée) ?
pub(crate) fn dossier_range(d: &Path) -> bool {
    crate::atelier::lire_json(&d.join("session.json"))
        .and_then(|s| s["etapes"].as_array().map(|a| a.iter().any(|e| e["id"] == "rangement" && e["statut"] == "valide")))
        .unwrap_or(false)
}

/// Un serveur oublié par l'IA verrouille des fichiers du dossier : fermé AVANT une suppression (et attendu)
fn fermer_orphelins_et_attendre(d: &Path) {
    let Some(premier) = lire_premier_tour(d) else { return };
    let script = format!(
        "$d=[DateTimeOffset]::FromUnixTimeMilliseconds({premier}).LocalDateTime; if (-not $d) {{ exit }};\
         $t=Get-CimInstance Win32_Process; $ids=@{{}}; $t|%{{$ids[[int]$_.ProcessId]=1}};\
         $t|?{{$_.CreationDate -ge $d -and -not $ids[[int]$_.ParentProcessId] -and \
         @('node.exe','bash.exe','python.exe','cmd.exe','powershell.exe','esbuild.exe') -contains $_.Name.ToLower() -and \n         $_.CommandLine -match 'vite|simulateur|shell-snapshots|batizy|GraphiDesk'}}|\
         %{{taskkill /PID $_.ProcessId /T /F | Out-Null}}");
    let _ = crate::atelier_claude::commande(Path::new("powershell.exe")).args(["-NoProfile", "-NonInteractive", "-Command", &script]).output();
}

/// Début du premier tour de l'IA sur ce dossier (ms)
fn lire_premier_tour(d: &Path) -> Option<u64> {
    crate::atelier::lire_json(&d.join("claude").join("etat.json"))?["tours"].as_array()?.first()?["ms"].as_u64()
}

/// Supprime un fichier ou un dossier, au mieux (ce qui est verrouillé reste)
fn supprimer(p: &Path) -> std::io::Result<()> {
    if p.is_dir() {
        if fs::remove_dir_all(p).is_ok() { return Ok(()); }
        if let Ok(rd) = fs::read_dir(p) { for e in rd.flatten() { let _ = supprimer(&e.path()); } }
        fs::remove_dir(p)
    } else { fs::remove_file(p) }
}

/// Place prise sur ce PC par un dossier de l'Atelier (octets)
#[tauri::command]
pub fn atelier_place(id: String) -> Result<u64, String> { Ok(taille(&dossier(&id)?)) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn menage_attente_garde_ce_qui_s_affiche() {
        let r = std::env::temp_dir().join("atelier_attente_test");
        let _ = fs::remove_dir_all(&r);
        let prep = |id: &str, range: bool| {
            let d = r.join(id);
            for s in ["dossier_client/MAQUETTE", "travail", "apercus", "photos", "scripts", "entrees"] { fs::create_dir_all(d.join(s)).unwrap(); }
            fs::write(d.join("dossier_client/MAQUETTE/gros.psd"), vec![0u8; 50_000]).unwrap();
            fs::write(d.join("travail/essai.ai"), vec![0u8; 10_000]).unwrap();
            fs::write(d.join("apercus/bat_p1.png"), b"affiche").unwrap();
            fs::write(d.join("apercus/essai_v1.png"), vec![0u8; 20_000]).unwrap();
            fs::write(d.join("photos/retour.png"), b"capture").unwrap();
            fs::write(d.join("scripts/s.jsx"), b"//").unwrap();
            let statut = if range { "valide" } else { "a_faire" };
            fs::write(d.join("session.json"), format!(r#"{{"etapes":[{{"id":"bat","statut":"valide","apercus":["C:\\x\\apercus\\bat_p1.png"]}},{{"id":"rangement","statut":"{statut}"}}],"journal":[]}}"#)).unwrap();
            d
        };
        // rangé : la copie du dossier client et le travail partent, l'aperçu affiché, les photos et les scripts restent
        let d = prep("range", true);
        assert!(menage_attente_dans(&d) >= 80_000);
        assert!(!d.join("dossier_client").exists() && !d.join("travail").exists() && !d.join("apercus/essai_v1.png").exists());
        assert!(d.join("apercus/bat_p1.png").exists() && d.join("photos/retour.png").exists() && d.join("scripts/s.jsx").exists() && d.join("session.json").exists());
        // pas rangé : rien d'autre n'existe ailleurs, seuls les aperçus inutiles partent
        let d = prep("pas_range", false);
        menage_attente_dans(&d);
        assert!(d.join("dossier_client/MAQUETTE/gros.psd").exists() && d.join("travail/essai.ai").exists() && d.join("apercus/bat_p1.png").exists());
        assert!(!d.join("apercus/essai_v1.png").exists());
        let _ = fs::remove_dir_all(&r);
    }

    #[test]
    fn images_retirees_du_journal() {
        let gros = "A".repeat(5000);
        let l = format!(r#"{{"type":"user","message":{{"content":[{{"type":"image","source":{{"type":"base64","data":"{gros}"}}}},{{"type":"text","text":"ok","data":"court"}}]}}}}"#);
        let s = sans_images(&l);
        assert!(s.len() < 300, "{s}");
        assert!(s.contains("(image retirée)") && s.contains("\"data\":\"court\"") && s.contains("\"text\":\"ok\""));
        assert!(serde_json::from_str::<serde_json::Value>(&s).is_ok(), "la ligne reste du JSON valide");
        let d = std::env::temp_dir().join("atelier_menage_test");
        let _ = fs::create_dir_all(&d);
        let f = d.join("tour_1.jsonl");
        fs::write(&f, format!("{l}\n{{\"type\":\"result\",\"result\":\"fini\"}}")).unwrap();
        assert!(alleger_journal(&f) > 4000);
        assert!(fs::read_to_string(&f).unwrap().contains("\"result\":\"fini\""));
        let _ = fs::remove_dir_all(&d);
    }

    /// SIMULATION (lecture seule) sur les vrais dossiers : MENAGE_DOSSIERS=nom1,nom2 ; rien n'est supprimé
    #[test]
    #[ignore]
    fn simulation_menage_attente() {
        let noms = std::env::var("MENAGE_DOSSIERS").expect("MENAGE_DOSSIERS");
        for id in noms.split(',') {
            let d = dossier(id).unwrap();
            let plan = plan_travail_attente(&d);
            let total: u64 = plan.iter().map(|(p, _)| fs::metadata(p).map(|m| m.len()).unwrap_or(0)).sum();
            println!("== {id} : rangé = {}, {} fichiers, {:.0} Mo", dossier_range(&d), plan.len(), total as f64 / 1048576.0);
            for (p, r) in &plan {
                println!("   PART  {:<72} {:>7.1} Mo  {r}", p.strip_prefix(&d).unwrap().display(), fs::metadata(p).map(|m| m.len()).unwrap_or(0) as f64 / 1048576.0);
            }
        }
    }

    #[test]
    fn familles_et_versions() {
        assert_eq!(famille_version("MAQUETTE_X_ECH1-10_V11.ai"), ("maquette_x_ech1-10".into(), 11));
        assert_eq!(famille_version("MISE_EN_SITUATION_AKENA_SECLIN.psd"), ("mise_en_situation_akena_seclin".into(), 1));
        assert_eq!(famille_version("PLAN_VUE.pdf"), ("plan_vue".into(), 1));
        assert!(est_sauvegarde(Path::new("_ARCHIVE_SERVEUR_AVANT_DEF/BAT.indd")));
        assert!(est_sauvegarde(Path::new("BAT/BAT_X_ancien_2026.indd")));
        assert!(!est_sauvegarde(Path::new("MAQUETTE/MAQUETTE_X_V2.ai")));
    }

    /// APPLICATION RÉELLE (lancée à la main, après accord de Jordan) : MENAGE_APPLIQUER=nom1,nom2
    #[test]
    #[ignore]
    fn appliquer_menage_attente() {
        let noms = std::env::var("MENAGE_APPLIQUER").expect("MENAGE_APPLIQUER");
        for id in noms.split(',') {
            let d = dossier(id).unwrap();
            let avant = taille(&d);
            let libere = menage_attente_dans(&d);
            println!("== {id} : {:.0} Mo -> {:.0} Mo (libéré {:.0} Mo)", avant as f64 / 1048576.0, taille(&d) as f64 / 1048576.0, libere as f64 / 1048576.0);
        }
    }

    /// ESSAI : allège une COPIE de conversation (ALLEGER_FICHIER = chemin de la copie)
    #[test]
    #[ignore]
    fn essai_alleger_conversation() {
        let f = std::env::var("ALLEGER_FICHIER").expect("ALLEGER_FICHIER");
        let avant = fs::metadata(&f).unwrap().len();
        let gagne = alleger_conversation(Path::new(&f)).unwrap();
        let lignes = fs::read_to_string(&f).unwrap().lines().filter(|l| serde_json::from_str::<serde_json::Value>(l).is_err()).count();
        println!("ALLEGE {:.1} Mo -> {:.1} Mo (gagné {:.1} Mo), lignes JSON invalides : {lignes}", avant as f64 / 1048576.0,
                 (avant - gagne) as f64 / 1048576.0, gagne as f64 / 1048576.0);
    }

    #[test]
    fn conversation_allegee_garde_le_texte() {
        let d = std::env::temp_dir().join("dossizy_alleger_test");
        let _ = fs::create_dir_all(&d);
        let f = d.join("c.jsonl");
        let image = "A".repeat(5000);
        let l1 = format!(r#"{{"type":"user","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"x","content":[{{"type":"image","source":{{"type":"base64","media_type":"image/png","data":"{image}"}}}},{{"type":"text","text":"aperçu du BAT"}}]}}]}}}}"#);
        let l2 = r#"{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Le BAT est prêt."}]}}"#;
        fs::write(&f, format!("{l1}\n{l2}\n")).unwrap();
        assert!(alleger_conversation(&f).unwrap() > 4000);
        let t = fs::read_to_string(&f).unwrap();
        assert!(t.contains("aperçu du BAT") && t.contains("Le BAT est prêt.") && t.contains("image retiré(e)") && !t.contains(&image));
        for l in t.lines() { serde_json::from_str::<serde_json::Value>(l).unwrap(); }
        let _ = fs::remove_dir_all(&d);
    }

    /// APPLICATION aux dossiers DÉJÀ archivés (lancée à la main, après accord de Jordan) : allège leurs conversations
    #[test]
    #[ignore]
    fn alleger_archives_existantes() {
        let r = crate::atelier::racine().unwrap();
        let (mut n, mut gain) = (0, 0u64);
        for e in fs::read_dir(&r).unwrap().flatten() {
            if !crate::atelier::archive(&e.path()) { continue; }
            for f in conversations_du_dossier(&e.path()) { gain += alleger_conversation(&f).unwrap_or(0); n += 1; }
        }
        println!("ARCHIVES : {n} conversations allégées, {:.0} Mo libérés", gain as f64 / 1048576.0);
    }

    #[test]
    fn nom_encode_comme_claude_code() {
        let d = Path::new(r"C:\Users\x\Documents\GraphiDesk\batizy\2026-11-27_AXIAL_VEHICULES_RELAIS");
        let code: String = d.to_string_lossy().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
        assert_eq!(code, "C--Users-x-Documents-GraphiDesk-batizy-2026-11-27-AXIAL-VEHICULES-RELAIS");
    }
}
