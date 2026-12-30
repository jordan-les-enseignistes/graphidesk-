//! BATizy v2 « Atelier dossier » (tests, LOCAL) : échange de fichiers avec le serveur MCP `tools/batizy-mcp`.
//!
//! `Documents\GraphiDesk\batizy\<id>\` sur le PC de l'utilisateur (jamais sur le serveur) :
//!   - `demande.json`  écrit ICI à la création (dossier, étapes demandées, consignes)
//!   - `session.json`  écrit UNIQUEMENT par le MCP (Claude) : on ne fait que le LIRE
//!   - `entrees\*.json` écrit ICI : une action de l'utilisateur par fichier, jamais modifié
//!   - `photos\`       photos déposées par l'utilisateur
//! Un seul écrivain par fichier : aucun conflit avec Claude.
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Copie locale des règles VALIDÉES de VérifIzy (table verif_regles), écrite par GraphiDesk à chaque ouverture de DossIzy :
/// l'IA de DossIzy la lit avant toute FAB, elle fait foi sur les recettes (Jordan, 27/11/2026 : FAB Pontchartrain en 10 mm de
/// fond perdu au lieu des 20 mm à droite et en bas de la règle validée).
#[tauri::command]
pub fn atelier_regles_verifizy(texte: String) -> Result<(), String> {
    let r = racine()?;
    fs::create_dir_all(&r).map_err(|e| e.to_string())?;
    fs::write(r.join("regles_verifizy.md"), texte).map_err(|e| e.to_string())
}

/// VM DossIzy (Jordan, 11/12/2026) : « Bosser sur mon PC » / « Bosser sur ma VM ». Lit l'interrupteur `_vm\config.json` et le
/// signe de vie de l'agent de la VM (`_vm\agent.json`, toutes les 5 s). VM silencieuse depuis plus de 30 s = pas joignable.
#[tauri::command]
pub fn atelier_vm_etat() -> Result<Value, String> {
    let vm = racine()?.join("_vm");
    let actif = lire_json(&vm.join("config.json")).and_then(|c| c.get("actif").and_then(|v| v.as_bool())).unwrap_or(false);
    let fa = vm.join("agent.json");
    // l'agent remplace ce fichier toutes les 5 s : une lecture pile pendant le remplacement échoue, on relit (faux « pas joignable »)
    let agent = lire_json(&fa).or_else(|| { std::thread::sleep(std::time::Duration::from_millis(60)); lire_json(&fa) });
    let maintenant = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as f64).unwrap_or(0.0);
    // date écrite par l'agent OU date du fichier (juste après la reprise d'une VM en pause, son horloge retarde un moment)
    let par_agent = agent.as_ref().and_then(|a| a.get("t").and_then(|t| t.as_f64())).map(|t| (maintenant - t) / 1000.0);
    let par_fichier = fs::metadata(&fa).and_then(|m| m.modified()).ok()
        .and_then(|m| m.duration_since(UNIX_EPOCH).ok()).map(|d| (maintenant - d.as_millis() as f64) / 1000.0);
    let age = match (par_agent, par_fichier) { (Some(a), Some(b)) => Some(a.min(b).max(0.0)), (a, b) => a.or(b) };
    Ok(json!({
        "mode": if actif { "vm" } else { "pc" },
        "installee": agent.is_some() || fa.exists(),
        "joignable": age.map(|a| a < 30.0).unwrap_or(false),
        "age_s": age,
        "travaille": agent.as_ref().and_then(|a| a.get("etat")).and_then(|e| e.as_str()) == Some("travaille"),
    }))
}

/// Bascule l'Adobe de DossIzy. Vers la VM : avec repli sur le PC si elle ne répond pas (choix de Jordan : DossIzy ne doit
/// jamais rester bloqué, l'écran indique alors « VM pas joignable, travail sur le PC »).
#[tauri::command]
pub fn atelier_vm_basculer(vm: bool) -> Result<Value, String> {
    let d = racine()?.join("_vm");
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let cfg = if vm { json!({ "actif": true, "repli": "local" }) } else { json!({ "actif": false }) };
    ecrire_json(&d.join("config.json"), &cfg)?;
    atelier_vm_etat()
}

/// Dossier de travail de DossIzy. Poste qui l'utilise déjà (Documents\GraphiDesk\batizy, ex. Jordan) : inchangé, aucune
/// migration. Nouveau poste (Jordan, 12/12/2026) : « DossIzy » sur le Bureau ; si le Bureau est synchronisé par OneDrive
/// (fichiers lourds envoyés dans le cloud), `%USERPROFILE%\DossIzy` avec un raccourci sur le Bureau.
/// CALCUL SEUL, rien n'est créé ici (GraphiDesk publié : un poste qui n'utilise pas DossIzy ne doit rien voir apparaître) :
/// le dossier et le raccourci sont créés par `creer_dossier_travail`, au premier dossier DossIzy.
pub(crate) fn racine() -> Result<PathBuf, String> {
    if let Ok(r) = std::env::var("BATIZY_RACINE") { return Ok(PathBuf::from(r)); }
    static RACINE: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();
    if let Some(r) = RACINE.get() { return Ok(r.clone()); }
    let profil = std::env::var("USERPROFILE").map_err(|_| "Variable USERPROFILE introuvable".to_string())?;
    let ancien = Path::new(&profil).join("Documents").join("GraphiDesk").join("batizy");
    let r = if ancien.is_dir() { ancien } else {
        match bureau() {
            Some(b) if !b.to_lowercase().contains("onedrive") => Path::new(&b).join("DossIzy"),
            _ => Path::new(&profil).join("DossIzy"),
        }
    };
    Ok(RACINE.get_or_init(|| r).clone())
}

/// Bureau réel de la session (il peut être redirigé par OneDrive)
fn bureau() -> Option<String> {
    crate::atelier_claude::commande(Path::new("powershell.exe"))
        .args(["-NoProfile", "-NonInteractive", "-Command", "[Environment]::GetFolderPath('Desktop')"]).output().ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).filter(|b| !b.is_empty() && Path::new(b).is_dir())
}

/// Premier dossier DossIzy du poste : crée le dossier de travail et, s'il est hors du Bureau (Bureau sous OneDrive),
/// un raccourci « DossIzy » sur le Bureau (seulement le raccourci : aucun fichier lourd dans OneDrive)
fn creer_dossier_travail() -> Result<(), String> {
    let r = racine()?;
    if r.is_dir() { return Ok(()); }
    fs::create_dir_all(&r).map_err(|e| e.to_string())?;
    if let Some(b) = bureau() {
        if !r.starts_with(&b) && r.file_name().map(|n| n == "DossIzy").unwrap_or(false) {
            let lnk = Path::new(&b).join("DossIzy.lnk");
            if !lnk.exists() {
                let script = format!("$s=(New-Object -ComObject WScript.Shell).CreateShortcut('{}'); $s.TargetPath='{}'; $s.Save()",
                    lnk.display().to_string().replace('\'', "''"), r.display().to_string().replace('\'', "''"));
                let _ = crate::atelier_claude::commande(Path::new("powershell.exe"))
                    .args(["-NoProfile", "-NonInteractive", "-Command", &script]).output();
            }
        }
    }
    Ok(())
}

pub(crate) fn dossier(id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.') || id.contains("..") {
        return Err(format!("Identifiant de session invalide : {id}"));
    }
    Ok(racine()?.join(id))
}

pub(crate) fn lire_json(p: &Path) -> Option<Value> {
    let t = fs::read_to_string(p).ok()?;
    serde_json::from_str(t.trim_start_matches('\u{feff}')).ok()
}

pub(crate) fn ecrire_json(p: &Path, v: &Value) -> Result<(), String> {
    let tmp = p.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_string_pretty(v).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    fs::rename(&tmp, p).map_err(|e| e.to_string())
}

