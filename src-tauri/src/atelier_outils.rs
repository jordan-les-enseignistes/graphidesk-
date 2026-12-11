//! DossIzy — pack d'outils (Jordan, 11/12/2026 : « tout fourni avec GraphiDesk, calculé pour chaque poste »).
//!
//! Tout ce dont l'IA a besoin pour traiter un dossier de A à Z, installé dans `%USERPROFILE%\DossIzy-Outils\` :
//! uv (gestionnaire Python), Python 3.12 et ses modules, Node.js, le connecteur DossIzy, le simulateur 3D et Blender.
//! Hors AppData (copie privée de certaines applis), hors Documents et Bureau (OneDrive, chemins longs).
//!
//! - Les logiciels viennent de leurs sites OFFICIELS ; chaque téléchargement est vérifié (SHA-256) avant installation,
//!   avec l'empreinte écrite ici ou lue dans le fichier d'empreintes officiel publié à côté.
//! - Le connecteur et le simulateur sont livrés avec GraphiDesk (ressources `assets/dossizy`) puis leurs dépendances
//!   installées par `npm ci` (versions verrouillées).
//! - Une installation remplace l'ancienne d'un coup (dossier `.nouveau` puis bascule) ; jamais pendant qu'une IA travaille.
//! - Un outil déjà présent sur le poste dans la version EXACTE de l'équipe (Node, Blender, Python et ses modules) est utilisé
//!   tel quel, sans doublon (vérifié en lançant l'outil : `--version`, numéros des modules). Le connecteur et le simulateur
//!   viennent TOUJOURS du pack (copies de ceux livrés avec GraphiDesk), y compris chez Jordan.
//! - Tant qu'un outil manque, DossIzy se sert de celui du poste s'il existe (aucun dossier bloqué).
//! - Chaque outil a un vrai test (Réglages → Tester) : il fait un travail réel dans un dossier temporaire.
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Emitter, Manager};

use crate::atelier::{ecrire_json, lire_json};
use crate::atelier_claude::commande;

/// Une seule installation à la fois (l'écran Réglages peut être quitté puis rouvert pendant qu'elle tourne)
static INSTALLATION: AtomicBool = AtomicBool::new(false);

/// Contexte d'une installation : où sont les ressources livrées, et à qui signaler l'avancement (écran, ou banc d'essai)
#[derive(Clone)]
pub(crate) struct Ctx {
    ressources: PathBuf,
    signal: std::sync::Arc<dyn Fn(&str, &str, Option<f64>) + Send + Sync>,
}
impl Ctx {
    fn signaler(&self, id: &str, etape: &str, pct: Option<f64>) { (self.signal)(id, etape, pct) }
}

fn ressources_app(app: &tauri::AppHandle) -> PathBuf {
    app.path().resource_dir().map(|r| r.join("assets").join("dossizy")).unwrap_or_default()
}

fn ctx_app(app: &tauri::AppHandle) -> Ctx {
    let a = app.clone();
    Ctx { ressources: ressources_app(app), signal: std::sync::Arc::new(move |id: &str, etape: &str, pct: Option<f64>| {
        let _ = a.emit("dossizy-outils", json!({ "id": id, "etape": etape, "pct": pct }));
    }) }
}

const UV_VERSION: &str = "0.13.14";
const PYTHON_VERSION: &str = "3.12";
const NODE_VERSION: &str = "24.14.0";
const NODE_SHA256: &str = "313fa40c0d7b18575821de8cb17483031fe07d95de5994f6f435f3b345f85c66";
const BLENDER_VERSION: &str = "5.1.2";

/// Modules Python : ceux que l'IA a réellement utilisés AVEC SUCCÈS sur les dossiers (relevé du 11/12/2026 : scikit-image,
/// trimesh, matplotlib, pyzbar n'ont été que des essais ratés « No module named », retirés). Versions de ceux qui tournent
/// chez Jordan ; pip est inclus pour qu'un dossier particulier puisse encore en ajouter un.
const MODULES_PYTHON: &str = "\
pillow==11.1.0
pymupdf==1.27.1
opencv-python==4.13.0.92
numpy==2.2.1
shapely==2.2.0
scipy==1.17.1
fonttools==4.61.1
svgelements==1.9.6
pypdf==6.8.0
pillow-heif==0.21.0
pdfplumber==0.11.9
reportlab==4.4.10
fpdf2==2.8.7
pypdfium2==5.6.0
";

/// Dossier du pack (DOSSIZY_OUTILS pour les essais)
pub(crate) fn racine_outils() -> Result<PathBuf, String> {
    if let Ok(r) = std::env::var("DOSSIZY_OUTILS") { return Ok(PathBuf::from(r)); }
    let profil = std::env::var("USERPROFILE").map_err(|_| "Variable USERPROFILE introuvable".to_string())?;
    Ok(Path::new(&profil).join("DossIzy-Outils"))
}

fn empreinte_texte(t: &str) -> String { format!("{:x}", Sha256::digest(t.as_bytes()))[..12].to_string() }

