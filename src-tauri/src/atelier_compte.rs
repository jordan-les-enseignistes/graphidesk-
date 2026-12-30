//! DossIzy — profil Claude RÉSERVÉ à DossIzy et compte Claude de chaque graphiste (lot 3, validé par Jordan le 11/12/2026).
//!
//! - Profil : `%USERPROFILE%\DossIzy-Outils\claude-profil` (CLAUDE_CONFIG_DIR). L'IA n'y voit QUE les consignes de l'équipe :
//!   ni les consignes personnelles, ni les rappels automatiques, ni les skills du profil Claude de l'utilisateur.
//! - Réglages écrits ici, ceux qui font la qualité de l'IA de Jordan : Opus 5.5, conseiller Fable, mémoire de travail 1 M,
//!   conservation des conversations 10 ans, mémoire automatique COMMUNE à tous les dossiers du poste (pas dossier par dossier).
//! - Les dossiers commencés AVANT gardent le profil de l'utilisateur : chaque dossier retient son profil (`claude/etat.json` →
//!   « profil »). Si la connexion personnelle a expiré, ils passent sur le profil DossIzy au lancement suivant, avec une COPIE
//!   de leur conversation (Jordan, 30/12/2026 : connexion personnelle expirée le 22/12, dossiers bloqués).
//! - Connexion : `claude auth login` dans une fenêtre visible (la page de connexion s'ouvre dans le navigateur) ;
//!   état : `claude auth status` (JSON : connecté, adresse du compte, échéance).
//! - Jamais de clé d'API : elle passerait avant l'abonnement (facturation à l'usage).
//! - Connexion d'UN AN (Jordan, 11/12/2026 : « un mois, c'est beaucoup trop court ») : jeton officiel `claude setup-token`
//!   (abonnements), collé une fois par le graphiste, CHIFFRÉ par Windows (DPAPI, lisible seulement par sa session sur ce PC),
//!   jamais écrit en clair ; transmis à l'IA par CLAUDE_CODE_OAUTH_TOKEN. « Se déconnecter » le supprime.
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::atelier::{ecrire_json, lire_json};
use crate::atelier_claude::{commande, exe_claude};

pub(crate) const MODELE: &str = "claude-opus-5-5";

pub(crate) fn dossier_profil() -> Result<PathBuf, String> { Ok(crate::atelier_outils::racine_outils()?.join("claude-profil")) }

/// Écrit (ou complète) les réglages du profil DossIzy ; les autres clés éventuelles sont gardées
pub(crate) fn preparer_profil() -> Result<PathBuf, String> {
    let d = dossier_profil()?;
    fs::create_dir_all(d.join("memoire-poste")).map_err(|e| e.to_string())?;
    let f = d.join("settings.json");
    let mut s = lire_json(&f).unwrap_or_else(|| json!({}));
    let compact = json!({ "autoCompactWindow": 1_000_000 });
    s["model"] = json!(MODELE);
    s["advisorModel"] = json!("fable");
    s["modelSettings"] = json!({ "claude-opus-5-5": compact, "claude-sonnet-5-5": compact, "claude-fable-5-2": compact });
    s["cleanupPeriodDays"] = json!(3650);
    s["autoMemoryEnabled"] = json!(true);
    s["autoMemoryDirectory"] = json!(d.join("memoire-poste").to_string_lossy());
    // le CLAUDE.md PERSONNEL de l'utilisateur (~/.claude/CLAUDE.md) est lu même avec un profil séparé (vérifié le 11/12/2026) :
    // exclu ici, l'IA de DossIzy ne suit que les consignes de l'équipe
    if let Ok(u) = std::env::var("USERPROFILE") {
        let perso = std::path::Path::new(&u).join(".claude").join("CLAUDE.md").to_string_lossy().replace('\\', "/");
        s["claudeMdExcludes"] = json!([perso, "**/.claude/CLAUDE.md"]);
    }
    if s != lire_json(&f).unwrap_or(Value::Null) { ecrire_json(&f, &s)?; }
    Ok(d)
}

/// Commande Claude Code sur le profil DossIzy (variables de Claude de l'hôte et clé d'API retirées)
fn claude_profil() -> Result<std::process::Command, String> {
    let d = preparer_profil()?;
    let mut c = commande(&exe_claude());
    for (k, _) in std::env::vars() { if k.starts_with("CLAUDE") { c.env_remove(k); } }
    c.env_remove("ANTHROPIC_API_KEY").env_remove("ANTHROPIC_BASE_URL").env_remove("ANTHROPIC_AUTH_TOKEN");
    c.env("CLAUDE_CONFIG_DIR", d);
    Ok(c)
}