pub(crate) fn horodatage() -> (String, u128) {
    let ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    // ISO 8601 UTC sans dépendance de date : secondes depuis l'époque -> AAAA-MM-JJTHH:MM:SSZ
    let s = (ms / 1000) as i64;
    let (j, r) = (s.div_euclid(86400), s.rem_euclid(86400));
    let (h, mi, se) = (r / 3600, (r % 3600) / 60, r % 60);
    // algorithme civil (Howard Hinnant)
    let z = j + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    (format!("{y:04}-{m:02}-{d:02}T{h:02}:{mi:02}:{se:02}Z"), ms)
}

fn slug(t: &str) -> String {
    let mut s = String::new();
    for c in t.chars() {
        let c = match c { 'à' | 'â' | 'ä' => 'a', 'é' | 'è' | 'ê' | 'ë' => 'e', 'î' | 'ï' => 'i', 'ô' | 'ö' => 'o', 'ù' | 'û' | 'ü' => 'u', 'ç' => 'c', _ => c };
        if c.is_ascii_alphanumeric() { s.push(c.to_ascii_uppercase()) } else if !s.ends_with('_') { s.push('_') }
    }
    s.trim_matches('_').chars().take(40).collect()
}

#[derive(Serialize)]
pub struct ResumeSession {
    id: String,
    demande: Value,
    session: Option<Value>,
    non_lues: usize,
    /// rangé par l'utilisateur dans « Archivés » (archive.json) : l'IA ne le reprend plus tout seul
    archive: bool,
    /// BAT parti au client (message FreshProcess validé) : « Attente retour client » jusqu'au prochain message de l'utilisateur
    attente_client: bool,
    /// repris après un retour client : ne repasse PAS tout seul en attente tant que le message FreshProcess de la nouvelle
    /// version n'est pas validé (sinon le dossier y retournait dès que l'IA avait lu le retour — bug du 26/11/2026)
    repris: bool,
    /// repris pour un VRAI retour client (pas pour un nouveau livrable demandé après validation, ex. la FAB) : « retour client »
    /// au tableau de bord seulement dans ce cas (Jordan, 26/11/2026 : FAB d'Antoine affichée « retour client » à tort)
    retour_client: bool,
    /// en attente : depuis quand (envoi du BAT) et relances déjà faites (dates) — pour « À relancer »
    attente_depuis: Option<String>,
    relances: Vec<String>,
    /// relance décalée (Jordan, 16/12/2026) : { jusqu: date, raison, t } — rien à relancer avant cette date
    report: Option<Value>,
    /// en attente de la MAIRIE (pas du client) : relances espacées, badge « Mairie » (Jordan, 07/12/2026). Renseigné seulement
    /// en attente : qui dépose la demande, « nous » ou « client » (vide si l'IA ne l'a pas encore noté)
    mairie: Option<String>,
    /// tâches FreshProcess préparées par DossIzy (freshprocess.json : résultat de freshprocess_preparer_tache par tâche, et le signal
    /// « VérifIzy conforme » déjà envoyé) — Jordan, 16/12/2026 : le dossier n'est « à archiver » qu'une fois la tâche faite
    freshprocess: Option<Value>,
}

/// Le dossier attend-il le retour du client ?
pub(crate) fn attente_client(dir: &Path) -> bool { lire_json(&dir.join("attente_client.json")).map(|v| v["attente"] == true).unwrap_or(false) }

/// Qui dépose la demande en mairie, connu dès le début du dossier (noté par l'IA dans mairie.json) : « nous » ou « client »
fn mairie_par(dir: &Path) -> Option<String> {
    lire_json(&dir.join("mairie.json")).and_then(|v| v["par"].as_str().map(String::from)).filter(|p| p == "nous" || p == "client")
}
/// Le BAT mairie (versions comprises) est validé ET a été envoyé (message FreshProcess validé après lui) : le dossier attend la
/// mairie, plus le client. Peu importe ce qui a été validé ensuite : à Coutances, le BAT mairie est parti avec le BAT définitif,
/// revalidé après (Jordan, 07/12/2026 : « le dernier livrable validé » ne suffisait pas).
fn mairie_envoyee(dir: &Path, session: Option<&Value>) -> bool {
    let est_mairie = |id: &str| id == "mairie" || id.starts_with("mairie_v");
    let valide = session.and_then(|s| s["etapes"].as_array())
        .map(|a| a.iter().any(|e| e["active"] == true && e["statut"] == "valide" && e["id"].as_str().map(est_mairie).unwrap_or(false)))
        .unwrap_or(false);
    if !valide { return false; }
    let ent = toutes_entrees(dir, session);
    let validations = |pred: &dyn Fn(&str) -> bool| -> Vec<String> {
        ent.iter().filter(|e| e["type"] == "validation" && e["etape"].as_str().map(|x| pred(x)).unwrap_or(false))
            .filter_map(|e| e["t"].as_str().map(String::from)).collect()
    };
    let Some(premiere) = validations(&|x| est_mairie(x)).into_iter().min() else { return false };
    validations(&|x| x == "mails").iter().any(|t| *t > premiere)
}
/// En attente de la mairie ? Le choix fait à la main (bouton) l'emporte sur la détection automatique.
fn en_mairie(dir: &Path, session: Option<&Value>) -> Option<String> {
    let att = lire_json(&dir.join("attente_client.json")).filter(|v| v["attente"] == true)?;
    let oui = att["mairie"].as_bool().unwrap_or_else(|| mairie_envoyee(dir, session));
    oui.then(|| mairie_par(dir).unwrap_or_default())
}

/// « En mairie » / « Pas en mairie », choisi à la main sur un dossier en attente (corrige la détection automatique)
#[tauri::command]
pub fn atelier_mairie(id: String, mairie: bool) -> Result<(), String> {
    let d = dossier(&id)?;
    let f = d.join("attente_client.json");
    let mut v = lire_json(&f).filter(|v| v["attente"] == true).ok_or("Ce dossier n'est pas en attente.")?;
    v["mairie"] = json!(mairie);
    ecrire_json(&f, &v)?;
    noter_journal(&d, if mairie { "Dossier en attente de la mairie (choisi par Jordan) : relances espacées." } else { "Dossier en attente du client, pas de la mairie (choisi par Jordan)." })
}

/// Ajoute une ligne au journal de la session (lue par l'IA à sa reprise)
fn noter_journal(d: &Path, txt: &str) -> Result<(), String> {
    let p = d.join("session.json");
    if let Some(mut s) = lire_json(&p) {
        if let Some(j) = s["journal"].as_array_mut() {
            j.push(json!({ "t": horodatage().0, "par": "jordan", "etape": null, "txt": txt }));
            ecrire_json(&p, &s)?;
        }
    }
    Ok(())
}

const REPRISE: &str = "Retour du client : dossier repris. Le dossier de travail a été vidé pendant l'attente (tout est rangé sur le serveur) : \
repartir des fichiers finaux rangés sur le serveur pour la nouvelle version.";
const REPRISE_LIVRABLE: &str = "Nouveau livrable demandé après l'envoi du BAT (ce n'est PAS un retour du client : pas de nouvelle version du BAT). \
Le dossier de travail a été vidé pendant l'attente (tout est rangé sur le serveur) : repartir des fichiers finaux rangés sur le serveur.";

/// Met un dossier en « Attente retour client » (le BAT est parti) ou l'en sort. À la mise en attente, ménage du PC
/// (voir atelier_menage::menage_attente). Renvoie les octets libérés.
#[tauri::command]
pub fn atelier_attente_client(id: String, attente: bool) -> Result<u64, String> {
    let d = dossier(&id)?;
    if attente {
        ecrire_json(&d.join("attente_client.json"), &json!({ "attente": true, "t": horodatage().0 }))?;
        return crate::atelier_menage::menage_attente(&id);
    }
    if attente_client(&d) { reprendre(&d, false)?; }
    Ok(0)
}