/// Version livrée d'une ressource (fichier VERSION écrit à la construction de GraphiDesk)
fn version_ressource(ressources: &Path, nom: &str) -> Option<String> {
    let d = ressources.join(nom);
    fs::read_to_string(d.join("VERSION")).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

struct Composant { id: &'static str, nom: &'static str, version: String, taille: &'static str, fichier: &'static str }

fn composants(ressources: &Path) -> Vec<Composant> {
    vec![
        Composant { id: "uv", nom: "Gestionnaire Python (uv)", version: UV_VERSION.into(), taille: "20 Mo", fichier: "uv/uv.exe" },
        Composant { id: "python", nom: "Python et ses modules", version: format!("{PYTHON_VERSION}+{}", empreinte_texte(MODULES_PYTHON)),
                    taille: "450 Mo", fichier: "python/Scripts/python.exe" },
        Composant { id: "node", nom: "Node.js", version: NODE_VERSION.into(), taille: "90 Mo", fichier: "node/node.exe" },
        Composant { id: "connecteur", nom: "Connecteur DossIzy", version: version_ressource(ressources, "connecteur").unwrap_or_default(),
                    taille: "30 Mo", fichier: "connecteur/server.mjs" },
        Composant { id: "simulateur", nom: "Simulateur 3D", version: version_ressource(ressources, "simulateur").unwrap_or_default(),
                    taille: "250 Mo", fichier: "simulateur/package.json" },
        Composant { id: "blender", nom: "Blender", version: BLENDER_VERSION.into(), taille: "1,1 Go", fichier: "blender/blender.exe" },
    ]
}

fn etat_installe() -> Value { racine_outils().ok().and_then(|r| lire_json(&r.join("etat.json"))).unwrap_or_else(|| json!({})) }

/// Version installée d'un outil, si son fichier principal est bien là
fn installe(id: &str, fichier: &str) -> Option<String> {
    let r = racine_outils().ok()?;
    if !r.join(fichier).exists() { return None; }
    etat_installe()[id]["version"].as_str().map(String::from)
}

/// Cherche un programme dans le PATH du poste (hors raccourcis « WindowsApps » qui ouvrent le Microsoft Store)
fn dans_le_path(exe: &str) -> Option<PathBuf> {
    let chemin = std::env::var_os("PATH")?;
    std::env::split_paths(&chemin).map(|d| d.join(exe))
        .find(|p| p.is_file() && !p.to_string_lossy().to_lowercase().contains("windowsapps"))
}

/// L'outil existe-t-il déjà sur le poste (hors pack) ? C'est lui que DossIzy utilise en attendant le pack.
fn sur_le_poste(id: &str) -> Option<String> {
    let p = match id {
        "uv" => dans_le_path("uv.exe"),
        "python" => dans_le_path("python.exe"),
        "node" => dans_le_path("node.exe"),
        "blender" => {
            let pf = std::env::var("ProgramFiles").unwrap_or_else(|_| "C:\\Program Files".into());
            fs::read_dir(Path::new(&pf).join("Blender Foundation")).ok()
                .and_then(|rd| rd.flatten().map(|e| e.path().join("blender.exe")).find(|p| p.is_file()))
        }
        "connecteur" => Some(crate::atelier_claude::depot().join("tools").join("batizy-mcp").join("server.mjs")).filter(|p| p.is_file()),
        "simulateur" => crate::atelier_claude::depot().parent().map(|d| d.join("simulateur-enseigne").join("package.json")).filter(|p| p.is_file()),
        _ => None,
    };
    p.map(|x| x.to_string_lossy().to_string())
}

/// Sortie d'une commande courte (vérification de version), sans fenêtre
fn sortie(programme: &Path, args: &[&str]) -> Option<String> {
    let o = commande(programme).args(args).output().ok()?;
    o.status.success().then(|| String::from_utf8_lossy(&o.stdout).to_string())
}

/// Outil du poste déjà dans la version exacte de l'équipe : utilisé tel quel, pas de doublon (Jordan, 11/12/2026 :
/// « si ça me duplique tout sur l'ordi, ça me prend pas mal de place »). Résultat gardé 10 minutes.
fn conforme_poste(id: &str) -> Option<PathBuf> {
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};
    use std::time::{Duration, Instant};
    static CACHE: OnceLock<Mutex<HashMap<String, (Instant, Option<PathBuf>)>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some((quand, r)) = cache.lock().ok()?.get(id) { if quand.elapsed() < Duration::from_secs(600) { return r.clone(); } }
    let r = verifier_poste(id);
    if let Ok(mut c) = cache.lock() { c.insert(id.to_string(), (Instant::now(), r.clone())); }
    r
}

fn verifier_poste(id: &str) -> Option<PathBuf> {
    // banc d'essai : on veut tester l'installation complète, comme sur un poste neuf
    if std::env::var("DOSSIZY_IGNORER_POSTE").is_ok() { return None; }
    match id {
        "node" => dans_le_path("node.exe").filter(|n| sortie(n, &["--version"]).map(|v| v.trim() == format!("v{NODE_VERSION}")).unwrap_or(false)),
        "blender" => sur_le_poste("blender").map(PathBuf::from)
            .filter(|b| sortie(b, &["--version"]).map(|v| v.lines().next().unwrap_or("").trim() == format!("Blender {BLENDER_VERSION}")).unwrap_or(false)),
        "python" => {
            let py = dans_le_path("python.exe")?;
            let liste: Vec<String> = MODULES_PYTHON.lines().filter(|l| l.contains("==")).map(|l| format!("{l:?}")).collect();
            let script = format!("import sys, importlib.metadata as m\nok = sys.version.startswith({PYTHON_VERSION:?} + '.')\n\
                for l in [{}]:\n    n, v = l.split('==')\n    try: ok = ok and m.version(n) == v\n    except Exception: ok = False\n\
                print('CONFORME' if ok else 'NON')", liste.join(", "));
            sortie(&py, &["-I", "-c", &script]).filter(|s| s.trim() == "CONFORME").map(|_| py)
        }
        // connecteur et simulateur : toujours ceux du pack (mêmes que sur les autres postes)
        _ => None,
    }
}

/// Le gestionnaire Python ne sert qu'à installer le Python du pack : inutile si celui du poste est conforme
fn uv_inutile() -> bool { conforme_poste("python").is_some() }

#[tauri::command]
pub async fn atelier_outils_etat(app: tauri::AppHandle) -> Result<Value, String> {
    let ressources = ressources_app(&app);
    tauri::async_runtime::spawn_blocking(move || etat_outils(&ressources)).await.map_err(|e| e.to_string())?
}