/// Ajoute le profil DossIzy à une commande de l'IA (APRÈS le retrait des variables CLAUDE* de l'hôte)
pub(crate) fn appliquer_profil(c: &mut std::process::Command) -> Result<(), String> {
    let d = preparer_profil()?;
    c.env("CLAUDE_CONFIG_DIR", d);
    if let Some(j) = jeton() { c.env("CLAUDE_CODE_OAUTH_TOKEN", j); }
    Ok(())
}

// ------------------------------------------------------------------ jeton d'un an (chiffré par Windows)

fn fichier_jeton() -> Result<PathBuf, String> { Ok(dossier_profil()?.join("jeton.dpapi")) }
fn fichier_info_jeton() -> Result<PathBuf, String> { Ok(dossier_profil()?.join("jeton.json")) }

/// Chiffre ou déchiffre par DPAPI (portée : l'utilisateur Windows courant). Le secret passe par l'entrée standard.
fn dpapi(chiffrer: bool, entree: &str) -> Result<String, String> {
    use std::io::Write;
    let script = if chiffrer {
        "Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd().Trim(); \
         [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($t),$null,'CurrentUser'))"
    } else {
        "Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd().Trim(); \
         [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($t),$null,'CurrentUser'))"
    };
    let mut c = commande(std::path::Path::new("powershell.exe"));
    c.args(["-NoProfile", "-NonInteractive", "-Command", script]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    let mut enfant = c.spawn().map_err(|e| e.to_string())?;
    enfant.stdin.take().ok_or("entrée indisponible")?.write_all(entree.as_bytes()).map_err(|e| e.to_string())?;
    let o = enfant.wait_with_output().map_err(|e| e.to_string())?;
    let s = String::from_utf8_lossy(&o.stdout).trim().to_string();
    if !o.status.success() || s.is_empty() { return Err("chiffrement Windows indisponible".into()); }
    Ok(s)
}

static JETON: Mutex<Option<String>> = Mutex::new(None);

/// Jeton d'un an déchiffré (gardé en mémoire pendant la session de GraphiDesk)
pub(crate) fn jeton() -> Option<String> {
    if let Some(j) = JETON.lock().ok().and_then(|g| g.clone()) { return Some(j); }
    let brut = fs::read_to_string(fichier_jeton().ok()?).ok()?;
    let j = dpapi(false, &brut).ok()?;
    if let Ok(mut g) = JETON.lock() { *g = Some(j.clone()); }
    Some(j)
}

fn jeton_valide(j: &str) -> bool {
    j.starts_with("sk-ant-oat") && j.len() > 40 && j.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Ligne de commande de cmd.exe qui lance `claude setup-token` et RESTE ouverte (le jeton s'y affiche à la fin) :
/// `/k ""C:\…\claude.exe" setup-token"` (règle des guillemets de cmd : une paire extérieure autour de toute la commande)
fn ligne_cmd_jeton(exe: &std::path::Path, args: &str) -> String { format!("/k \"\"{}\" {args}\"", exe.display()) }

/// Ouvre la création officielle du jeton d'un an dans une fenêtre qui RESTE ouverte : le graphiste se connecte dans le
/// navigateur, la fenêtre affiche le jeton, il le colle dans Réglages (chiffré ensuite par Windows)
#[tauri::command]
pub fn atelier_compte_jeton_ouvrir() -> Result<(), String> {
    let profil = claude_profil()?;
    let mut w = commande(std::path::Path::new("cmd.exe"));
    for (k, val) in profil.get_envs() { if let Some(val) = val { w.env(k, val); } else { w.env_remove(k); } }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        w.creation_flags(0x0000_0010); // CREATE_NEW_CONSOLE : fenêtre visible
        w.raw_arg(ligne_cmd_jeton(&exe_claude(), "setup-token"));
    }
    w.spawn().map_err(|e| format!("Impossible d'ouvrir la création du jeton : {e}"))?;
    Ok(())
}

/// Cherche un jeton d'abonnement dans un texte (champ collé par le graphiste : espaces ou retours à la ligne tolérés)
#[allow(dead_code)]
fn trouver_jeton(sortie: &str) -> Option<String> {
    let i = sortie.find("sk-ant-oat")?;
    let j: String = sortie[i..].chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect();
    jeton_valide(&j).then_some(j)
}

/// Vérifie, chiffre (DPAPI) et enregistre le jeton ; jamais écrit en clair
fn garder_jeton(jeton: &str) -> Result<Value, String> {
    // copié depuis une fenêtre noire, un long jeton peut arriver coupé en plusieurs lignes : espaces et retours retirés
    let j: String = jeton.split_whitespace().collect();
    if !jeton_valide(&j) { return Err("Ce n'est pas un jeton Claude valide (il commence par « sk-ant-oat »).".into()); }
    let chiffre = dpapi(true, &j)?;
    if dpapi(false, &chiffre)? != j { return Err("Le chiffrement Windows n'a pas pu être vérifié : jeton non enregistré.".into()); }
    fs::write(fichier_jeton()?, chiffre).map_err(|e| e.to_string())?;
    let maintenant = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    ecrire_json(&fichier_info_jeton()?, &json!({ "cree": maintenant, "expire": maintenant + 365 * 86_400 }))?;
    if let Ok(mut g) = JETON.lock() { *g = Some(j); }
    if let Ok(mut x) = CACHE.lock() { *x = None; }
    Ok(statut(true))
}

/// Enregistre le jeton collé par le graphiste (relais si la lecture automatique a échoué)
#[tauri::command]
pub async fn atelier_compte_jeton_enregistrer(jeton: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || garder_jeton(&jeton)).await.map_err(|e| e.to_string())?
}

fn lire_statut() -> Value {
    let present = exe_claude().is_file() || commande(&exe_claude()).arg("--version").stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok();
    if !present { return json!({ "claude_present": false, "connecte": false }); }
    let version = commande(&exe_claude()).arg("--version").output().ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default();
    let Ok(mut c) = claude_profil() else { return json!({ "claude_present": true, "connecte": false, "version": version }) };
    // connexion classique (compte affiché) lue SANS le jeton ; le jeton d'un an, s'il existe, prime pour l'IA
    let sortie = c.args(["auth", "status"]).output();
    let j: Value = sortie.ok().and_then(|o| serde_json::from_slice(&o.stdout).ok()).unwrap_or(Value::Null);
    let info = fichier_info_jeton().ok().and_then(|f| lire_json(&f));
    let a_jeton = info.is_some() && fichier_jeton().map(|f| f.is_file()).unwrap_or(false);
    let iso = |s: u64| { let d = std::time::UNIX_EPOCH + std::time::Duration::from_secs(s); let dt: chrono_lite::Date = d.into(); dt.iso() };
    let jeton = info.filter(|_| a_jeton).map(|i| json!({
        "cree": i["cree"].as_u64().map(iso), "expire": i["expire"].as_u64().map(iso),
    }));
    let connecte = (j["loggedIn"] == true && j["authMethod"] != "api_key") || jeton.is_some();
    json!({
        "claude_present": true, "version": version, "connecte": connecte,
        "compte": j["email"], "methode": if jeton.is_some() { json!("jeton_un_an") } else { j["authMethod"].clone() },
        "echeance": jeton.as_ref().map(|x| x["expire"].clone()).unwrap_or(j["loginExpiresAt"].clone()),
        "jeton": jeton,
        "profil": dossier_profil().map(|d| d.to_string_lossy().to_string()).unwrap_or_default(),
    })
}

static CACHE: Mutex<Option<(Instant, Value)>> = Mutex::new(None);

/// État du compte du profil DossIzy (gardé 30 s : appelé à chaque lancement de l'IA)
pub(crate) fn statut(frais: bool) -> Value {
    if !frais {
        if let Some((t, v)) = CACHE.lock().ok().and_then(|c| c.clone()) { if t.elapsed() < Duration::from_secs(30) { return v; } }
    }
    let v = lire_statut();
    if let Ok(mut c) = CACHE.lock() { *c = Some((Instant::now(), v.clone())); }
    v
}

pub(crate) fn profil_connecte() -> bool { statut(false)["connecte"] == true }

#[tauri::command]
pub async fn atelier_compte_etat() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(|| statut(true)).await.map_err(|e| e.to_string())
}