/// Relance du client faite par Jordan (dossier en attente) : datée dans attente_client.json et notée au journal
#[tauri::command]
pub fn atelier_relance(id: String, mode: Option<String>) -> Result<usize, String> {
    let d = dossier(&id)?;
    let f = d.join("attente_client.json");
    let mut v = lire_json(&f).filter(|v| v["attente"] == true).ok_or("Ce dossier n'attend pas de retour client.")?;
    if !v["relances"].is_array() { v["relances"] = json!([]); }
    let iso = horodatage().0;
    v["relances"].as_array_mut().ok_or("relances illisibles")?.push(json!(iso));
    let n = v["relances"].as_array().map(|a| a.len()).unwrap_or(0);
    if let Some(o) = v.as_object_mut() { o.remove("report"); }   // relance faite : le report éventuel n'a plus lieu d'être
    ecrire_json(&f, &v)?;
    noter_journal(&d, &format!("Relance n°{n} du client faite{}.", mode.as_deref().map(|m| format!(" ({m})")).unwrap_or_default()))?;
    Ok(n)
}

/// Relance DÉCALÉE (Jordan, 16/12/2026, AKENA : la cliente a répondu, le dossier est bloqué de leur côté) : pas de relance avant
/// `jusqu` (AAAA-MM-JJ), avec la raison ; notée au journal. Une relance faite ensuite efface le report.
#[tauri::command]
pub fn atelier_relance_decaler(id: String, jusqu: String, raison: String) -> Result<(), String> {
    let raison = raison.trim().to_string();
    if raison.is_empty() { return Err("Indique la raison du report.".into()); }
    let jusqu = jusqu.trim().to_string();
    let ok = jusqu.len() == 10 && jusqu.chars().enumerate().all(|(i, c)| if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() });
    if !ok { return Err("Date invalide.".into()); }
    if jusqu.as_str() <= &horodatage().0[..10] { return Err("Choisis une date à venir.".into()); }
    let en_clair = format!("{}/{}/{}", &jusqu[8..10], &jusqu[5..7], &jusqu[..4]);
    let d = dossier(&id)?;
    let f = d.join("attente_client.json");
    let mut v = lire_json(&f).filter(|v| v["attente"] == true).ok_or("Ce dossier n'attend pas de retour client.")?;
    v["report"] = json!({ "jusqu": jusqu, "raison": raison, "t": horodatage().0 });
    ecrire_json(&f, &v)?;
    noter_journal(&d, &format!("Relance décalée au {en_clair} : {raison}"))
}

/// VérifIzy a jugé la FAB conforme (Jordan, 16/12/2026) : c'est seulement maintenant que DossIzy prépare la tâche FreshProcess
/// « GRAPHISME - Préparation des fichiers ». Le signal part UNE fois par dossier (noté dans freshprocess.json) : un message réveille l'IA.
/// Renvoie false s'il était déjà parti.
#[tauri::command]
pub fn atelier_preparation_fp(id: String, texte: String, depuis: String) -> Result<bool, String> {
    let d = dossier(&id)?;
    // en attente du client ou archivé : rien (le message sortirait le dossier de l'attente)
    if attente_client(&d) || archive(&d) { return Ok(false); }
    let f = d.join("freshprocess.json");
    let mut v = lire_json(&f).unwrap_or_else(|| json!({}));
    // déjà parti pour CETTE validation de la FAB (`depuis`) ; une refabrication validée plus tard relance le cycle
    if v["preparation_demandee"].as_str().map(|t| t >= depuis.as_str()).unwrap_or(false) { return Ok(false); }
    if !v.is_object() { v = json!({}); }
    v["preparation_demandee"] = json!(horodatage().0);
    ecrire_json(&f, &v)?;
    atelier_entree(id, NouvelleEntree { genre: "message".into(), etape: Some("fab".into()), question: None, texte: Some(texte), photos: None })?;
    Ok(true)
}

/// Annule la dernière relance notée (bouton cliqué par erreur, ex. AKENA le 15/12/2026)
#[tauri::command]
pub fn atelier_relance_annuler(id: String) -> Result<usize, String> {
    let d = dossier(&id)?;
    let f = d.join("attente_client.json");
    let mut v = lire_json(&f).filter(|v| v["attente"] == true).ok_or("Ce dossier n'attend pas de retour client.")?;
    let a = v["relances"].as_array_mut().filter(|a| !a.is_empty()).ok_or("Aucune relance à annuler.")?;
    a.pop();
    let n = a.len();
    ecrire_json(&f, &v)?;
    noter_journal(&d, &format!("Dernière relance annulée (notée par erreur) : {n} relance{} au compteur.", if n > 1 { "s" } else { "" }))?;
    Ok(n)
}

/// Sortie de l'attente : marquée « repris » (voir ResumeSession::repris) et notée au journal pour l'IA. `livrable` = sortie
/// pour un nouveau livrable demandé (FAB, BAT mairie…), pas pour un retour du client.
fn reprendre(d: &Path, livrable: bool) -> Result<(), String> {
    ecrire_json(&d.join("attente_client.json"), &json!({ "attente": false, "repris": horodatage().0, "motif": if livrable { "livrable" } else { "retour_client" } }))?;
    noter_journal(d, if livrable { REPRISE_LIVRABLE } else { REPRISE })
}
/// Repris pour un vrai retour client (marqueur sans motif = ancien format = retour client)
fn retour_client(d: &Path) -> bool { lire_json(&d.join("attente_client.json")).map(|v| v["motif"] != "livrable").unwrap_or(false) }

/// « Repris » : sorti de l'attente par un retour client, nouvelle version pas encore envoyée. Le marqueur tombe dès que le
/// message FreshProcess n'est plus validé (nouvelle version lancée) : au prochain envoi, l'attente reprend normalement.
fn repris(d: &Path, session: Option<&Value>) -> bool {
    let f = d.join("attente_client.json");
    let Some(v) = lire_json(&f) else { return false };
    if v["attente"] == true || v["repris"].is_null() { return false; }
    let mails_valide = session.and_then(|s| s["etapes"].as_array().map(|a| a.iter().any(|e| e["id"] == "mails" && e["statut"] == "valide"))).unwrap_or(false);
    if !mails_valide { let _ = fs::remove_file(&f); return false; }
    true
}

/// Le dossier est-il archivé ?
pub(crate) fn archive(dir: &Path) -> bool { lire_json(&dir.join("archive.json")).map(|v| v["archive"] == true).unwrap_or(false) }

/// Archive (ou ressort) un dossier de l'Atelier : il passe dans « Archivés » ; à l'archivage, les fichiers de travail de l'IA
/// sont supprimés (place disque, voir atelier_menage) : la conversation et les livrables restent. Renvoie les octets libérés.
#[tauri::command]
pub fn atelier_archiver(app: tauri::AppHandle, id: String, archive: bool) -> Result<u64, String> {
    if archive { crate::atelier_navigateur_vue::fermer_dossier(&app, &id); }
    archiver(id, archive)
}

fn archiver(id: String, archive: bool) -> Result<u64, String> {
    let d = dossier(&id)?;
    ecrire_json(&d.join("archive.json"), &serde_json::json!({ "archive": archive, "t": horodatage().0 }))?;
    if archive { return crate::atelier_menage::menage_archive(&id); }
    // ressorti des archives : l'IA doit savoir que son dossier de travail a pu être vidé (voir menage_archive)
    noter_journal(&d, "Dossier ressorti des archives. À l'archivage, le dossier de travail est vidé quand le dossier est rangé sur le serveur : repartir des fichiers finaux rangés sur le serveur.")?;
    Ok(0)
}