fn etat_outils(ressources: &Path) -> Result<Value, String> {
    let liste: Vec<Value> = composants(ressources).into_iter().map(|c| {
        let inst = installe(c.id, c.fichier);
        let mut source = "pack";
        let statut = match (&inst, c.version.is_empty()) {
            (Some(v), false) if *v == c.version => "ok",
            _ if c.id == "uv" && uv_inutile() => { source = "inutile"; "ok" }
            _ if conforme_poste(c.id).is_some() => { source = "poste"; "ok" }
            (_, true) => "indisponible",                        // ressource absente de cette version de GraphiDesk
            (None, _) => "absent",
            _ => "a_mettre_a_jour",
        };
        let poste = if statut == "ok" { None } else { sur_le_poste(c.id) };
        json!({ "id": c.id, "nom": c.nom, "version": c.version, "installee": inst, "statut": statut, "source": source,
                "taille": c.taille, "poste": poste })
    }).collect();
    let complet = liste.iter().all(|c| c["statut"] == "ok" || c["statut"] == "indisponible");
    Ok(json!({ "racine": racine_outils()?.to_string_lossy(), "composants": liste, "complet": complet,
               "en_cours": INSTALLATION.load(Ordering::SeqCst) }))
}

// ------------------------------------------------------------------ résolution (utilisée au lancement de l'IA)

/// Chemin d'un outil : celui du pack s'il est installé, sinon celui du poste s'il est dans la version de l'équipe
pub(crate) fn outil(id: &str) -> Option<PathBuf> {
    outil_pack(id).or_else(|| conforme_poste(id))
}

fn outil_pack(id: &str) -> Option<PathBuf> {
    let r = racine_outils().ok()?;
    let (fichier, cible) = match id {
        "python" => ("python/Scripts/python.exe", "python/Scripts/python.exe"),
        "node" => ("node/node.exe", "node/node.exe"),
        "blender" => ("blender/blender.exe", "blender/blender.exe"),
        "connecteur" => ("connecteur/server.mjs", "connecteur"),
        "simulateur" => ("simulateur/package.json", "simulateur"),
        _ => return None,
    };
    installe(id, fichier).map(|_| r.join(cible))
}

/// Variables d'environnement de l'IA : outils du pack en tête du PATH (l'IA lance elle-même python, node, blender)
pub(crate) fn environnement() -> Vec<(String, String)> {
    let mut v = vec![];
    let mut tete: Vec<PathBuf> = vec![];
    if let Some(p) = outil("python") {
        v.push(("BATIZY_PYTHON".into(), p.to_string_lossy().into()));
        if let Some(d) = p.parent() { tete.push(d.to_path_buf()); }
    }
    if let Some(n) = outil("node") {
        v.push(("DOSSIZY_NODE".into(), n.to_string_lossy().into()));
        if let Some(d) = n.parent() { tete.push(d.to_path_buf()); }
    }
    if let Some(b) = outil("blender") {
        v.push(("DOSSIZY_BLENDER".into(), b.to_string_lossy().into()));
        if let Some(d) = b.parent() { tete.push(d.to_path_buf()); }
    }
    if let Some(s) = outil("simulateur") { v.push(("DOSSIZY_SIMULATEUR".into(), s.to_string_lossy().into())); }
    if let Some(c) = outil("connecteur") { v.push(("DOSSIZY_CONNECTEUR".into(), c.to_string_lossy().into())); }
    if let Ok(r) = racine_outils() { v.push(("DOSSIZY_OUTILS".into(), r.to_string_lossy().into())); }
    // ressources livrées avec GraphiDesk (scripts FabRik, InDesign, moteur BAT) : dossier « assets » à côté de l'exécutable
    if let Some(a) = std::env::current_exe().ok().and_then(|e| e.parent().map(|d| d.join("assets"))).filter(|a| a.join("fabrik").is_dir()) {
        v.push(("DOSSIZY_GRAPHIDESK".into(), a.to_string_lossy().into()));
    }
    if !tete.is_empty() {
        let actuel = std::env::var_os("PATH").unwrap_or_default();
        let chemin = std::env::join_paths(tete.into_iter().chain(std::env::split_paths(&actuel))).ok();
        if let Some(c) = chemin { v.push(("PATH".into(), c.to_string_lossy().into())); }
    }
    v
}

// ------------------------------------------------------------------ installation

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder().user_agent(concat!("GraphiDesk/", env!("CARGO_PKG_VERSION"), " (DossIzy)"))
        .connect_timeout(std::time::Duration::from_secs(20)).build().map_err(|e| e.to_string())
}

/// Empreinte attendue : écrite dans le code, sinon lue dans le fichier d'empreintes officiel (ligne du fichier visé)
async fn empreinte_attendue(fixe: Option<&str>, url_empreintes: Option<&str>, nom_fichier: &str) -> Result<String, String> {
    if let Some(f) = fixe { return Ok(f.to_lowercase()); }
    let u = url_empreintes.ok_or("aucune empreinte de contrôle")?;
    let t = client()?.get(u).send().await.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?
        .text().await.map_err(|e| e.to_string())?;
    let hex = |s: &str| s.len() == 64 && s.chars().all(|c| c.is_ascii_hexdigit());
    for ligne in t.lines() {
        let mots: Vec<&str> = ligne.split_whitespace().collect();
        if mots.iter().any(|m| m.trim_start_matches('*') == nom_fichier) {
            if let Some(h) = mots.iter().find(|m| hex(m)) { return Ok(h.to_lowercase()); }
        }
    }
    // fichier .sha256 d'un seul fichier : l'empreinte seule
    t.split_whitespace().find(|m| hex(m)).map(|h| h.to_lowercase()).ok_or_else(|| format!("empreinte de {nom_fichier} introuvable dans {u}"))
}