/// Ouvre la connexion officielle de Claude dans une fenêtre visible (elle ouvre la page de connexion dans le navigateur)
#[tauri::command]
pub fn atelier_compte_connecter() -> Result<(), String> {
    let mut c = claude_profil()?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0000_0010); // CREATE_NEW_CONSOLE : la fenêtre de connexion est visible
    }
    c.args(["auth", "login"]).spawn().map_err(|e| format!("Impossible d'ouvrir la connexion Claude : {e}"))?;
    if let Ok(mut x) = CACHE.lock() { *x = None; }
    Ok(())
}

#[tauri::command]
pub async fn atelier_compte_deconnecter() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut c = claude_profil()?;
        let _ = c.args(["auth", "logout"]).output();
        // le jeton d'un an est retiré aussi (fichier chiffré supprimé, oublié en mémoire)
        if let Ok(f) = fichier_jeton() { let _ = fs::remove_file(f); }
        if let Ok(f) = fichier_info_jeton() { let _ = fs::remove_file(f); }
        if let Ok(mut g) = JETON.lock() { *g = None; }
        if let Ok(mut x) = CACHE.lock() { *x = None; }
        Ok(statut(true))
    }).await.map_err(|e| e.to_string())?
}

/// Profil d'un dossier : celui qu'il a déjà (gardé jusqu'au bout) ; un dossier NEUF prend le profil DossIzy s'il est
/// connecté ; les dossiers commencés avant (tours sans profil) restent sur le profil de l'utilisateur.
pub(crate) fn profil_du_dossier(etat: &Value) -> &'static str {
    match etat["profil"].as_str() {
        Some("dossizy") => "dossizy",
        Some(_) => "personnel",
        None => {
            let neuf = etat["tours"].as_array().map(|a| a.is_empty()).unwrap_or(true);
            if neuf && profil_connecte() { "dossizy" } else { "personnel" }
        }
    }
}