/// Refabrication (Jordan, 07/12/2026) : un dossier déjà fabriqué revient (le client a changé d'avis, erreur…). C'est un NOUVEAU
/// dossier FreshProcess (son propre numéro CO), rangé DANS le dossier d'origine : <dossier client>\REFAB_<co>. Le dossier sort des
/// archives, le nouveau numéro et son dossier sont notés dans la demande, puis l'étape « Refabrication » est demandée à l'IA avec le
/// brief. Le dossier d'origine sur le serveur n'est jamais modifié. Renvoie l'identifiant de l'action.
#[tauri::command]
pub fn atelier_refabrication(id: String, co: String, brief: String, photos: Option<Vec<String>>) -> Result<String, String> {
    let co = co.trim().to_uppercase();
    let co_valide = co.strip_prefix("CO").map(|r| {
        let p: Vec<&str> = r.split('-').collect();
        p.len() == 2 && p[0].len() == 4 && p.iter().all(|x| !x.is_empty() && x.chars().all(|c| c.is_ascii_digit()))
    }).unwrap_or(false);
    if !co_valide { return Err(format!("Numéro de dossier invalide : « {co} » (attendu, par exemple : CO2612-6051)")); }
    // brief facultatif quand le mail du client ou des captures sont joints (Jordan, 07/12/2026)
    let avec_photos = photos.as_ref().is_some_and(|p| !p.is_empty());
    if brief.trim().is_empty() && !avec_photos { return Err("Écris le brief ou joins le mail du client : DossIzy doit savoir ce qu'il faut refaire".into()); }
    let d = dossier(&id)?;
    let f = d.join("demande.json");
    let mut v = lire_json(&f).ok_or("demande introuvable")?;
    let chemin = v["dossier"]["chemin"].as_str().unwrap_or("").trim().trim_end_matches(&['\\', '/'][..]).to_string();
    if chemin.is_empty() { return Err("Le dossier client n'est pas renseigné".into()); }
    let sous = format!("{chemin}\\REFAB_{co}");
    // refabrication précédente gardée ; les livrables demandés deviennent ceux du nouveau cycle (BAT refab → FAB refab), sinon les
    // étapes du dossier d'origine réapparaîtraient « à faire » (celles d'origine sont gardées dans etapes_origine)
    if v["refab"].is_object() {
        let ancien = v["refab"].clone();
        if !v["refab_historique"].is_array() { v["refab_historique"] = json!([]); }
        v["refab_historique"].as_array_mut().unwrap().push(ancien);
    }
    if v["etapes_origine"].is_null() { v["etapes_origine"] = v["etapes"].clone(); }
    v["etapes"] = json!(["refab", "bat", "rangement", "mails", "fab"]);
    v["refab"] = json!({ "co": co, "chemin": sous, "t": horodatage().0 });
    ecrire_json(&f, &v)?;
    if archive(&d) { archiver(id.clone(), false)?; }
    // en attente d'un retour client : la refabrication le remplace (pas de « retour du client » en plus)
    if attente_client(&d) { let _ = fs::remove_file(d.join("attente_client.json")); }
    noter_journal(&d, &format!("Refabrication : nouveau dossier {co}, rangé dans {sous} (le dossier d'origine n'est pas modifié)."))?;
    atelier_entree(id, NouvelleEntree { genre: "demande".into(), etape: Some("refab".into()), question: None, texte: Some(brief.trim().to_string()), photos })
}

/// Devis de la refabrication retrouvé dans Dolibarr par GraphiDesk (Jordan, 07/12/2026 : « il devra récupérer le nouveau devis
/// seul ») : noté une seule fois dans la demande (refab.devis) et transmis à l'IA par un message. Renvoie "deja" s'il l'était.
#[tauri::command]
pub fn atelier_refab_devis(id: String, fichier: String, texte: String) -> Result<String, String> {
    let d = dossier(&id)?;
    let f = d.join("demande.json");
    let mut v = lire_json(&f).ok_or("demande introuvable")?;
    if !v["refab"].is_object() { return Err("Ce dossier n'a pas de refabrication".into()); }
    if !v["refab"]["devis"].is_null() { return Ok("deja".into()); }
    v["refab"]["devis"] = json!(fichier);
    ecrire_json(&f, &v)?;
    atelier_entree(id, NouvelleEntree { genre: "message".into(), etape: Some("refab".into()), question: None, texte: Some(texte), photos: None })
}

/// Toutes les sessions, de la plus récente à la plus ancienne.
#[tauri::command]
pub fn atelier_lister() -> Result<Vec<ResumeSession>, String> {
    let r = racine()?;
    if !r.exists() { return Ok(vec![]); }
    let mut v = vec![];
    for e in fs::read_dir(&r).map_err(|e| e.to_string())?.flatten() {
        if !e.path().is_dir() { continue; }
        let id = e.file_name().to_string_lossy().to_string();
        let Some(demande) = lire_json(&e.path().join("demande.json")) else { continue };
        let session = lire_json(&e.path().join("session.json"));
        let non_lues = entrees(&e.path(), session.as_ref()).len();
        let archive = archive(&e.path());
        let attente_client = attente_client(&e.path());
        let repris = repris(&e.path(), session.as_ref());
        let retour_client = repris && retour_client(&e.path());
        let att = if attente_client { lire_json(&e.path().join("attente_client.json")) } else { None };
        let attente_depuis = att.as_ref().and_then(|v| v["t"].as_str().map(String::from));
        let relances = att.as_ref().and_then(|v| v["relances"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())).unwrap_or_default();
        let report = att.as_ref().map(|v| v["report"].clone()).filter(|r| r["jusqu"].is_string());
        let mairie = if attente_client { en_mairie(&e.path(), session.as_ref()) } else { None };
        let freshprocess = lire_json(&e.path().join("freshprocess.json"));
        v.push(ResumeSession { id, demande, session, non_lues, archive, attente_client, repris, retour_client, attente_depuis, relances, report, mairie, freshprocess });
    }
    v.sort_by(|a, b| b.demande["cree"].as_str().unwrap_or("").cmp(a.demande["cree"].as_str().unwrap_or("")));
    Ok(v)
}