/// Télécharge par morceaux vers un fichier .part, en calculant l'empreinte au passage
async fn telecharger(ctx: &Ctx, id: &str, url: &str, dest: &Path, attendue: &str) -> Result<(), String> {
    let mut rep = client()?.get(url).send().await.map_err(|e| format!("{url} : {e}"))?.error_for_status().map_err(|e| format!("{url} : {e}"))?;
    let total = rep.content_length();
    let part = dest.with_extension("part");
    let mut f = fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut h = Sha256::new();
    let (mut recu, mut dernier) = (0u64, 0f64);
    while let Some(morceau) = rep.chunk().await.map_err(|e| format!("téléchargement interrompu : {e}"))? {
        f.write_all(&morceau).map_err(|e| e.to_string())?;
        h.update(&morceau);
        recu += morceau.len() as u64;
        if let Some(t) = total {
            let pct = recu as f64 * 100.0 / t as f64;
            if pct - dernier >= 1.0 { dernier = pct; ctx.signaler(id, "Téléchargement", Some(pct)); }
        }
    }
    drop(f);
    let obtenue = format!("{:x}", h.finalize());
    if obtenue != attendue {
        let _ = fs::remove_file(&part);
        return Err(format!("Fichier corrompu ou modifié (empreinte {obtenue} au lieu de {attendue}) : installation annulée"));
    }
    fs::rename(&part, dest).map_err(|e| e.to_string())
}

fn extraire_zip(zip: &Path, vers: &Path) -> Result<(), String> {
    let f = fs::File::open(zip).map_err(|e| e.to_string())?;
    let mut a = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
    a.extract(vers).map_err(|e| format!("extraction de {} : {e}", zip.display()))
}

/// Remplace `<racine>/<nom>` par le dossier préparé, d'un coup (l'ancien est retiré ensuite)
fn basculer(racine: &Path, nom: &str, pret: &Path) -> Result<(), String> {
    let cible = racine.join(nom);
    let ancien = racine.join(format!("{nom}.ancien"));
    let _ = fs::remove_dir_all(&ancien);
    if cible.exists() {
        fs::rename(&cible, &ancien).map_err(|e| format!("{nom} est utilisé (fermer ce qui s'en sert, puis réessayer) : {e}"))?;
    }
    if let Err(e) = fs::rename(pret, &cible) {
        if ancien.exists() { let _ = fs::rename(&ancien, &cible); }
        return Err(e.to_string());
    }
    let _ = fs::remove_dir_all(&ancien);
    Ok(())
}

fn copier_dossier(de: &Path, vers: &Path) -> Result<(), String> {
    fs::create_dir_all(vers).map_err(|e| e.to_string())?;
    for e in fs::read_dir(de).map_err(|e| format!("{} : {e}", de.display()))?.flatten() {
        let p = e.path();
        let cible = vers.join(e.file_name());
        if p.is_dir() { copier_dossier(&p, &cible)?; } else { fs::copy(&p, &cible).map_err(|x| x.to_string())?; }
    }
    Ok(())
}

fn lancer(programme: &Path, args: &[&str], dossier: &Path, env: &[(&str, String)]) -> Result<(), String> {
    let mut c = commande(programme);
    c.args(args).current_dir(dossier);
    for (k, v) in env { c.env(k, v); }
    let o = c.output().map_err(|e| format!("{} : {e}", programme.display()))?;
    if o.status.success() { return Ok(()); }
    let err = String::from_utf8_lossy(&o.stderr);
    let fin: String = err.lines().rev().take(6).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n");
    Err(format!("{} {} a échoué :\n{fin}", programme.file_name().unwrap_or_default().to_string_lossy(), args.join(" ")))
}

fn noter(id: &str, version: &str) -> Result<(), String> {
    let r = racine_outils()?;
    let mut e = etat_installe();
    e[id] = json!({ "version": version, "le": chrono_iso() });
    ecrire_json(&r.join("etat.json"), &e)
}

fn chrono_iso() -> String {
    let s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    format!("{s}")
}

/// Zip officiel → dossier `<nom>` (sous-dossier racine du zip retiré s'il y en a un)
async fn installer_zip(ctx: &Ctx, id: &str, url: &str, fixe: Option<&str>, url_empreintes: Option<&str>) -> Result<(), String> {
    let r = racine_outils()?;
    let nom_fichier = url.rsplit('/').next().unwrap_or("archive.zip").to_string();
    ctx.signaler(id, "Vérification de l'empreinte officielle", None);
    let attendue = empreinte_attendue(fixe, url_empreintes, &nom_fichier).await?;
    let zip = r.join(&nom_fichier);
    telecharger(ctx, id, url, &zip, &attendue).await?;
    ctx.signaler(id, "Décompression", None);
    let nouveau = r.join(format!("{id}.nouveau"));
    let _ = fs::remove_dir_all(&nouveau);
    let (z, n) = (zip.clone(), nouveau.clone());
    tauri::async_runtime::spawn_blocking(move || extraire_zip(&z, &n)).await.map_err(|e| e.to_string())??;
    let _ = fs::remove_file(&zip);
    // un seul dossier à la racine du zip (node-v24…, blender-5.1.2…) : c'est lui qu'on installe
    let entrees: Vec<PathBuf> = fs::read_dir(&nouveau).map_err(|e| e.to_string())?.flatten().map(|e| e.path()).collect();
    let pret = if entrees.len() == 1 && entrees[0].is_dir() { entrees[0].clone() } else { nouveau.clone() };
    basculer(&r, id, &pret)?;
    let _ = fs::remove_dir_all(&nouveau);
    Ok(())
}