/// Message d'un tour arrêté par une connexion Claude expirée ou absente
fn refus_de_connexion(texte: &str) -> bool {
    let t = texte.to_lowercase();
    ["failed to authenticate", "invalid authentication", "authentication_error", "oauth token", "not logged in", "please run /login"].iter().any(|m| t.contains(m))
}

/// La connexion personnelle de l'utilisateur (~/.claude) est-elle perdue ? Seulement si Claude le dit clairement
/// (commande impossible ou réponse illisible : on ne conclut pas)
fn personnel_deconnecte() -> bool {
    let mut c = commande(&exe_claude());
    for (k, _) in std::env::vars() { if k.starts_with("CLAUDE") { c.env_remove(k); } }
    c.env_remove("ANTHROPIC_API_KEY").env_remove("ANTHROPIC_BASE_URL").env_remove("ANTHROPIC_AUTH_TOKEN");
    let j: Value = c.args(["auth", "status"]).output().ok().and_then(|o| serde_json::from_slice(&o.stdout).ok()).unwrap_or(Value::Null);
    j["loggedIn"] == false
}

fn copier_dossier(de: &std::path::Path, vers: &std::path::Path) -> std::io::Result<()> {
    fs::create_dir_all(vers)?;
    for e in fs::read_dir(de)?.flatten() {
        let cible = vers.join(e.file_name());
        if e.path().is_dir() { copier_dossier(&e.path(), &cible)?; } else { fs::copy(e.path(), cible)?; }
    }
    Ok(())
}

/// Copie la conversation `sid` d'un dossier d'un profil Claude à l'autre (l'original reste) ; faux si elle est introuvable
fn copier_conversation(de: &std::path::Path, vers: &std::path::Path, dossier: &std::path::Path, sid: &str) -> Result<bool, String> {
    if sid.is_empty() { return Ok(false); }
    let code = crate::atelier_menage::code_projet(dossier);
    let (source, cible) = (de.join("projects").join(&code), vers.join("projects").join(&code));
    let nom = format!("{sid}.jsonl");
    if !source.join(&nom).is_file() { return Ok(cible.join(&nom).is_file()); }
    if cible.join(&nom).is_file() { return Ok(true); }   // déjà copiée : jamais écrasée
    let texte = |e: std::io::Error| format!("Conversation du dossier impossible à copier : {e}");
    fs::create_dir_all(&cible).map_err(texte)?;
    if source.join(sid).is_dir() { copier_dossier(&source.join(sid), &cible.join(sid)).map_err(texte)?; }
    // le fichier principal en dernier et d'un coup : une copie interrompue ne passe jamais pour une conversation complète
    let provisoire = cible.join(format!("{sid}.copie"));
    fs::copy(source.join(&nom), &provisoire).map_err(texte)?;
    fs::rename(&provisoire, cible.join(&nom)).map_err(texte)?;
    Ok(true)
}