/// Toutes les actions de l'utilisateur, dans l'ordre, chacune marquée `lue` (déjà traitée par Claude) ou non.
pub(crate) fn toutes_entrees(dir: &Path, session: Option<&Value>) -> Vec<Value> {
    let traitees: Vec<String> = session.and_then(|s| s["traitees"].as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
    let d = dir.join("entrees");
    let Ok(rd) = fs::read_dir(&d) else { return vec![] };
    let mut noms: Vec<PathBuf> = rd.flatten().map(|e| e.path()).filter(|p| p.extension().map(|x| x == "json").unwrap_or(false)).collect();
    noms.sort();
    noms.iter().filter_map(|p| lire_json(p)).map(|mut e| {
        let lue = traitees.iter().any(|t| Some(t.as_str()) == e["id"].as_str());
        e["lue"] = json!(lue);
        e
    }).collect()
}

/// Actions pas encore lues par Claude
fn entrees(dir: &Path, session: Option<&Value>) -> Vec<Value> {
    toutes_entrees(dir, session).into_iter().filter(|e| e["lue"] != json!(true)).collect()
}

#[derive(Deserialize)]
pub struct NouvelleDemande {
    chemin: String,
    nom: String,
    etapes: Vec<String>,
    consignes: String,
    par: Option<String>,
    /// modèles de BAT à produire : « les_enseignistes » (par défaut) et/ou « mister_enseignes »
    #[serde(default)]
    modeles: Vec<String>,
    /// dossier lié dans « Mes Dossiers » (table Supabase `dossiers`), facultatif
    #[serde(default)]
    dossier_id: Option<String>,
}

/// Rangement sur le serveur pendant les tests : Jordan l'autorise pour CE dossier (son chemin client sur Z:) ; sinon le
/// connecteur refuse toute écriture sur Z:. `serveur.json` : { autorise, chemin, t }
#[tauri::command]
pub fn atelier_autoriser_serveur(id: String, autorise: bool) -> Result<(), String> {
    let d = dossier(&id)?;
    let chemin = lire_json(&d.join("demande.json")).and_then(|v| v["dossier"]["chemin"].as_str().map(String::from)).unwrap_or_default();
    ecrire_json(&d.join("serveur.json"), &json!({ "autorise": autorise, "chemin": chemin, "t": horodatage().0 }))
}
/// L'écriture sur le serveur est-elle autorisée pour ce dossier ?
#[tauri::command]
pub fn atelier_serveur_autorise(id: String) -> Result<bool, String> { Ok(serveur_autorise(&dossier(&id)?).is_some()) }

/// Chemin du dossier client où l'écriture sur le serveur est autorisée (None = refusée).
/// Demander le « Rangement serveur » d'un dossier VAUT autorisation, pour SON dossier client uniquement (Jordan, 25/11/2026 :
/// des dizaines de dossiers, pas une case à cocher à chaque fois) ; `serveur.json` permet de le forcer ou de le retirer.
pub(crate) fn serveur_autorise(d: &Path) -> Option<String> {
    let chemin = lire_json(&d.join("demande.json")).and_then(|v| v["dossier"]["chemin"].as_str().map(String::from)).filter(|c| !c.is_empty())?;
    if let Some(v) = lire_json(&d.join("serveur.json")) { return if v["autorise"] == true { Some(chemin) } else { None }; }
    let session = lire_json(&d.join("session.json"));
    let actif = session.as_ref().and_then(|s| s["etapes"].as_array()?.iter().find(|e| e["id"] == "rangement").map(|e| e["active"] == true)).unwrap_or(false);
    let demande = toutes_entrees(d, session.as_ref()).iter().rev()
        .find(|e| e["etape"] == "rangement" && (e["type"] == "demande" || e["type"] == "retrait"))
        .map(|e| e["type"] == "demande");
    if demande.unwrap_or(actif) { Some(chemin) } else { None }
}

/// Le dossier client à ouvrir (bouton « Dossier client ») : sur le SERVEUR une fois le rangement validé, sinon la copie de
/// travail LOCALE de DossIzy (dossier_client de la session, ou ancienne copie de test Y:\JORDAN\TEST\BATIZY_ATELIER) —
/// avant le rangement, un nouveau client n'existe pas encore sur le serveur (Jordan, 26/11/2026).
/// Renvoie { chemin, serveur } ; chemin vide = rien d'ouvrable pour l'instant.
#[tauri::command]
pub fn atelier_dossier_client(id: String) -> Result<Value, String> {
    let d = dossier(&id)?;
    let chemin = lire_json(&d.join("demande.json")).and_then(|v| v["dossier"]["chemin"].as_str().map(String::from)).unwrap_or_default();
    let serveur = !chemin.is_empty() && Path::new(&chemin).is_dir();
    if serveur && crate::atelier_menage::dossier_range(&d) { return Ok(json!({ "chemin": chemin, "serveur": true })); }
    let mut locaux = vec![d.join("dossier_client")];
    if let Some(reste) = chemin.get(3..).filter(|_| chemin.to_ascii_uppercase().starts_with("Z:\\")) {
        locaux.push(Path::new(r"Y:\JORDAN\TEST\BATIZY_ATELIER").join(reste));
    }
    if let Some(l) = locaux.into_iter().find(|p| p.is_dir()) { return Ok(json!({ "chemin": l.to_string_lossy(), "serveur": false })); }
    Ok(json!({ "chemin": if serveur { chemin } else { String::new() }, "serveur": serveur }))
}

/// Dictée vocale (Ctrl+D dans DossIzy, Jordan 26/11/2026) : ouvre la saisie vocale de Windows (Win+H), qui écrit dans le
/// champ qui a le focus. Ctrl est d'abord relâché (sinon Windows reçoit Ctrl+Win+H, un autre raccourci).
#[tauri::command]
pub fn atelier_dictee() -> Result<(), String> {
    #[cfg(windows)]
    {
        #[link(name = "user32")]
        extern "system" { fn keybd_event(vk: u8, scan: u8, flags: u32, extra: usize); }
        const HAUT: u32 = 0x0002;
        const CTRL_G: u8 = 0xA2;
        const CTRL_D: u8 = 0xA3;
        const WIN: u8 = 0x5B;
        const H: u8 = 0x48;
        // SAFETY : appel Win32 sans pointeur, qui n'agit que sur la file des événements clavier
        unsafe {
            keybd_event(CTRL_G, 0, HAUT, 0);
            keybd_event(CTRL_D, 0, HAUT, 0);
            keybd_event(WIN, 0, 0, 0);
            keybd_event(H, 0, 0, 0);
            keybd_event(H, 0, HAUT, 0);
            keybd_event(WIN, 0, HAUT, 0);
        }
        Ok(())
    }
    #[cfg(not(windows))]
    { Err("Dictée vocale disponible sous Windows seulement".into()) }
}

/// Renomme le dossier (nom affiché ; le dossier client et l'identifiant ne changent pas)
#[tauri::command]
pub fn atelier_renommer(id: String, nom: String) -> Result<(), String> {
    let nom = nom.trim();
    if nom.is_empty() { return Err("Le nom ne peut pas être vide.".into()); }
    let f = dossier(&id)?.join("demande.json");
    let mut d = lire_json(&f).ok_or("demande introuvable")?;
    d["dossier"]["nom"] = json!(nom);
    ecrire_json(&f, &d)
}

/// Un dossier client acceptable : chemin complet, au moins « lettre \\ client », jamais un dossier commun à plusieurs clients
/// (ce chemin donne à l'IA le droit d'écrire dedans au rangement)
fn chemin_client_valide(chemin: &str) -> Result<PathBuf, String> {
    use std::path::Component;
    let p = PathBuf::from(chemin.trim().replace('/', "\\").trim_end_matches('\\'));
    if !p.is_absolute() { return Err("Donne le chemin complet du dossier (ex. Z:\\C\\CLIENT).".into()); }
    if p.components().any(|c| matches!(c, Component::ParentDir | Component::CurDir)) { return Err("Chemin invalide.".into()); }
    let noms: Vec<String> = p.components().filter_map(|c| if let Component::Normal(n) = c { Some(n.to_string_lossy().to_lowercase()) } else { None }).collect();
    let commun = noms.last().map(|n| n == "mister enseignes" || n == "client mr enseignes").unwrap_or(true);
    if noms.len() < 2 || commun || noms[0].starts_with("z_") { return Err("Ce dossier est commun à plusieurs clients : choisis le dossier du client ou de la commande.".into()); }
    // le dossier lui-même peut rester à créer, mais pas toute l'arborescence (faute de frappe)
    if !p.is_dir() && !p.parent().map(Path::is_dir).unwrap_or(false) { return Err(format!("Dossier introuvable : {}", p.display())); }
    Ok(p)
}

/// Change le dossier client (Jordan, 02/12/2026 : ECOPUB, mauvais dossier enregistré, impossible à corriger). Toujours sur un clic
/// de l'utilisateur, jamais par l'IA seule ; refusé pendant qu'elle travaille (son droit d'écriture est fixé au lancement).
#[tauri::command]
pub fn atelier_changer_chemin(id: String, chemin: String) -> Result<String, String> {
    let d = dossier(&id)?;
    if d.join("claude").join("en_cours.json").exists() { return Err("DossIzy travaille sur ce dossier : attends qu'il ait fini, ou arrête-le.".into()); }
    let p = chemin_client_valide(&chemin)?;
    let nouveau = p.to_string_lossy().to_string();
    let f = d.join("demande.json");
    let mut v = lire_json(&f).ok_or("demande introuvable")?;
    let ancien = v["dossier"]["chemin"].as_str().unwrap_or("").to_string();
    if ancien == nouveau { return Ok(nouveau); }
    v["dossier"]["chemin"] = json!(nouveau);
    ecrire_json(&f, &v)?;
    noter_journal(&d, &format!("Dossier client changé : {ancien} → {nouveau}"))?;
    Ok(nouveau)
}

/// Lie (ou délie) le dossier de l'Atelier à un dossier de « Mes Dossiers » : `demande.dossier.id`
#[tauri::command]
pub fn atelier_lier(id: String, dossier_id: Option<String>) -> Result<(), String> {
    let f = dossier(&id)?.join("demande.json");
    let mut d = lire_json(&f).ok_or("demande introuvable")?;
    d["dossier"]["id"] = json!(dossier_id);
    ecrire_json(&f, &d)
}

/// Suivi des mises à jour de « Mes Dossiers » proposées par l'IA : { "<horodatage de la ligne>": "applique" | "ignore" }
/// (fichier à part : une action ici ne doit pas réveiller l'IA comme une entrée de l'utilisateur)
#[tauri::command]
pub fn atelier_suivi_lire(id: String) -> Result<Value, String> {
    Ok(lire_json(&dossier(&id)?.join("suivi_dossier.json")).unwrap_or_else(|| json!({})))
}
#[tauri::command]
pub fn atelier_suivi_noter(id: String, cle: String, etat: String) -> Result<(), String> {
    let f = dossier(&id)?.join("suivi_dossier.json");
    let mut v = lire_json(&f).unwrap_or_else(|| json!({}));
    v[cle] = json!(etat);
    ecrire_json(&f, &v)
}

/// Crée une session : `demande.json` + dossiers. Renvoie l'identifiant.
#[tauri::command]
pub fn atelier_creer(demande: NouvelleDemande) -> Result<String, String> {
    if demande.etapes.is_empty() { return Err("Choisis au moins une étape.".into()); }
    creer_dossier_travail()?;
    let (iso, _) = horodatage();
    let base = format!("{}_{}", &iso[..10], slug(&demande.nom));
    let mut id = base.clone();
    let mut n = 2;
    while dossier(&id)?.exists() { id = format!("{base}_{n}"); n += 1; }
    let d = dossier(&id)?;
    for sous in ["entrees", "photos"] { fs::create_dir_all(d.join(sous)).map_err(|e| e.to_string())?; }
    ecrire_json(&d.join("demande.json"), &json!({
        "id": id, "cree": iso, "par": demande.par,
        "dossier": { "chemin": demande.chemin, "nom": demande.nom, "id": demande.dossier_id },
        "etapes": demande.etapes, "consignes": demande.consignes,
        "modeles": if demande.modeles.is_empty() { vec!["les_enseignistes".to_string()] } else { demande.modeles },
        // nouveaux dossiers : une conversation par livrable (test du 26/11/2026 : −40 % de coût, rien d'oublié) ; les dossiers
        // créés avant gardent une seule conversation (Jordan : « pas les dossiers déjà en cours »)
        "strategie": "par_livrable",
    }))?;
    Ok(id)
}

#[derive(Serialize)]
pub struct EtatSession {
    demande: Value,
    session: Option<Value>,
    entrees: Vec<Value>,
    dossier: String,
    /// le BAT mairie est validé et parti (à la mise en attente, Mes Dossiers passe alors en « Mairie »)
    envoi_mairie: bool,
    /// qui dépose la demande en mairie : « nous » ou « client » (noté par l'IA au début du dossier)
    mairie_par: Option<String>,
}

/// État complet : demande, état écrit par Claude, toutes les actions de l'utilisateur (`lue` = déjà traitée par Claude).
#[tauri::command]
pub fn atelier_lire(id: String) -> Result<EtatSession, String> {
    let d = dossier(&id)?;
    let demande = lire_json(&d.join("demande.json")).ok_or("Session introuvable")?;
    let session = lire_json(&d.join("session.json"));
    let mut entrees = toutes_entrees(&d, session.as_ref());
    // messages envoyés « immédiatement » et pas encore lus : en route, ou déjà glissés à l'IA
    let (demandes, transmis) = (ids_immediat(&d, "immediat.json"), ids_immediat(&d, "immediat_transmis.json"));
    for e in entrees.iter_mut().filter(|e| e["lue"] != true) {
        let i = e["id"].as_str().unwrap_or_default().to_string();
        if transmis.contains(&i) { e["immediat"] = json!("transmis"); } else if demandes.contains(&i) { e["immediat"] = json!("en_route"); }
    }
    let envoi_mairie = mairie_envoyee(&d, session.as_ref());
    Ok(EtatSession { demande, session, entrees, dossier: d.to_string_lossy().to_string(), envoi_mairie, mairie_par: mairie_par(&d) })
}

#[derive(Deserialize)]
pub struct NouvelleEntree {
    #[serde(rename = "type")]
    genre: String,
    etape: Option<String>,
    question: Option<String>,
    texte: Option<String>,
    photos: Option<Vec<String>>,
}

/// Enregistre une action de l'utilisateur (validation, correction, réponse, photo, message, demande d'une étape) pour Claude.
#[tauri::command]
pub fn atelier_entree(id: String, entree: NouvelleEntree) -> Result<String, String> {
    if !["validation", "correction", "reponse", "photo", "message", "demande", "retrait"].contains(&entree.genre.as_str()) {
        return Err(format!("Type d'action inconnu : {}", entree.genre));
    }
    let d = dossier(&id)?;
    if !d.join("demande.json").exists() { return Err("Session introuvable".into()); }
    if entree.genre != "retrait" && attente_client(&d) { reprendre(&d, entree.genre == "demande")?; }
    let (iso, ms) = horodatage();
    let eid = format!("e{ms}");
    fs::create_dir_all(d.join("entrees")).map_err(|e| e.to_string())?;
    ecrire_json(&d.join("entrees").join(format!("{ms}_{}.json", entree.genre)), &json!({
        "id": eid, "t": iso, "type": entree.genre, "etape": entree.etape, "question": entree.question,
        "texte": entree.texte, "photos": entree.photos.unwrap_or_default(),
    }))?;
    Ok(eid)
}

/// « Envoyer immédiatement » (Jordan, 14/12/2026) : ces actions sont glissées à l'IA dès la fin de son action en cours, sans attendre
/// la fin de son tour (`immediat.json`, lu par le hook `immediat.mjs` du connecteur). Si l'IA ne travaille pas, sans effet.
#[tauri::command]
pub fn atelier_immediat(id: String, entrees: Vec<String>) -> Result<(), String> {
    let d = dossier(&id)?;
    if !d.join("demande.json").exists() { return Err("Session introuvable".into()); }
    let f = d.join("immediat.json");
    let mut ids = ids_immediat(&d, "immediat.json");
    for e in entrees { if !ids.contains(&e) { ids.push(e); } }
    ecrire_json(&f, &json!({ "ids": ids }))
}
fn ids_immediat(d: &Path, fichier: &str) -> Vec<String> {
    lire_json(&d.join(fichier)).and_then(|v| v["ids"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())).unwrap_or_default()
}

/// Dépose une photo (envoyée par l'interface en base64) dans `photos\` de la session, sur le PC de l'utilisateur.
#[tauri::command]
pub fn atelier_deposer_photo(id: String, nom: String, contenu_base64: String) -> Result<String, String> {
    let d = dossier(&id)?.join("photos");
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let ext = Path::new(&nom).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_else(|| "jpg".into());
    if !["jpg", "jpeg", "png", "webp", "tif", "tiff"].contains(&ext.as_str()) { return Err(format!("Format non pris en charge : .{ext}")); }
    let octets = base64::engine::general_purpose::STANDARD.decode(contenu_base64).map_err(|e| e.to_string())?;
    let (_, ms) = horodatage();
    let base = slug(Path::new(&nom).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default().as_str());
    let fichier = format!("{ms}_{}.{ext}", if base.is_empty() { "PHOTO".into() } else { base });
    fs::write(d.join(&fichier), octets).map_err(|e| e.to_string())?;
    Ok(fichier)
}

/// Image (aperçu produit par Claude, photo déposée) en data URL — uniquement à l'intérieur du dossier des sessions.
#[tauri::command]
pub fn atelier_image(chemin: String) -> Result<String, String> {
    let r = racine()?.canonicalize().map_err(|e| e.to_string())?;
    let p = Path::new(&chemin).canonicalize().map_err(|_| format!("Image introuvable : {chemin}"))?;
    if !p.starts_with(&r) { return Err("Image hors du dossier BATizy".into()); }
    let mime = match p.extension().map(|e| e.to_string_lossy().to_lowercase()).as_deref() {
        Some("jpg") | Some("jpeg") => "image/jpeg", Some("webp") => "image/webp", _ => "image/png",
    };
    let o = fs::read(&p).map_err(|e| e.to_string())?;
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(o)))
}