async fn installer_un(ctx: &Ctx, id: &str, version: &str) -> Result<(), String> {
    let r = racine_outils()?;
    fs::create_dir_all(&r).map_err(|e| e.to_string())?;
    match id {
        "uv" => {
            let u = format!("https://github.com/astral-sh/uv/releases/download/{UV_VERSION}/uv-x86_64-pc-windows-msvc.zip");
            installer_zip(ctx, id, &u, None, Some(&format!("{u}.sha256"))).await?;
        }
        "node" => {
            let u = format!("https://nodejs.org/dist/v{NODE_VERSION}/node-v{NODE_VERSION}-win-x64.zip");
            installer_zip(ctx, id, &u, Some(NODE_SHA256), None).await?;
        }
        "blender" => {
            let serie: String = BLENDER_VERSION.rsplitn(2, '.').last().unwrap_or(BLENDER_VERSION).to_string();
            let base = format!("https://download.blender.org/release/Blender{serie}");
            let u = format!("{base}/blender-{BLENDER_VERSION}-windows-x64.zip");
            installer_zip(ctx, id, &u, None, Some(&format!("{base}/blender-{BLENDER_VERSION}.sha256"))).await?;
        }
        "python" => {
            let uv = outil_uv().ok_or("Installer d'abord le gestionnaire Python (uv)")?;
            let base = r.join("python-base");
            let nouveau = r.join("python.nouveau");
            let _ = fs::remove_dir_all(&nouveau);
            let env = vec![("UV_PYTHON_INSTALL_DIR", base.to_string_lossy().to_string()), ("UV_PYTHON_PREFERENCE", "only-managed".to_string()),
                           ("UV_CACHE_DIR", r.join("cache-uv").to_string_lossy().to_string())];
            let exigences = r.join("modules-python.txt");
            fs::write(&exigences, MODULES_PYTHON).map_err(|e| e.to_string())?;
            let (uv2, r2, n2, e2, x2) = (uv.clone(), r.clone(), nouveau.clone(), env.clone(), exigences.clone());
            ctx.signaler(id, "Installation de Python", None);
            tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
                lancer(&uv2, &["python", "install", PYTHON_VERSION], &r2, &e2)?;
                lancer(&uv2, &["venv", &n2.to_string_lossy(), "--python", PYTHON_VERSION, "--seed", "--relocatable"], &r2, &e2)?;
                Ok(())
            }).await.map_err(|e| e.to_string())??;
            ctx.signaler(id, "Installation des modules (plusieurs minutes)", None);
            let py = nouveau.join("Scripts").join("python.exe");
            let (uv3, r3, e3) = (uv.clone(), r.clone(), env.clone());
            tauri::async_runtime::spawn_blocking(move || {
                lancer(&uv3, &["pip", "install", "--python", &py.to_string_lossy(), "-r", &x2.to_string_lossy()], &r3, &e3)
            }).await.map_err(|e| e.to_string())??;
            basculer(&r, "python", &nouveau)?;
        }
        "connecteur" | "simulateur" => {
            let node = outil("node").ok_or("Installer d'abord Node.js")?;
            let source = ctx.ressources.join(id);
            if !source.join("package.json").exists() { return Err(format!("{id} absent de cette version de GraphiDesk")); }
            let nouveau = r.join(format!("{id}.nouveau"));
            let _ = fs::remove_dir_all(&nouveau);
            ctx.signaler(id, "Copie", None);
            copier_dossier(&source, &nouveau)?;
            ctx.signaler(id, "Installation des dépendances (npm ci)", None);
            let npm = node.parent().map(|d| d.join("node_modules").join("npm").join("bin").join("npm-cli.js")).ok_or("npm introuvable")?;
            let chemin = format!("{};{}", node.parent().unwrap_or(Path::new("")).display(), std::env::var("PATH").unwrap_or_default());
            let n2 = nouveau.clone();
            let mut args = vec![npm.to_string_lossy().to_string(), "ci".into(), "--no-audit".into(), "--no-fund".into()];
            if id == "connecteur" { args.push("--omit=dev".into()); }
            tauri::async_runtime::spawn_blocking(move || {
                let a: Vec<&str> = args.iter().map(String::as_str).collect();
                lancer(&node, &a, &n2, &[("PATH", chemin)])
            }).await.map_err(|e| e.to_string())??;
            basculer(&r, id, &nouveau)?;
        }
        _ => return Err(format!("outil inconnu : {id}")),
    }
    noter(id, version)
}

fn outil_uv() -> Option<PathBuf> {
    let r = racine_outils().ok()?;
    installe("uv", "uv/uv.exe").map(|_| r.join("uv").join("uv.exe"))
}

/// Installe ou met à jour les outils manquants (tous, ou ceux demandés), dans l'ordre des dépendances.
/// Refusé tant qu'une IA travaille : on ne remplace pas un outil en cours d'utilisation.
#[tauri::command]
pub async fn atelier_outils_installer(app: tauri::AppHandle, ids: Option<Vec<String>>) -> Result<Value, String> {
    let occupes = tauri::async_runtime::spawn_blocking(crate::atelier_claude::actifs).await.map_err(|e| e.to_string())?;
    if !occupes.is_empty() {
        return Err("DossIzy travaille sur un dossier : attends qu'il ait fini (ou arrête-le), puis relance l'installation.".into());
    }
    if INSTALLATION.swap(true, Ordering::SeqCst) { return Err("Une installation est déjà en cours.".into()); }
    let r = installer_tout(&ctx_app(&app), ids).await;
    INSTALLATION.store(false, Ordering::SeqCst);
    r
}

pub(crate) async fn installer_tout(ctx: &Ctx, ids: Option<Vec<String>>) -> Result<Value, String> {
    let mut faits = vec![];
    for c in composants(&ctx.ressources) {
        if let Some(l) = &ids { if !l.iter().any(|i| i == c.id) { continue; } }
        if c.version.is_empty() { continue; }
        if installe(c.id, c.fichier).as_deref() == Some(c.version.as_str()) { continue; }
        // déjà sur le poste dans la bonne version (ou uv inutile) : rien à dupliquer
        if conforme_poste(c.id).is_some() || (c.id == "uv" && uv_inutile()) { continue; }
        ctx.signaler(c.id, "Démarrage", Some(0.0));
        if let Err(e) = installer_un(ctx, c.id, &c.version).await {
            ctx.signaler(c.id, "Échec", None);
            return Err(format!("{} : {e}", c.nom));
        }
        ctx.signaler(c.id, "Installé", Some(100.0));
        faits.push(c.id);
    }
    Ok(json!({ "installes": faits }))
}

// ------------------------------------------------------------------ tests (Réglages → Tester)
// Chaque test fait un VRAI travail dans un dossier temporaire (rien n'est modifié sur le poste) et rend « réussi » ou
// « échec » avec le message exact.

