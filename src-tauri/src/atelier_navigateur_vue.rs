//! DossIzy — navigateur INTÉGRÉ à GraphiDesk (Jordan, 15/12/2026 : « dans GraphiDesk, qu'on comprenne que cette fenêtre est à
//! lui ; la réduire pour le laisser bosser, l'agrandir pour voir ce qu'il fait, écran scindé… »).
//!
//! Un navigateur ouvert = une vue web ENFANT de la fenêtre principale (WebView2). Le COMPTE porte les connexions (un dossier de
//! données) et le port de pilotage local (127.0.0.1) sur lequel le connecteur de DossIzy se branche, exactement comme sur Chrome.
//! Chaque DOSSIER a SA vue sur ce compte (Jordan, 30/12/2026 : « ne pas voir le navigateur d'un autre et pouvoir en avoir
//! plusieurs, un par discussion ») : mêmes connexions, page à lui. WebView2 impose les mêmes options à toutes les vues d'un même
//! dossier de données, donc UN port par compte : la vue est désignée par son identifiant interne (`cible`), que le connecteur
//! utilise pour ne piloter que la sienne. L'écran DossIzy (React) dit où placer la vue (réduit / écran scindé / plein écran).
//!
//! Le connecteur (Node) ne peut pas créer de vue lui-même : il dépose une demande dans `<DossIzy-Outils>\navigateur\demandes\`
//! et GraphiDesk répond dans `reponses\`. GraphiDesk signale qu'il est là par `navigateur\graphidesk.json` (battement).
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Url, WebviewBuilder, WebviewUrl};

#[derive(Clone)]
struct Vue { label: String, compte: String, port: u16, dossier: Option<String>, nom: String, cible: String }

/// Vues ouvertes, par label (« nav-1 », « nav-2 »…)
static VUES: Mutex<Option<HashMap<String, Vue>>> = Mutex::new(None);
/// Port de pilotage de chaque compte : gardé jusqu'à la fermeture de GraphiDesk (toutes les vues du compte le partagent)
static PORTS: Mutex<Option<HashMap<String, u16>>> = Mutex::new(None);
static NUMERO: AtomicU32 = AtomicU32::new(1);
/// Une ouverture à la fois : deux demandes simultanées du même dossier ne créent pas deux vues
static OUVERTURE: Mutex<()> = Mutex::new(());

fn vues() -> std::sync::MutexGuard<'static, Option<HashMap<String, Vue>>> {
    let mut g = VUES.lock().unwrap_or_else(|e| e.into_inner());
    if g.is_none() { *g = Some(HashMap::new()); }
    g
}

fn dossier() -> Result<PathBuf, String> {
    if let Ok(d) = std::env::var("DOSSIZY_NAVIGATEUR") { return Ok(PathBuf::from(d)); }
    Ok(crate::atelier_outils::racine_outils()?.join("navigateur"))
}

fn compte(id: &str) -> Option<Value> {
    let r = crate::atelier::lire_json(&dossier().ok()?.join("comptes.json"))?;
    r["comptes"].as_array()?.iter().find(|c| c["id"] == id).cloned()
}

fn port_libre() -> Result<u16, String> {
    let l = std::net::TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    Ok(l.local_addr().map_err(|e| e.to_string())?.port())
}

fn port_du_compte(id: &str) -> Result<u16, String> {
    let mut g = PORTS.lock().unwrap_or_else(|e| e.into_inner());
    let m = g.get_or_insert_with(HashMap::new);
    if let Some(p) = m.get(id) { return Ok(*p); }
    let p = port_libre()?;
    m.insert(id.to_string(), p);
    Ok(p)
}

/// La vue de ce dossier sur ce compte (`None` = sans dossier : réglages, lecture des tâches FreshProcess par GraphiDesk)
fn trouver(m: &HashMap<String, Vue>, compte: &str, dossier: Option<&str>) -> Option<Vue> {
    m.values().find(|v| v.compte == compte && v.dossier.as_deref() == dossier).cloned()
}