#[cfg(test)]
mod tests {
    /// Dossier client des vrais dossiers de ce PC : `cargo test dossier_client_reel -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn dossier_client_reel() {
        for id in ["2026-11-26_NOUVELLE_ATTITUDE", "2026-11-25_ANTOINE_LE_BIHAN", "2026-11-26_TC_RETAIL_PONTCHARTRAIN", "2026-11-23_CAMIF_HABITAT_LOURDES"] {
            println!("{id} → {}", atelier_dossier_client(id.into()).unwrap());
        }
    }

    use super::*;

    #[test]
    fn cycle_complet() {
        let t = std::env::temp_dir().join("atelier_test");
        let _ = fs::remove_dir_all(&t);
        std::env::set_var("BATIZY_RACINE", &t);
        let id = atelier_creer(NouvelleDemande { chemin: "Y:/T/X".into(), nom: "Camif Habitat - Lourdes".into(),
            etapes: vec!["bat".into()], consignes: "".into(), par: Some("Jordan".into()), modeles: vec![], dossier_id: None }).unwrap();
        assert!(id.ends_with("_CAMIF_HABITAT_LOURDES"), "{id}");
        // sans modèle choisi : BAT au modèle Les Enseignistes ; un dossier peut être archivé puis ressorti
        assert_eq!(lire_json(&dossier(&id).unwrap().join("demande.json")).unwrap()["modeles"], json!(["les_enseignistes"]));
        archiver(id.clone(), true).unwrap();
        assert!(atelier_lister().unwrap().iter().any(|r| r.id == id && r.archive));
        archiver(id.clone(), false).unwrap();
        // lien avec « Mes Dossiers » et suivi des mises à jour proposées par l'IA
        atelier_lier(id.clone(), Some("d-123".into())).unwrap();
        assert_eq!(lire_json(&dossier(&id).unwrap().join("demande.json")).unwrap()["dossier"]["id"], "d-123");
        atelier_suivi_noter(id.clone(), "2026-11-25T10:00:00Z".into(), "applique".into()).unwrap();
        assert_eq!(atelier_suivi_lire(id.clone()).unwrap()["2026-11-25T10:00:00Z"], "applique");
        assert!(atelier_lister().unwrap().iter().any(|r| r.id == id && !r.archive));
        assert_eq!(atelier_lister().unwrap().len(), 1);
        let photo = atelier_deposer_photo(id.clone(), "vitrine été.JPG".into(), "AAEC".into()).unwrap();
        assert!(photo.ends_with("_VITRINE_ETE.jpg"), "{photo}");
        let eid = atelier_entree(id.clone(), NouvelleEntree { genre: "correction".into(), etape: Some("bat".into()),
            question: None, texte: Some("Le 3 est mal placé".into()), photos: Some(vec![photo.clone()]) }).unwrap();
        let e = atelier_lire(id.clone()).unwrap();
        assert_eq!(e.entrees.len(), 1);
        assert_eq!(e.entrees[0]["lue"], json!(false));
        // Claude a lu l'action : elle reste dans le fil, marquée lue, et ne compte plus comme « non lue »
        ecrire_json(&dossier(&id).unwrap().join("session.json"), &json!({ "traitees": [eid] })).unwrap();
        let e = atelier_lire(id.clone()).unwrap();
        assert_eq!(e.entrees.len(), 1);
        assert_eq!(e.entrees[0]["lue"], json!(true));
        assert_eq!(atelier_lister().unwrap()[0].non_lues, 0);
        assert!(atelier_entree(id.clone(), NouvelleEntree { genre: "demande".into(), etape: Some("mairie".into()), question: None, texte: None, photos: None }).is_ok());
        // BAT parti : « Attente retour client » ; un message de l'utilisateur (retour du client) l'en sort, un retrait non
        atelier_attente_client(id.clone(), true).unwrap();
        assert!(atelier_lister().unwrap()[0].attente_client);
        // relances : datées dans le fichier d'attente, visibles dans la liste
        assert!(atelier_lister().unwrap()[0].attente_depuis.is_some());
        assert_eq!(atelier_relance(id.clone(), Some("mail".into())).unwrap(), 1);
        assert_eq!(atelier_relance(id.clone(), None).unwrap(), 2);
        assert_eq!(atelier_lister().unwrap()[0].relances.len(), 2);
        // relance cliquée par erreur : annulée ; report avec raison (date à venir obligatoire), effacé par la relance suivante
        assert_eq!(atelier_relance_annuler(id.clone()).unwrap(), 1);
        assert!(atelier_relance_decaler(id.clone(), "2020-01-01".into(), "x".into()).is_err());
        assert!(atelier_relance_decaler(id.clone(), "2999-01-15".into(), "  ".into()).is_err());
        assert!(atelier_relance_decaler(id.clone(), "15/01/2999".into(), "x".into()).is_err());
        atelier_relance_decaler(id.clone(), "2999-01-15".into(), "La cliente a répondu : maquettes en cours chez eux".into()).unwrap();
        let rp = atelier_lister().unwrap()[0].report.clone().unwrap();
        assert_eq!(rp["jusqu"], "2999-01-15");
        assert_eq!(atelier_relance(id.clone(), None).unwrap(), 2);
        assert!(atelier_lister().unwrap()[0].report.is_none());
        // VérifIzy conforme : le signal « prépare la tâche FreshProcess » ne part qu'une fois, et réveille l'IA (message) ;
        // jamais pendant l'attente du client (il l'en sortirait)
        assert!(!atelier_preparation_fp(id.clone(), "VérifIzy : FAB conforme".into(), "2026-12-16T16:10:00Z".into()).unwrap());
        assert!(atelier_lister().unwrap()[0].attente_client);
        let attente_avant = lire_json(&dossier(&id).unwrap().join("attente_client.json")).unwrap();
        ecrire_json(&dossier(&id).unwrap().join("attente_client.json"), &json!({ "attente": false })).unwrap();
        let avant = entrees(&dossier(&id).unwrap(), None).len();
        assert!(atelier_preparation_fp(id.clone(), "VérifIzy : FAB conforme".into(), "2026-12-16T16:10:00Z".into()).unwrap());
        assert!(!atelier_preparation_fp(id.clone(), "VérifIzy : FAB conforme".into(), "2026-12-16T16:10:00Z".into()).unwrap());
        assert_eq!(entrees(&dossier(&id).unwrap(), None).len(), avant + 1);
        assert!(atelier_lister().unwrap()[0].freshprocess.as_ref().unwrap()["preparation_demandee"].is_string());
        // refabrication validée plus tard : nouveau cycle, le signal repart
        assert!(atelier_preparation_fp(id.clone(), "VérifIzy : FAB conforme".into(), "2999-01-01T00:00:00Z".into()).unwrap());
        let _ = fs::remove_file(dossier(&id).unwrap().join("freshprocess.json"));
        for e in fs::read_dir(dossier(&id).unwrap().join("entrees")).unwrap().flatten() { if e.file_name().to_string_lossy().ends_with("_message.json") && fs::read_to_string(e.path()).unwrap_or_default().contains("VérifIzy : FAB conforme") { let _ = fs::remove_file(e.path()); } }
        ecrire_json(&dossier(&id).unwrap().join("attente_client.json"), &attente_avant).unwrap();
        // attente de la mairie : seulement une fois le BAT mairie validé PUIS envoyé ; bouton manuel prioritaire
        assert_eq!(atelier_lister().unwrap()[0].mairie, None);
        let ent = dossier(&id).unwrap().join("entrees");
        let sess0 = dossier(&id).unwrap().join("session.json");
        let mut s0 = lire_json(&sess0).unwrap();
        s0["etapes"] = json!([{ "id": "bat_definitif", "statut": "valide", "active": true }, { "id": "mairie", "statut": "valide", "active": true }]);
        ecrire_json(&sess0, &s0).unwrap();
        ecrire_json(&ent.join("1_validation.json"), &json!({ "id": "v1", "t": "2026-12-01T10:00:00Z", "type": "validation", "etape": "mairie" })).unwrap();
        assert_eq!(atelier_lister().unwrap()[0].mairie, None);                 // validé mais pas encore envoyé
        ecrire_json(&ent.join("2_validation.json"), &json!({ "id": "v2", "t": "2026-12-02T10:00:00Z", "type": "validation", "etape": "mails" })).unwrap();
        // cas de Coutances : le BAT définitif est revalidé APRÈS l'envoi du BAT mairie → toujours en mairie
        ecrire_json(&ent.join("3_validation.json"), &json!({ "id": "v3", "t": "2026-12-02T11:00:00Z", "type": "validation", "etape": "bat_definitif" })).unwrap();
        assert_eq!(atelier_lister().unwrap()[0].mairie.as_deref(), Some(""));
        assert!(atelier_lire(id.clone()).unwrap().envoi_mairie);
        ecrire_json(&dossier(&id).unwrap().join("mairie.json"), &json!({ "par": "client" })).unwrap();
        assert_eq!(atelier_lister().unwrap()[0].mairie.as_deref(), Some("client"));
        atelier_mairie(id.clone(), false).unwrap();
        assert_eq!(atelier_lister().unwrap()[0].mairie, None);
        atelier_mairie(id.clone(), true).unwrap();
        assert_eq!(atelier_lister().unwrap()[0].mairie.as_deref(), Some("client"));
        assert_eq!(atelier_lister().unwrap()[0].relances.len(), 2);
        for n in ["1_validation.json", "2_validation.json", "3_validation.json"] { fs::remove_file(ent.join(n)).unwrap(); }
        assert!(atelier_entree(id.clone(), NouvelleEntree { genre: "retrait".into(), etape: Some("mairie".into()), question: None, texte: None, photos: None }).is_ok());
        assert!(atelier_lister().unwrap()[0].attente_client);
        // BAT parti : message FreshProcess validé
        let sess = dossier(&id).unwrap().join("session.json");
        let mut sj = lire_json(&sess).unwrap();
        sj["etapes"] = json!([{ "id": "mails", "statut": "valide", "active": true }]);
        ecrire_json(&sess, &sj).unwrap();
        assert!(atelier_entree(id.clone(), NouvelleEntree { genre: "message".into(), etape: None, question: None, texte: Some("Retour du client".into()), photos: None }).is_ok());
        assert!(!atelier_lister().unwrap()[0].attente_client);
        // repris : tant que le message FreshProcess reste validé (pas de nouvelle version), il ne repasse pas tout seul en attente
        assert!(atelier_lister().unwrap()[0].repris);
        assert!(atelier_lister().unwrap()[0].retour_client);
        // nouveau livrable demandé pendant l'attente (FAB après validation du client) : repris, mais PAS un retour client
        atelier_attente_client(id.clone(), true).unwrap();
        assert!(atelier_entree(id.clone(), NouvelleEntree { genre: "demande".into(), etape: Some("fab".into()), question: None, texte: None, photos: None }).is_ok());
        assert!(!atelier_lister().unwrap()[0].attente_client);
        assert!(atelier_lister().unwrap()[0].repris);
        assert!(!atelier_lister().unwrap()[0].retour_client);
        let mut sj = lire_json(&sess).unwrap();
        sj["etapes"] = json!([{ "id": "mails", "statut": "a_faire", "active": true }]);
        ecrire_json(&sess, &sj).unwrap();
        assert!(!atelier_lister().unwrap()[0].repris);
        assert!(!dossier(&id).unwrap().join("attente_client.json").exists());
        assert!(atelier_image(dossier(&id).unwrap().join("photos").join(&photo).to_string_lossy().to_string()).unwrap().starts_with("data:image/jpeg;base64,"));
        assert!(atelier_image("C:/Windows/win.ini".into()).is_err());
        // refabrication (Jordan, 07/12/2026) : dossier archivé, nouveau numéro CO, sous-dossier REFAB_<co> dans le dossier d'origine
        archiver(id.clone(), true).unwrap();
        assert!(atelier_refabrication(id.clone(), "CO2612".into(), "Lettres à 20 cm".into(), None).is_err());
        assert!(atelier_refabrication(id.clone(), "CO2612-6051".into(), "  ".into(), None).is_err());
        assert!(atelier_refabrication(id.clone(), "CO2612-6051".into(), "".into(), Some(vec!["capture.png".into()])).is_ok());
        assert!(atelier_refabrication(id.clone(), " co2612-6051 ".into(), "Lettres à 20 cm, logo 140 cm".into(), None).is_ok());
        let dj = lire_json(&dossier(&id).unwrap().join("demande.json")).unwrap();
        assert_eq!(dj["refab"]["co"], "CO2612-6051");
        assert_eq!(dj["refab"]["chemin"], "Y:/T/X\\REFAB_CO2612-6051");
        assert_eq!(dj["etapes"], json!(["refab", "bat", "rangement", "mails", "fab"]));
        assert!(dj["etapes_origine"].is_array());
        assert_eq!(dj["refab_historique"][0]["co"], "CO2612-6051");   // le premier appel réussi (avec capture) est gardé
        assert!(!atelier_lister().unwrap()[0].archive);
        assert!(atelier_refab_devis(id.clone(), "PR2612-00300.pdf".into(), "Devis de la refabrication".into()).unwrap().starts_with('e'));
        assert_eq!(atelier_refab_devis(id.clone(), "autre.pdf".into(), "x".into()).unwrap(), "deja");
        assert_eq!(lire_json(&dossier(&id).unwrap().join("demande.json")).unwrap()["refab"]["devis"], "PR2612-00300.pdf");
        let derniere = toutes_entrees(&dossier(&id).unwrap(), None).into_iter().rev().nth(1).unwrap();
        assert_eq!(derniere["etape"], "refab");
        assert_eq!(derniere["texte"], "Lettres à 20 cm, logo 140 cm");
        assert!(atelier_entree(id, NouvelleEntree { genre: "piratage".into(), etape: None, question: None, texte: None, photos: None }).is_err());
        assert!(dossier("../x").is_err());
        let (iso, _) = horodatage();
        assert_eq!(iso.len(), 20);
        let _ = fs::remove_dir_all(&t);
    }
}

#[cfg(test)]
mod test_chemin {
    #[test]
    fn dossier_client_acceptable() {
        let r = std::env::temp_dir().join(format!("batizy_chemin_{}", std::process::id()));
        std::fs::create_dir_all(r.join("A").join("AKENA")).unwrap();
        let ok = |p: &std::path::Path| super::chemin_client_valide(&p.to_string_lossy()).is_ok();
        assert!(ok(&r.join("A").join("AKENA")));
        assert!(ok(&r.join("A").join("AKENA").join("NOUVELLE AGENCE")));       // a creer : le parent existe
        assert!(!ok(&r.join("A").join("INCONNU").join("AGENCE")));            // faute de frappe
        for faux in [r#""#, r#"AKENA"#, r#"Z:\"#, r#"Z:\M"#, r#"Z:\M\Mister Enseignes"#, r#"Z:\M\Mister Enseignes\Client MR Enseignes"#, r#"Z:\Z_CHARTES\X"#, r#"Z:\A\..\B\C"#] {
            assert!(super::chemin_client_valide(faux).is_err(), "{faux}");
        }
        let _ = std::fs::remove_dir_all(&r);
    }
}