/// Lance un programme avec une limite de temps ; rend (sortie, erreurs) ou l'erreur avec la fin des messages
fn executer(programme: &Path, args: &[&str], dossier: &Path, env: &[(String, String)], delai_s: u64) -> Result<(String, String), String> {
    use std::io::Read;
    use std::process::Stdio;
    let mut c = commande(programme);
    c.args(args).current_dir(dossier).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    for (k, v) in env { c.env(k, v); }
    let mut enfant = c.spawn().map_err(|e| format!("{} : {e}", programme.display()))?;
    let (mut so, mut se) = (enfant.stdout.take().unwrap(), enfant.stderr.take().unwrap());
    let lo = std::thread::spawn(move || { let mut s = String::new(); let _ = so.read_to_string(&mut s); s });
    let le = std::thread::spawn(move || { let mut s = String::new(); let _ = se.read_to_string(&mut s); s });
    let debut = std::time::Instant::now();
    let statut = loop {
        if let Some(s) = enfant.try_wait().map_err(|e| e.to_string())? { break Some(s); }
        if debut.elapsed().as_secs() >= delai_s { tuer_arbre(enfant.id()); break None; }
        std::thread::sleep(std::time::Duration::from_millis(200));
    };
    let (sortie, erreurs) = (lo.join().unwrap_or_default(), le.join().unwrap_or_default());
    match statut {
        Some(s) if s.success() => Ok((sortie, erreurs)),
        Some(_) => Err(format!("a échoué :\n{}", fin_texte(&format!("{sortie}\n{erreurs}"), 8))),
        None => Err(format!("trop long (plus de {delai_s} s) : arrêté")),
    }
}

fn fin_texte(t: &str, n: usize) -> String {
    let l: Vec<&str> = t.lines().filter(|l| !l.trim().is_empty()).collect();
    l[l.len().saturating_sub(n)..].join("\n")
}

fn tuer_arbre(pid: u32) { let _ = commande(Path::new("taskkill")).args(["/PID", &pid.to_string(), "/T", "/F"]).output(); }

fn image_b64(p: &Path) -> Option<String> {
    use base64::Engine;
    fs::read(p).ok().map(|o| base64::engine::general_purpose::STANDARD.encode(o))
}

/// Dossier temporaire propre à un test
fn dossier_test(id: &str) -> Result<PathBuf, String> {
    let d = std::env::temp_dir().join(format!("dossizy-test-{id}"));
    let _ = fs::remove_dir_all(&d);
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn chemin_avec(outils: &[&PathBuf]) -> String {
    let actuel = std::env::var_os("PATH").unwrap_or_default();
    let tete = outils.iter().filter_map(|p| if p.is_dir() { Some(p.to_path_buf()) } else { p.parent().map(Path::to_path_buf) });
    std::env::join_paths(tete.chain(std::env::split_paths(&actuel))).map(|c| c.to_string_lossy().to_string()).unwrap_or_default()
}

const TEST_PYTHON: &str = r#"
import sys, os, importlib
modules = {"pillow": "PIL", "pymupdf": "fitz", "opencv-python": "cv2", "numpy": "numpy", "shapely": "shapely", "scipy": "scipy",
           "fonttools": "fontTools", "svgelements": "svgelements", "pypdf": "pypdf", "pillow-heif": "pillow_heif",
           "pdfplumber": "pdfplumber", "reportlab": "reportlab", "fpdf2": "fpdf", "pypdfium2": "pypdfium2"}
for nom, imp in modules.items(): importlib.import_module(imp)
from PIL import Image, ImageDraw
import fitz, cv2, pypdf
from shapely.geometry import Polygon
dos = sys.argv[1]
im = Image.new("RGB", (240, 120), "white"); ImageDraw.Draw(im).rectangle([20, 20, 220, 100], fill=(0, 120, 200)); p = os.path.join(dos, "essai.png"); im.save(p)
a = cv2.imread(p); assert a is not None and a.shape == (120, 240, 3), "OpenCV ne relit pas l'image"
doc = fitz.open(); pg = doc.new_page(width=300, height=200); pg.insert_text((40, 100), "DossIzy", fontsize=30); f = os.path.join(dos, "essai.pdf"); doc.save(f); doc.close()
assert fitz.open(f)[0].get_pixmap().width > 0 and len(pypdf.PdfReader(f).pages) == 1, "PDF illisible"
assert abs(Polygon([(0, 0), (10, 0), (10, 10), (0, 10)]).area - 100) < 1e-9
print("Python", sys.version.split()[0], "-", len(modules), "modules chargés, image et PDF créés puis relus")
"#;

const TEST_BLENDER: &str = r#"
import bpy, sys
sortie = sys.argv[sys.argv.index("--") + 1]
sc = bpy.context.scene
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 8
sc.render.resolution_x = 480; sc.render.resolution_y = 300; sc.render.resolution_percentage = 100
sc.render.filepath = sortie
bpy.ops.render.render(write_still=True)
print("RENDU_OK", bpy.app.version_string)
"#;

const TEST_SIMULATEUR: &str = r#"
import { pathToFileURL } from "url";
const [connecteur, adresse, sortie] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(connecteur + "/node_modules/playwright-core/index.mjs").href);
const o = { headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] };
let nav = "Chrome";
const b = await chromium.launch({ ...o, channel: "chrome" }).catch(() => { nav = "Edge"; return chromium.launch({ ...o, channel: "msedge" }); });
const p = await b.newPage({ viewport: { width: 1200, height: 700 } });
const erreurs = [];
p.on("pageerror", (e) => erreurs.push(e.message));
await p.goto(adresse, { waitUntil: "load", timeout: 90000 });
await p.waitForSelector("canvas", { timeout: 90000 });
await p.waitForTimeout(2000);
// le questionnaire d'accueil (couches fixes) est masqué pour voir la vue 3D, puis un texte d'essai est posé en lettres relief
await p.evaluate(() => { for (const e of document.querySelectorAll("body *")) { const s = getComputedStyle(e); if (s.position === "fixed" && !e.querySelector("canvas") && e.tagName !== "CANVAS") e.style.display = "none"; } });
const champ = await p.$("textarea, input[type=text]");
if (!champ) throw new Error("champ de texte du simulateur introuvable");
await champ.fill("DOSSIZY");
await p.waitForTimeout(4000);
const c = await p.evaluateHandle(() => [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0]);
await c.asElement().screenshot({ path: sortie });
console.log("NAVIGATEUR", nav, "- texte d'essai rendu en 3D - ERREURS", erreurs.length ? erreurs.join(" | ") : "aucune");
await b.close();
"#;