/// Identifiant interne de la page (cible CDP) : stable tant que la vue est ouverte, même quand elle change de site.
/// À ne pas appeler depuis le fil de l'interface (c'est lui qui répond).
fn cible_de(w: &tauri::Webview) -> Result<String, String> {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows_core::HSTRING;
    let (tx, rx) = std::sync::mpsc::channel::<String>();
    w.with_webview(move |p| unsafe {
        let Ok(c) = p.controller().CoreWebView2() else { return };
        let fini = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |_, reponse| { let _ = tx.send(reponse); Ok(()) }));
        let _ = c.CallDevToolsProtocolMethod(&HSTRING::from("Target.getTargetInfo"), &HSTRING::from("{}"), &fini);
    }).map_err(|e| e.to_string())?;
    let r = rx.recv_timeout(Duration::from_secs(15)).map_err(|_| "la vue du navigateur ne répond pas".to_string())?;
    serde_json::from_str::<Value>(&r).ok()
        .and_then(|v| v["targetInfo"]["targetId"].as_str().map(String::from))
        .ok_or_else(|| "vue du navigateur sans identifiant".to_string())
}

/// Ouvre (ou retrouve) la vue du dossier sur ce compte ; elle naît HORS de l'écran, l'interface la place ensuite.
fn ouvrir(app: &AppHandle, id: &str, adresse: Option<&str>, dossier_session: Option<&str>, discret: bool) -> Result<Vue, String> {
    let _une_a_la_fois = OUVERTURE.lock().unwrap_or_else(|e| e.into_inner());
    // le verrou est relâché AVANT la suite (un `if let` sur vues() le garderait pendant tout le bloc : blocage, 15/12/2026)
    let existante = vues().as_ref().and_then(|m| trouver(m, id, dossier_session));
    if let Some(v) = existante {
        if let Some(w) = app.get_webview(&v.label) {
            if let Some(u) = adresse.and_then(|a| a.parse::<Url>().ok()) { let _ = w.navigate(u); }
            // vue déjà ouverte : pas d'« ouvert » (il rouvrirait l'écran scindé alors que le graphiste l'a réduit)
            let _ = app.emit("dossizy-navigateur", json!({ "compte": id, "vue": v.label, "action": "maj", "dossier": dossier_session }));
            return Ok(v);
        }
        if let Some(m) = vues().as_mut() { m.remove(&v.label); }
    }
    let c = compte(id).ok_or_else(|| format!("compte de navigateur inconnu : {id}"))?;
    let depart = adresse.map(String::from).or_else(|| c["depart"].as_str().map(String::from)).unwrap_or_else(|| "about:blank".into());
    let url: Url = depart.parse().map_err(|e| format!("adresse invalide {depart} : {e}"))?;
    let fenetre = app.get_window("main").ok_or("fenêtre principale introuvable")?;
    let port = port_du_compte(id)?;
    let donnees = dossier()?.join("vues").join(id);
    std::fs::create_dir_all(&donnees).map_err(|e| e.to_string())?;
    let label = format!("nav-{}", NUMERO.fetch_add(1, Ordering::Relaxed));
    let (app2, label2) = (app.clone(), label.clone());
    let builder = WebviewBuilder::new(&label, WebviewUrl::External(url))
        .data_directory(donnees)
        // DossIzy ouvre un site pendant que le graphiste écrit dans un autre dossier : sa frappe ne doit pas partir dans la page
        .focused(false)
        // glisser-déposer de fichiers DANS la page (dépôt d'un BAT sur une tâche FreshProcess, d'un PDF chez un fournisseur…) :
        // sans ça, Tauri capte le fichier pour lui-même et la page ne reçoit rien (Jordan, 16/12/2026)
        .disable_drag_drop_handler()
        // réglages WebView2 par défaut de Tauri + port de pilotage local (jamais ouvert au réseau)
        .additional_browser_args(&format!(
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port} --remote-debugging-address=127.0.0.1"))
        // un lien « nouvel onglet » s'ouvre DANS la vue (pas de fenêtre volante)
        .on_new_window(move |u, _| {
            if let Some(w) = app2.get_webview(&label2) { let _ = w.navigate(u); }
            tauri::webview::NewWindowResponse::Deny
        });
    let w = fenetre.add_child(builder, PhysicalPosition::new(-30000, -30000), PhysicalSize::new(1400u32, 950u32))
        .map_err(|e| format!("vue intégrée impossible : {e}"))?;
    let nom = c["nom"].as_str().unwrap_or(id).to_string();
    let cible = match cible_de(&w) { Ok(c) => c, Err(e) => { let _ = w.close(); return Err(e); } };
    let v = Vue { label: label.clone(), compte: id.to_string(), port, dossier: dossier_session.map(String::from), nom, cible };
    if let Some(m) = vues().as_mut() { m.insert(label.clone(), v.clone()); }
    // « discret » : ouverte par une lecture de GraphiDesk (tâches FreshProcess…) : le panneau ne s'ouvre pas tout seul
    let _ = app.emit("dossizy-navigateur", json!({ "compte": id, "vue": label, "action": if discret { "ouvert_discret" } else { "ouvert" }, "dossier": dossier_session }));
    Ok(v)
}

/// Ferme les vues choisies (les connexions du compte restent enregistrées)
fn fermer(app: &AppHandle, choisie: impl Fn(&Vue) -> bool) -> Result<(), String> {
    let mut retirees = vec![];
    if let Some(m) = vues().as_mut() { m.retain(|_, v| { let f = choisie(v); if f { retirees.push(v.clone()); } !f }); }
    let mut erreur = None;
    for v in retirees {
        if let Some(w) = app.get_webview(&v.label) { if let Err(e) = w.close() { erreur = Some(e.to_string()); } }
        let _ = app.emit("dossizy-navigateur", json!({ "compte": v.compte, "vue": v.label, "action": "ferme", "dossier": v.dossier }));
    }
    erreur.map_or(Ok(()), Err)
}

/// Dossier archivé : ses navigateurs ne servent plus (ceux des autres dossiers restent)
pub(crate) fn fermer_dossier(app: &AppHandle, id: &str) {
    let _ = fermer(app, |v| v.dossier.as_deref() == Some(id));
}

/// Battement + traitement des demandes du connecteur (un fil à part, toutes les 300 ms)
pub fn demarrer(app: AppHandle) {
    std::thread::spawn(move || {
        let mut dernier_battement = std::time::Instant::now() - Duration::from_secs(60);
        loop {
            // Rien chez un poste sans DossIzy (graphistes) : ni dossier créé ni fichier écrit tant que `DossIzy-Outils` n'existe pas.
            if let Some(d) = dossier().ok().filter(|d| d.parent().is_some_and(|p| p.is_dir())) {
                if dernier_battement.elapsed() >= Duration::from_secs(2) {
                    let _ = std::fs::create_dir_all(&d);
                    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|x| x.as_millis() as u64).unwrap_or(0);
                    let _ = std::fs::write(d.join("graphidesk.json"), json!({ "pid": std::process::id(), "t": t }).to_string());
                    dernier_battement = std::time::Instant::now();
                }
                let dem = d.join("demandes");
                if let Ok(rd) = std::fs::read_dir(&dem) {
                    for e in rd.flatten() {
                        let p = e.path();
                        if p.extension().and_then(|x| x.to_str()) != Some("json") { continue; }
                        let Some(v) = crate::atelier::lire_json(&p) else { continue };   // en cours d'écriture : prochain tour
                        let _ = std::fs::remove_file(&p);
                        let compte = v["compte"].as_str().unwrap_or_default().to_string();
                        let rep = match v["action"].as_str().unwrap_or_default() {
                            // connecteur d'avant « une vue par dossier » (outils pas mis à jour) : il piloterait la dernière page
                            // ouverte du compte, peut-être celle d'un autre dossier → refusé
                            "ouvrir" if v["par_dossier"] != true => json!({ "erreur": "les outils de DossIzy ne sont pas à jour : le graphiste doit les mettre à jour (DossIzy > Réglages > Outils) avant d'utiliser le navigateur" }),
                            "ouvrir" => match ouvrir(&app, &compte, v["adresse"].as_str(), v["dossier"].as_str(), v["discret"] == true) {
                                Ok(o) => json!({ "port": o.port, "cible": o.cible, "vue": o.label }), Err(x) => json!({ "erreur": x }) },
                            // avec un dossier : sa vue seulement ; sans (réglages, compte supprimé) : toutes celles du compte
                            "fermer" => match fermer(&app, |x| x.compte == compte && v["dossier"].as_str().map_or(true, |d| x.dossier.as_deref() == Some(d))) { Ok(()) => json!({ "ferme": true }), Err(x) => json!({ "erreur": x }) },
                            a => json!({ "erreur": format!("demande inconnue : {a}") }),
                        };
                        let r = d.join("reponses");
                        let _ = std::fs::create_dir_all(&r);
                        if let Some(n) = p.file_name() {
                            let tmp = r.join(format!("{}.tmp", n.to_string_lossy()));
                            if std::fs::write(&tmp, rep.to_string()).is_ok() { let _ = std::fs::rename(&tmp, r.join(n)); }
                        }
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(300));
        }
    });
}

// ------------------------------------------------------------------ commandes de l'écran DossIzy

/// Vues ouvertes : identifiant de la vue, compte, nom, dossier qui s'en sert, adresse en cours
#[tauri::command]
pub fn atelier_navigateur_vues(app: AppHandle) -> Vec<Value> {
    let mut liste: Vec<Vue> = vues().as_ref().map(|m| m.values().cloned().collect()).unwrap_or_default();
    liste.sort_by_key(|v| (v.label.len(), v.label.clone()));   // ordre d'ouverture, stable d'un appel à l'autre
    let mut out = vec![];
    for v in liste {
        let Some(w) = app.get_webview(&v.label) else { continue };
        let url = w.url().map(|u| u.to_string()).unwrap_or_default();
        out.push(json!({ "vue": v.label, "compte": v.compte, "nom": v.nom, "dossier": v.dossier, "adresse": url }));
    }
    out
}

/// Place une vue (pixels physiques de la fenêtre) ; `l` ou `h` à 0 = hors de l'écran (elle continue de tourner)
#[tauri::command]
pub fn atelier_navigateur_vue_placer(app: AppHandle, vue: String, x: i32, y: i32, l: u32, h: u32) -> Result<(), String> {
    let Some(v) = vues().as_ref().and_then(|m| m.get(&vue)).cloned() else { return Ok(()) };
    let w = app.get_webview(&v.label).ok_or("vue fermée")?;
    if l == 0 || h == 0 {
        w.set_position(PhysicalPosition::new(-30000, -30000)).map_err(|e| e.to_string())?;
    } else {
        w.set_size(PhysicalSize::new(l, h)).map_err(|e| e.to_string())?;
        w.set_position(PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// `retour`, `suivant`, `recharger`, `aller` (adresse), `fermer`
#[tauri::command]
pub async fn atelier_navigateur_vue_action(app: AppHandle, vue: String, action: String, adresse: Option<String>) -> Result<(), String> {
    match action.as_str() {
        "fermer" => fermer(&app, |v| v.label == vue),
        _ => {
            let Some(v) = vues().as_ref().and_then(|m| m.get(&vue)).cloned() else { return Err("vue fermée".into()) };
            let w = app.get_webview(&v.label).ok_or("vue fermée")?;
            match action.as_str() {
                "retour" => w.eval("history.back()").map_err(|e| e.to_string()),
                "suivant" => w.eval("history.forward()").map_err(|e| e.to_string()),
                "recharger" => w.eval("location.reload()").map_err(|e| e.to_string()),
                "aller" => {
                    let u: Url = adresse.unwrap_or_default().parse().map_err(|e| format!("adresse invalide : {e}"))?;
                    w.navigate(u).map_err(|e| e.to_string())
                }
                a => Err(format!("action inconnue : {a}")),
            }
        }
    }
}

/// Hôte sans « www. » (« https://www.pixartprinting.fr/x » → « pixartprinting.fr »)
fn hote(adresse: &str) -> String {
    let a = if adresse.contains("://") { adresse.to_string() } else { format!("https://{adresse}") };
    a.parse::<Url>().ok().and_then(|u| u.host_str().map(|h| h.trim_start_matches("www.").to_lowercase())).unwrap_or_default()
}
fn meme_site(page: &str, fiche: &str) -> bool {
    !page.is_empty() && !fiche.is_empty() && (page == fiche || page.ends_with(&format!(".{fiche}")) || fiche.ends_with(&format!(".{page}")))
}

/// Remplissage des identifiants d'une fiche « Sites internet » dans la vue (Jordan, 15/12/2026) : à la demande du graphiste,
/// jamais de l'IA (le mot de passe va de GraphiDesk à la page sans passer par le connecteur). Ne VALIDE PAS le formulaire :
/// c'est le graphiste qui clique « Se connecter ». Refusé si la page n'est pas sur le site de la fiche (anti-hameçonnage).
#[tauri::command]
pub fn atelier_navigateur_vue_remplir(app: AppHandle, vue: String, site: String, identifiant: String, mot_de_passe: String) -> Result<(), String> {
    let Some(v) = vues().as_ref().and_then(|m| m.get(&vue)).cloned() else { return Err("vue fermée".into()) };
    let w = app.get_webview(&v.label).ok_or("vue fermée")?;
    let page = w.url().map(|u| u.host_str().unwrap_or_default().trim_start_matches("www.").to_lowercase()).unwrap_or_default();
    if !meme_site(&page, &hote(&site)) {
        return Err(format!("la page affichée ({page}) n'est pas sur le site de la fiche ({}) : rien n'a été rempli", hote(&site)));
    }
    let js = format!(r#"(() => {{
  const ID = {id}, MDP = {mdp};
  const visible = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length) && getComputedStyle(e).visibility !== "hidden";
  const poser = (e, v) => {{
    const proto = Object.getPrototypeOf(e); const d = Object.getOwnPropertyDescriptor(proto, "value");
    if (d && d.set) d.set.call(e, v); else e.value = v;
    e.dispatchEvent(new Event("input", {{ bubbles: true }})); e.dispatchEvent(new Event("change", {{ bubbles: true }}));
  }};
  const champs = [...document.querySelectorAll("input")].filter(visible);
  const mdp = champs.find((e) => e.type === "password");
  const avant = mdp ? champs.slice(0, champs.indexOf(mdp)) : champs;
  const nom = (e) => ((e.name || "") + " " + (e.id || "") + " " + (e.autocomplete || "") + " " + (e.placeholder || "")).toLowerCase();
  const ident = [...avant].reverse().find((e) => e.type === "email" || /user|login|mail|identifiant|ident|username/.test(nom(e)))
    || [...avant].reverse().find((e) => e.type === "text");
  if (ident && ID) poser(ident, ID);
  if (mdp && MDP) {{ poser(mdp, MDP); mdp.focus(); }} else if (ident) ident.focus();
}})();"#, id = serde_json::to_string(&identifiant).unwrap_or_default(), mdp = serde_json::to_string(&mot_de_passe).unwrap_or_default());
    w.eval(js).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn une_vue_par_dossier() {
        let vue = |label: &str, compte: &str, dossier: Option<&str>| (label.to_string(), Vue { label: label.into(), compte: compte.into(), port: 1,
            dossier: dossier.map(String::from), nom: String::new(), cible: String::new() });
        let m: HashMap<String, Vue> = [vue("nav-1", "fp", Some("A")), vue("nav-2", "fp", Some("B")), vue("nav-3", "fp", None), vue("nav-4", "pix", Some("A"))].into();
        let label = |c, d| trouver(&m, c, d).map(|v| v.label);
        assert_eq!(label("fp", Some("A")).as_deref(), Some("nav-1"));
        assert_eq!(label("fp", Some("B")).as_deref(), Some("nav-2"));
        assert_eq!(label("fp", None).as_deref(), Some("nav-3"));
        assert_eq!(label("pix", Some("A")).as_deref(), Some("nav-4"));
        assert_eq!(label("pix", Some("B")), None, "jamais la vue d'un autre dossier");
        assert_eq!(label("pix", None), None);
    }
    #[test]
    fn site_de_la_fiche() {
        assert_eq!(hote("https://www.pixartprinting.fr/espace-perso/"), "pixartprinting.fr");
        assert_eq!(hote("pixartprinting.fr"), "pixartprinting.fr");
        assert!(meme_site("pixartprinting.fr", "pixartprinting.fr"));
        assert!(meme_site("compte.pixartprinting.fr", "pixartprinting.fr"));
        assert!(meme_site("pixartprinting.fr", "compte.pixartprinting.fr"));
        assert!(!meme_site("pixartprinting.fr.evil.com", "pixartprinting.fr"));
        assert!(!meme_site("evilpixartprinting.fr", "pixartprinting.fr"));
        assert!(!meme_site("", "pixartprinting.fr"));
    }
}