/// Profil avec lequel lancer un dossier. Dossier resté sur la connexion personnelle alors qu'elle a expiré : il passe sur
/// celle de DossIzy (si elle est connectée), conversation copiée. Conversation à reprendre introuvable : rien ne change.
pub(crate) fn profil_au_lancement(etat: &Value, dossier: &std::path::Path, reprise: bool) -> Result<&'static str, String> {
    let profil = profil_du_dossier(etat);
    if profil == "dossizy" || !profil_connecte() { return Ok(profil); }
    let refuse = etat["tours"].as_array().and_then(|a| a.last())
        .map(|t| t["erreur"] == true && refus_de_connexion(t["resultat"].as_str().unwrap_or(""))).unwrap_or(false);
    if !refuse && !personnel_deconnecte() { return Ok(profil); }
    if reprise {
        let personnel = PathBuf::from(std::env::var("USERPROFILE").map_err(|e| e.to_string())?).join(".claude");
        if !copier_conversation(&personnel, &dossier_profil()?, dossier, etat["sid"].as_str().unwrap_or(""))? { return Ok(profil); }
    }
    Ok("dossizy")
}

/// Date ISO (UTC) sans dépendance externe
mod chrono_lite {
    pub struct Date(u64);
    impl From<std::time::SystemTime> for Date {
        fn from(t: std::time::SystemTime) -> Self { Date(t.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)) }
    }
    impl Date {
        pub fn iso(&self) -> String {
            let jours = (self.0 / 86_400) as i64;
            let s = self.0 % 86_400;
            // algorithme civil (jours depuis 1970 → année, mois, jour)
            let z = jours + 719_468;
            let era = z.div_euclid(146_097);
            let doe = z - era * 146_097;
            let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
            let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
            let mp = (5 * doy + 2) / 153;
            let d = doy - (153 * mp + 2) / 5 + 1;
            let m = if mp < 10 { mp + 3 } else { mp - 9 };
            let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
            format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", s / 3600, s % 3600 / 60, s % 60)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dossiers_existants_gardent_leur_profil() {
        // commencé avant le lot 3 : des tours, pas de profil → personnel, quel que soit l'état de connexion
        assert_eq!(profil_du_dossier(&json!({ "tours": [{ "ms": 1 }] })), "personnel");
        assert_eq!(profil_du_dossier(&json!({ "profil": "personnel", "tours": [] })), "personnel");
        assert_eq!(profil_du_dossier(&json!({ "profil": "dossizy", "tours": [{ "ms": 1 }] })), "dossizy");
    }

    #[test]
    fn refus_de_connexion_reconnu() {
        assert!(refus_de_connexion("Failed to authenticate: this login reached its time limit and cannot be renewed."));
        assert!(refus_de_connexion("Not logged in · Please run /login"));
        assert!(!refus_de_connexion("L'IA s'est arrêtée avant la fin du tour."));
        assert!(!refus_de_connexion("FreshProcess demande une connexion (erreur 401)"));
    }

    /// Vrai poste, connexion personnelle expirée et DossIzy connecté : `BASCULE_ETAT=<etat.json> BASCULE_DOSSIER=<dossier>
    /// cargo test --lib bascule_reelle -- --ignored --nocapture` (l'état n'est pas modifié)
    #[test]
    #[ignore]
    fn bascule_reelle() {
        let etat = lire_json(std::path::Path::new(&std::env::var("BASCULE_ETAT").unwrap())).unwrap();
        let dossier = PathBuf::from(std::env::var("BASCULE_DOSSIER").unwrap());
        assert_eq!(profil_du_dossier(&etat), "personnel");
        assert!(personnel_deconnecte(), "connexion personnelle perdue");
        assert_eq!(profil_au_lancement(&etat, &dossier, true), Ok("dossizy"));
        // conversation introuvable dans les deux profils : le dossier ne bouge pas
        let mut perdu = etat.clone(); perdu["sid"] = json!("00000000-0000-4000-8000-000000000000");
        assert_eq!(profil_au_lancement(&perdu, &dossier, true), Ok("personnel"));
    }

    #[test]
    fn conversation_copiee_sans_toucher_l_original() {
        let t = std::env::temp_dir().join("dossizy_bascule_test");
        let _ = fs::remove_dir_all(&t);
        let (de, vers, dossier) = (t.join("perso"), t.join("dossizy"), std::path::Path::new("C:\\batizy\\2026-12-02_EXEMPLE"));
        let code = crate::atelier_menage::code_projet(dossier);
        assert_eq!(code, "C--batizy-2026-12-02-EXEMPLE");
        let source = de.join("projects").join(&code);
        fs::create_dir_all(source.join("abc").join("subagents")).unwrap();
        fs::write(source.join("abc.jsonl"), "conversation").unwrap();
        fs::write(source.join("abc").join("subagents").join("x.jsonl"), "sous-agent").unwrap();
        let cible = vers.join("projects").join(&code);
        assert_eq!(copier_conversation(&de, &vers, dossier, "absente"), Ok(false));
        assert_eq!(copier_conversation(&de, &vers, dossier, "abc"), Ok(true));
        assert_eq!(fs::read_to_string(cible.join("abc.jsonl")).unwrap(), "conversation");
        assert_eq!(fs::read_to_string(cible.join("abc").join("subagents").join("x.jsonl")).unwrap(), "sous-agent");
        assert!(source.join("abc.jsonl").is_file(), "l'original reste");
        // la suite écrite dans le profil DossIzy n'est jamais écrasée par l'ancienne
        fs::write(cible.join("abc.jsonl"), "conversation et suite").unwrap();
        assert_eq!(copier_conversation(&de, &vers, dossier, "abc"), Ok(true));
        assert_eq!(fs::read_to_string(cible.join("abc.jsonl")).unwrap(), "conversation et suite");
        let _ = fs::remove_dir_all(&t);
    }

    #[test]
    fn reglages_du_profil() {
        let d = std::env::temp_dir().join("dossizy_profil_test");
        let _ = fs::remove_dir_all(&d);
        std::env::set_var("DOSSIZY_OUTILS", &d);
        let p = preparer_profil().unwrap();
        let s = lire_json(&p.join("settings.json")).unwrap();
        assert_eq!(s["model"], MODELE);
        assert_eq!(s["advisorModel"], "fable");
        assert_eq!(s["cleanupPeriodDays"], 3650);
        assert_eq!(s["autoMemoryEnabled"], true);
        assert!(s["autoMemoryDirectory"].as_str().unwrap().ends_with("memoire-poste"));
        assert_eq!(s["modelSettings"]["claude-opus-5-5"]["autoCompactWindow"], 1_000_000);
        std::env::remove_var("DOSSIZY_OUTILS");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn jeton_et_date() {
        assert!(jeton_valide("sk-ant-oat01-abcdefghijklmnopqrstuvwxyz0123456789_-ABCD"));
        assert!(!jeton_valide("sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789"));
        assert!(!jeton_valide("sk-ant-oat01-abc def"));
        let d: chrono_lite::Date = (std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_797_006_000)).into();
        assert!(d.iso().starts_with("2026-12-11T"));
    }

    #[test]
    #[ignore]
    fn dpapi_aller_retour() {
        let c = dpapi(true, "sk-ant-oat01-essai-de-chiffrement-0123456789").unwrap();
        assert_ne!(c, "sk-ant-oat01-essai-de-chiffrement-0123456789");
        assert_eq!(dpapi(false, &c).unwrap(), "sk-ant-oat01-essai-de-chiffrement-0123456789");
    }

    #[test]
    fn jeton_trouve_dans_la_sortie() {
        let s = "Ouverture du navigateur...\n\nVotre jeton : sk-ant-oat01-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-zz\nGardez-le précieusement.";
        assert_eq!(trouver_jeton(s).unwrap(), "sk-ant-oat01-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-zz");
        assert!(trouver_jeton("aucun jeton ici").is_none());
    }

    /// La ligne de cmd.exe lance bien claude (vérifié avec --version, sans fenêtre : /c au lieu de /k)
    #[test]
    #[cfg(windows)]
    fn ligne_cmd_lance_claude() {
        use std::os::windows::process::CommandExt;
        let exe = exe_claude();
        if !exe.is_file() { return; }
        let ligne = ligne_cmd_jeton(&exe, "--version").replacen("/k", "/c", 1);
        let o = commande(std::path::Path::new("cmd.exe")).raw_arg(ligne).output().unwrap();
        let s = String::from_utf8_lossy(&o.stdout);
        println!("LIGNE CMD : {}", ligne_cmd_jeton(&exe, "--version"));
        println!("SORTIE : {}", s.trim());
        assert!(s.contains("Claude Code"), "sortie : {s} / {}", String::from_utf8_lossy(&o.stderr));
    }
}