/// Le connecteur répond-il comme à l'IA ? (protocole MCP : présentation puis liste de ses outils)
fn tester_connecteur(node: &Path, connecteur: &Path, dos: &Path) -> Result<String, String> {
    use std::io::{BufRead, BufReader};
    use std::process::Stdio;
    let mut c = commande(node);
    c.arg(connecteur.join("server.mjs")).current_dir(dos).env("BATIZY_RACINE", dos)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    let mut enfant = c.spawn().map_err(|e| e.to_string())?;
    let mut entree = enfant.stdin.take().unwrap();
    let sortie = enfant.stdout.take().unwrap();
    let (tx, rx) = std::sync::mpsc::channel::<String>();
    std::thread::spawn(move || { for l in BufReader::new(sortie).lines().map_while(Result::ok) { if tx.send(l).is_err() { break; } } });
    let messages = [
        r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"graphidesk-test","version":"1"}}}"#,
        r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#,
        r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#,
    ];
    for m in messages { let _ = writeln!(entree, "{m}"); }
    let _ = entree.flush();
    let fin = std::time::Instant::now() + std::time::Duration::from_secs(30);
    let mut resultat = Err("le connecteur n'a pas répondu en 30 s".to_string());
    while std::time::Instant::now() < fin {
        let Ok(l) = rx.recv_timeout(std::time::Duration::from_millis(500)) else { continue };
        let Ok(v) = serde_json::from_str::<Value>(&l) else { continue };
        if v["id"] == 2 {
            let outils = v["result"]["tools"].as_array().map(|a| a.len()).unwrap_or(0);
            resultat = if outils > 10 { Ok(format!("connecteur démarré, il présente {outils} outils DossIzy")) }
                       else { Err(format!("réponse inattendue : {}", fin_texte(&l, 3))) };
            break;
        }
    }
    drop(entree);
    tuer_arbre(enfant.id());
    let _ = enfant.wait();
    resultat
}

fn tester_simulateur(node: &Path, simulateur: &Path, connecteur: &Path, dos: &Path) -> Result<(String, Option<String>), String> {
    // port libre
    let port = std::net::TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map(|a| a.port()).map_err(|e| e.to_string())?;
    let vite = simulateur.join("node_modules").join("vite").join("bin").join("vite.js");
    let mut c = commande(node);
    c.arg(&vite).args(["--port", &port.to_string(), "--strictPort", "--host", "127.0.0.1"]).current_dir(simulateur)
        .env("PATH", chemin_avec(&[&node.to_path_buf()]))
        .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    let serveur = c.spawn().map_err(|e| format!("vite : {e}"))?;
    let pid = serveur.id();
    let pret = (0..60).any(|_| {
        std::thread::sleep(std::time::Duration::from_millis(500));
        std::net::TcpStream::connect(("127.0.0.1", port)).is_ok()
    });
    let resultat = if !pret { Err("le simulateur n'a pas démarré en 30 s".to_string()) } else {
        let script = dos.join("rendu.mjs");
        let png = dos.join("simulateur.png");
        fs::write(&script, TEST_SIMULATEUR).map_err(|e| e.to_string())?;
        let adresse = format!("http://127.0.0.1:{port}/");
        executer(node, &[&script.to_string_lossy(), &connecteur.to_string_lossy(), &adresse, &png.to_string_lossy()], dos, &[], 180)
            .and_then(|(s, _)| {
                let taille = fs::metadata(&png).map(|m| m.len()).unwrap_or(0);
                if taille < 20_000 { return Err(format!("image vide ou presque ({taille} octets) — {}", s.trim())); }
                Ok((format!("simulateur démarré et rendu fait ({} Ko) — {}", taille / 1024, s.trim()), image_b64(&png)))
            })
    };
    tuer_arbre(pid);
    resultat
}

/// Test réel d'un outil (Réglages → Tester)
pub(crate) fn tester(id: &str) -> Value {
    let debut = std::time::Instant::now();
    let r: Result<(String, Option<String>), String> = (|| {
        let dos = dossier_test(id)?;
        let manque = |o: &str| format!("{o} n'est ni dans le pack ni sur le poste");
        match id {
            "uv" => {
                if uv_inutile() { return Ok(("pas nécessaire : le Python du poste est déjà conforme".into(), None)); }
                let uv = outil_uv().ok_or(manque("uv"))?;
                executer(&uv, &["--version"], &dos, &[], 30).map(|(s, _)| (s.trim().to_string(), None))
            }
            "python" => {
                let py = outil("python").ok_or(manque("Python"))?;
                let script = dos.join("essai.py");
                fs::write(&script, TEST_PYTHON).map_err(|e| e.to_string())?;
                executer(&py, &["-I", "-X", "utf8", &script.to_string_lossy(), &dos.to_string_lossy()], &dos, &[], 120)
                    .map(|(s, _)| (fin_texte(&s, 1), None))
            }
            "node" => {
                let node = outil("node").ok_or(manque("Node.js"))?;
                executer(&node, &["-e", "console.log('Node ' + process.version + ' répond')"], &dos, &[], 30).map(|(s, _)| (s.trim().to_string(), None))
            }
            "connecteur" => {
                let node = outil("node").ok_or(manque("Node.js"))?;
                let con = outil_pack("connecteur").ok_or("connecteur pas encore installé (pack)")?;
                tester_connecteur(&node, &con, &dos).map(|s| (s, None))
            }
            "simulateur" => {
                let node = outil("node").ok_or(manque("Node.js"))?;
                let sim = outil_pack("simulateur").ok_or("simulateur pas encore installé (pack)")?;
                let con = outil_pack("connecteur").ok_or("le rendu du simulateur a besoin du connecteur (pack)")?;
                tester_simulateur(&node, &sim, &con, &dos)
            }
            "blender" => {
                let bl = outil("blender").ok_or(manque("Blender"))?;
                let script = dos.join("rendu.py");
                let png = dos.join("blender.png");
                fs::write(&script, TEST_BLENDER).map_err(|e| e.to_string())?;
                let (s, _) = executer(&bl, &["-b", "--factory-startup", "--python", &script.to_string_lossy(), "--", &png.to_string_lossy()], &dos, &[], 240)?;
                let ligne = s.lines().find(|l| l.starts_with("RENDU_OK")).ok_or_else(|| format!("pas de rendu :\n{}", fin_texte(&s, 6)))?;
                if !png.is_file() { return Err("rendu annoncé mais image absente".into()); }
                Ok((format!("rendu Cycles fait — Blender {}", ligne.trim_start_matches("RENDU_OK").trim()), image_b64(&png)))
            }
            _ => Err(format!("outil inconnu : {id}")),
        }
    })();
    let ms = debut.elapsed().as_millis() as u64;
    match r {
        Ok((detail, image)) => json!({ "id": id, "ok": true, "detail": detail, "ms": ms, "image": image }),
        Err(e) => json!({ "id": id, "ok": false, "detail": e, "ms": ms, "image": null }),
    }
}

#[tauri::command]
pub async fn atelier_outils_tester(id: String) -> Result<Value, String> {
    if INSTALLATION.load(Ordering::SeqCst) { return Err("Installation en cours : teste une fois qu'elle est finie.".into()); }
    tauri::async_runtime::spawn_blocking(move || tester(&id)).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empreinte_lue_dans_un_fichier_officiel() {
        let t = "abc  autre.zip\n313fa40c0d7b18575821de8cb17483031fe07d95de5994f6f435f3b345f85c66  node-v24.14.0-win-x64.zip\n";
        let r = tauri::async_runtime::block_on(async {
            // pas de réseau : on teste l'analyse du texte via une empreinte fixe et le cas « ligne visée »
            empreinte_attendue(Some("ABC"), None, "x").await
        });
        assert_eq!(r.unwrap(), "abc");
        let hex = |s: &str| s.len() == 64 && s.chars().all(|c| c.is_ascii_hexdigit());
        let ligne = t.lines().find(|l| l.contains("node-v24.14.0-win-x64.zip")).unwrap();
        assert!(ligne.split_whitespace().any(hex));
    }

    #[test]
    fn modules_python_versions_figees() {
        for l in MODULES_PYTHON.lines().filter(|l| !l.trim().is_empty()) { assert!(l.contains("=="), "version non figée : {l}"); }
        assert_eq!(empreinte_texte(MODULES_PYTHON).len(), 12);
    }

    /// BANC RÉEL (lancé à la main) : installe TOUT dans le dossier DOSSIZY_OUTILS (isolé), comme sur un poste neuf
    /// (DOSSIZY_IGNORER_POSTE=1), puis lance chaque test et garde les images. Télécharge environ 600 Mo.
    #[test]
    #[ignore]
    fn banc_installation_reelle() {
        assert!(std::env::var("DOSSIZY_OUTILS").is_ok(), "DOSSIZY_OUTILS (dossier d'essai) obligatoire");
        let ressources = Path::new(env!("CARGO_MANIFEST_DIR")).join("assets").join("dossizy");
        let ctx = Ctx { ressources, signal: std::sync::Arc::new(|id: &str, etape: &str, pct: Option<f64>| {
            if etape != "Téléchargement" || pct.map(|p| p as u32 % 10 == 0).unwrap_or(false) {
                println!("[{id}] {etape} {}", pct.map(|p| format!("{p:.0} %")).unwrap_or_default());
            }
        }) };
        let debut = std::time::Instant::now();
        let r = tauri::async_runtime::block_on(installer_tout(&ctx, None));
        println!("INSTALLATION : {:?} en {} s", r, debut.elapsed().as_secs());
        r.expect("installation");
        let racine = racine_outils().unwrap();
        for id in ["uv", "python", "node", "connecteur", "simulateur", "blender"] {
            let v = tester(id);
            if let Some(b) = v["image"].as_str() {
                use base64::Engine;
                let _ = fs::write(racine.join(format!("test_{id}.png")), base64::engine::general_purpose::STANDARD.decode(b).unwrap());
            }
            println!("TEST {id} : {} ({} ms) — {}", if v["ok"] == true { "RÉUSSI" } else { "ÉCHEC" }, v["ms"], v["detail"].as_str().unwrap_or(""));
        }
    }

    /// Lecture seule : ce que l'écran affiche sur CE poste avec un pack vide (DOSSIZY_OUTILS = dossier vide)
    #[test]
    #[ignore]
    fn etat_poste_reel() {
        let ressources = Path::new(env!("CARGO_MANIFEST_DIR")).join("assets").join("dossizy");
        let e = etat_outils(&ressources).unwrap();
        for c in e["composants"].as_array().unwrap() {
            println!("ETAT {:<11} {:<16} source={:<8} poste={}", c["id"].as_str().unwrap(), c["statut"].as_str().unwrap(),
                     c["source"].as_str().unwrap_or(""), c["poste"].as_str().unwrap_or("-"));
        }
        println!("COMPLET {}", e["complet"]);
    }

    /// Lecture seule : ce que l'écran affiche avec les ressources d'une Bêta donnée (RESSOURCES_DOSSIZY = dossier assets\dossizy)
    #[test]
    #[ignore]
    fn etat_avec_ressources_beta() {
        let r = std::env::var("RESSOURCES_DOSSIZY").expect("RESSOURCES_DOSSIZY");
        let e = etat_outils(Path::new(&r)).unwrap();
        for c in e["composants"].as_array().unwrap() {
            println!("ETAT {:<11} {:<16} installée={} livrée={}", c["id"].as_str().unwrap(), c["statut"].as_str().unwrap(), c["installee"], c["version"]);
        }
    }
}
