//! DossIzy — « Nouveau dossier » à partir des pièces FreshProcess (Jordan, 26/11/2026) : capture du dossier FP, mails (.eml),
//! PDF, photos… glissés d'un coup.
//!   1. les mails sont lus ICI (en-têtes + texte), les autres pièces ne donnent que leur nom ;
//!   2. UN SEUL appel à l'IA, sans outils (≈ 4 s) : client, ville / agence, référence CO, Mister Enseignes ou non ;
//!   3. GraphiDesk cherche lui-même le dossier client sur le serveur (instantané) — c'était l'IA qui fouillait le serveur
//!      qui prenait 30 s à 2 min.
//! Les pièces sont ensuite déposées dans `pieces\` de la session (photos dans `photos\`), pour l'IA du dossier.

use crate::atelier::{dossier, horodatage, racine};
use crate::verif::{chercher_dossier, mots, score, sous_dossiers};
use base64::Engine;
use serde::Deserialize;
use serde_json::{json, Value};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

/* ------------------------------------------------------------------ mails (.eml) */

/// Octets → texte (UTF-8, sinon Latin-1 / Windows-1252 approché)
fn texte_de(octets: &[u8], charset: &str) -> String {
    let c = charset.to_ascii_lowercase();
    if c.contains("8859") || c.contains("1252") || c.contains("latin") { return octets.iter().map(|&b| b as char).collect(); }
    match std::str::from_utf8(octets) { Ok(s) => s.to_string(), Err(_) => String::from_utf8_lossy(octets).to_string() }
}

fn quoted_printable(s: &str, entete: bool) -> Vec<u8> {
    let o = s.as_bytes();
    let mut v = Vec::with_capacity(o.len());
    let mut i = 0;
    while i < o.len() {
        match o[i] {
            b'=' if i + 2 < o.len() + 1 && i + 1 < o.len() && (o[i + 1] == b'\r' || o[i + 1] == b'\n') => {
                i += 1; while i < o.len() && (o[i] == b'\r' || o[i] == b'\n') { i += 1; if o.get(i - 1) == Some(&b'\n') { break; } }
                continue;
            }
            b'=' if i + 2 < o.len() => {
                if let Ok(b) = u8::from_str_radix(&s[i + 1..i + 3], 16) { v.push(b); i += 3; continue; }
                v.push(b'='); i += 1;
            }
            b'_' if entete => { v.push(b' '); i += 1; }
            b => { v.push(b); i += 1; }
        }
    }
    v
}

/// En-tête encodé RFC 2047 (=?utf-8?B?…?= / =?iso-8859-1?Q?…?=)
fn decoder_entete(s: &str) -> String {
    let mut sortie = String::new();
    let mut reste = s;
    while let Some(debut) = reste.find("=?") {
        let apres = &reste[debut + 2..];
        let parties: Vec<&str> = apres.splitn(3, '?').collect();
        if parties.len() < 3 { break; }
        let Some(fin) = parties[2].find("?=") else { break };
        let (charset, enc, contenu) = (parties[0], parties[1], &parties[2][..fin]);
        let octets = if enc.eq_ignore_ascii_case("b") { B64.decode(contenu).unwrap_or_default() } else { quoted_printable(contenu, true) };
        let avant = &reste[..debut];
        if !avant.trim().is_empty() { sortie.push_str(avant); }
        sortie.push_str(&texte_de(&octets, charset));
        let consomme = debut + 2 + parties[0].len() + 1 + parties[1].len() + 1 + fin + 2;
        reste = &reste[consomme..];
    }
    sortie.push_str(reste);
    sortie
}

/// En-têtes dépliés d'un bloc (clé en minuscules)
fn entetes(bloc: &str) -> Vec<(String, String)> {
    let mut v: Vec<(String, String)> = vec![];
    for l in bloc.lines() {
        if (l.starts_with(' ') || l.starts_with('\t')) && !v.is_empty() { let d = v.len() - 1; v[d].1.push(' '); v[d].1.push_str(l.trim()); continue; }
        if let Some((k, val)) = l.split_once(':') { v.push((k.trim().to_ascii_lowercase(), val.trim().to_string())); }
    }
    v
}

fn separer(t: &str) -> (&str, &str) {
    if let Some(i) = t.find("\r\n\r\n") { return (&t[..i], &t[i + 4..]); }
    if let Some(i) = t.find("\n\n") { return (&t[..i], &t[i + 2..]); }
    (t, "")
}

fn parametre(valeur: &str, nom: &str) -> String {
    let bas = valeur.to_ascii_lowercase();
    let Some(i) = bas.find(&format!("{nom}=")) else { return String::new() };
    valeur[i + nom.len() + 1..].trim_start_matches('"').split(['"', ';']).next().unwrap_or("").trim().to_string()
}

/// Premier texte lisible d'une partie MIME (text/plain, sinon text/html sans balises), récursif dans les multipart
fn texte_mime(entete: &[(String, String)], corps: &str, profondeur: u8) -> Option<String> {
    let ct = entete.iter().find(|(k, _)| k == "content-type").map(|(_, v)| v.clone()).unwrap_or_else(|| "text/plain".into());
    let ctl = ct.to_ascii_lowercase();
    if ctl.starts_with("multipart/") && profondeur < 4 {
        let frontiere = parametre(&ct, "boundary");
        if frontiere.is_empty() { return None; }
        let marque = format!("--{frontiere}");
        let parties: Vec<&str> = corps.split(marque.as_str()).skip(1).filter(|p| !p.starts_with("--")).collect();
        let lues: Vec<(Vec<(String, String)>, &str)> = parties.iter().map(|p| { let (e, c) = separer(p.trim_start_matches(['\r', '\n'])); (entetes(e), c) }).collect();
        // text/plain d'abord, puis le reste (html, sous-multipart)
        for (e, c) in &lues {
            if e.iter().any(|(k, v)| k == "content-type" && v.to_ascii_lowercase().starts_with("text/plain")) { if let Some(t) = texte_mime(e, c, profondeur + 1) { return Some(t); } }
        }
        for (e, c) in &lues { if let Some(t) = texte_mime(e, c, profondeur + 1) { return Some(t); } }
        return None;
    }
    if !ctl.starts_with("text/") { return None; }
    let enc = entete.iter().find(|(k, _)| k == "content-transfer-encoding").map(|(_, v)| v.to_ascii_lowercase()).unwrap_or_default();
    let octets = if enc.contains("base64") { B64.decode(corps.split_whitespace().collect::<String>()).unwrap_or_default() }
        else if enc.contains("quoted") { quoted_printable(corps, false) } else { corps.as_bytes().to_vec() };
    let mut t = texte_de(&octets, &parametre(&ct, "charset"));
    if ctl.starts_with("text/html") {
        let mut s = String::new();
        let mut dans = false;
        for c in t.chars() { match c { '<' => dans = true, '>' => { dans = false; s.push(' '); } _ if !dans => s.push(c), _ => {} } }
        t = s.replace("&nbsp;", " ").replace("&amp;", "&").replace("&eacute;", "é").replace("&egrave;", "è").replace("&agrave;", "à");
    }
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.is_empty() { None } else { Some(t) }
}

/// Résumé d'un mail pour l'IA : De, À, Cc, Objet, Date + début du texte (signature comprise si possible)
pub(crate) fn resume_eml(octets: &[u8], max: usize) -> String {
    let brut = String::from_utf8_lossy(octets);
    let (e, corps) = separer(&brut);
    let en = entetes(e);
    let mut s = String::new();
    for cle in ["from", "to", "cc", "subject", "date"] {
        if let Some((_, v)) = en.iter().find(|(k, _)| k == cle) { s.push_str(&format!("{cle}: {}\n", decoder_entete(v))); }
    }
    if let Some(t) = texte_mime(&en, corps, 0) { s.push_str(&t.chars().take(max).collect::<String>()); }
    s
}

/* ------------------------------------------------------------------ lecture par l'IA */

#[derive(Deserialize)]
pub struct Piece {
    nom: String,
    /// images (réduites par l'interface) et mails : contenu en base64 ; les autres pièces : seulement le nom.
    /// L'interface l'envoie en « contenuBase64 » (Tauri ne renomme pas les champs d'une structure) : sans l'alias, AUCUNE
    /// capture ni aucun mail n'arrivait à l'IA (constaté le 01/12/2026, référence CO jamais lue sur la capture FreshProcess)
    #[serde(default, alias = "contenuBase64")]
    contenu_base64: Option<String>,
    /// PDF : texte extrait par l'interface (devis, bon de commande…)
    #[serde(default)]
    texte: Option<String>,
    /// captures larges : bandeau du haut en pleine définition (PNG base64), où FreshProcess écrit la référence CO en petit
    #[serde(default)]
    entetes: Vec<String>,
}

/// Création du dossier : seulement ce qui sert à le nommer et à le retrouver (appel court : la création doit être rapide)
const CONSIGNE_DOSSIER: &str = "Pieces d'un dossier FreshProcess (agence d'enseignes Les Enseignistes / Mister Enseignes) : captures, debut des mails, noms de fichiers. \
Donne : client = la societe ou l'enseigne CLIENTE (pas Les Enseignistes, pas Mister Enseignes ; deduis-la aussi du domaine des mails et de la signature), en NOM COURT comme sur un dossier : le sigle ou l'enseigne seul, sans parenthese, sans developpement du sigle, sans explication (ex. SID SUD-EST, pas « SID Sud-Est (Service d'Infrastructure de la Defense) ») ; \
ville = la ville ou l'agence du magasin concerne (vide si inconnue) ; \
magasin = si le client est une franchise ou un reseau (plusieurs points de vente : AXIAL, Camif Habitat...), le nom propre du point de vente ou de l'adherent \
concerne (raison sociale ou denomination, ex. CARROSSERIE SAINT MARCELLINOISE ; le nom du projet du devis et le bon de commande le donnent souvent), \
vide si le client n'a qu'un point de vente ou si le magasin n'a pas d'autre nom que l'enseigne + la ville ; reference = la reference de commande CO (ex. CO2611-5990 : sur les captures FreshProcess, en debut de la ligne verte du dossier et apres « Ref. : » ; les bandeaux agrandis du haut des captures la montrent en grand) ; a defaut, la reference du devis PR (ex. PR2609-00283) ; vide si aucune des deux ; \
mister_enseignes = true si le client passe par Mister Enseignes (revendeur, mention Mister Enseignes / MR Enseignes / Client MR) ; \
explication = une phrase courte en francais (d'ou viennent ces informations).";
const SCHEMA_DOSSIER: &str = r#"{"type":"object","properties":{"client":{"type":"string"},"ville":{"type":"string"},"magasin":{"type":"string"},"reference":{"type":"string"},"mister_enseignes":{"type":"boolean"},"explication":{"type":"string"}},"required":["client","ville","magasin","reference","mister_enseignes","explication"],"additionalProperties":false}"#;
/// Livrables à cocher d'office (appel lancé en même temps, plus long : devis, tâches FP, mails)
const CONSIGNE_LIVRABLES: &str = "Pieces d'un dossier FreshProcess (agence d'enseignes) : captures (taches et notes FP), mails, texte des PDF (devis). \
livrables = ce qu'il faut produire pour ce dossier d'apres le DEVIS et les taches / notes FreshProcess (seulement ce qui est demande ou prevu), chacun avec sa raison \
en quelques mots (d'ou elle vient). ids possibles : maquette (maquette a plat de l'enseigne), mise_en_situation (photomontage sur la facade), bat (BAT de l'enseigne), \
vt (BAT VT : visite technique, cotes a relever sur place), provisoire (affiche ou adhesif provisoire pendant les travaux), mairie (BAT ou dossier pour la mairie : \
declaration prealable, autorisation d'enseigne), bat_definitif (BAT remis aux cotes d'une visite technique deja faite), sous_traitance (impression \
ou fabrication COMMANDEE chez un fournisseur en ligne, ex. Pixartprinting : etiquettes, autocollants, flyers, baches imprimees par le fournisseur). La maquette est necessaire des qu'il y a un BAT \
ou une mise en situation.";
const SCHEMA_LIVRABLES: &str = r#"{"type":"object","properties":{"livrables":{"type":"array","items":{"type":"object","properties":{"id":{"type":"string","enum":["maquette","mise_en_situation","bat","vt","provisoire","mairie","bat_definitif","sous_traitance"]},"raison":{"type":"string"}},"required":["id","raison"],"additionalProperties":false}}},"required":["livrables"],"additionalProperties":false}"#;

fn media(nom: &str) -> Option<&'static str> {
    match Path::new(nom).extension().map(|e| e.to_string_lossy().to_lowercase()).as_deref() {
        Some("jpg") | Some("jpeg") => Some("image/jpeg"), Some("png") => Some("image/png"), Some("webp") => Some("image/webp"), Some("gif") => Some("image/gif"), _ => None,
    }
}

fn demander_ia(pieces: &[Piece], livrables: bool) -> Result<Value, String> {
    let mut blocs: Vec<Value> = vec![];
    let mut texte = String::from(if livrables { CONSIGNE_LIVRABLES } else { CONSIGNE_DOSSIER });
    // création : 2 images et le début des mails suffisent ; livrables : tout ce qui décrit la commande
    // (les captures arrivent en premier ; leurs bandeaux agrandis ne comptent pas)
    let (max_images, max_mail) = if livrables { (3, 6000) } else { (4, 800) };
    texte.push_str("\n\nFichiers joints : ");
    texte.push_str(&pieces.iter().map(|p| p.nom.as_str()).collect::<Vec<_>>().join(" ; "));
    let mut images = 0;
    for p in pieces {
        // création : le début des PDF suffit (nom du projet, adhérent, adresse) ; livrables : le devis en entier
        if let Some(t) = &p.texte { texte.push_str(&format!("\n\n--- {} « {} » ---\n{}", if p.nom.to_lowercase().ends_with(".pdf") { "PDF" } else { "Texte" }, p.nom, t.chars().take(if livrables { 5000 } else { 1500 }).collect::<String>())); }
        let Some(b) = &p.contenu_base64 else { continue };
        if let Some(m) = media(&p.nom) {
            if images < max_images {
                blocs.push(json!({ "type": "image", "source": { "type": "base64", "media_type": m, "data": b } })); images += 1;
                for e in &p.entetes { blocs.push(json!({ "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": e } })); }
            }
        } else if p.nom.to_lowercase().ends_with(".eml") {
            if let Ok(o) = B64.decode(b) { texte.push_str(&format!("\n\n--- Mail « {} » ---\n{}", p.nom, resume_eml(&o, max_mail))); }
        }
    }
    blocs.push(json!({ "type": "text", "text": texte }));
    let message = json!({ "type": "user", "message": { "role": "user", "content": blocs } });

    let mut c = crate::atelier_claude::commande(&crate::atelier_claude::exe_claude());
    c.current_dir(racine()?)
        .args(["-p", "--model", "sonnet", "--effort", "low", "--tools", "", "--strict-mcp-config", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"])
        .arg("--json-schema").arg(if livrables { SCHEMA_LIVRABLES } else { SCHEMA_DOSSIER })
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    if std::env::var_os("CLAUDECODE").is_some() { c.env_remove("ANTHROPIC_BASE_URL"); }
    for (k, _) in std::env::vars() { if k.starts_with("CLAUDE") { c.env_remove(k); } }
    c.env_remove("ANTHROPIC_API_KEY");
    // lecture des pièces d'un NOUVEAU dossier : sur le profil réservé à DossIzy dès qu'il est connecté (lot 3)
    if crate::atelier_compte::profil_connecte() { crate::atelier_compte::appliquer_profil(&mut c)?; }
    fs::create_dir_all(racine()?).map_err(|e| e.to_string())?;
    let mut enfant = c.spawn().map_err(|e| format!("Impossible de lancer l'IA : {e}"))?;
    {
        let mut entree = enfant.stdin.take().ok_or("entrée de l'IA indisponible")?;
        entree.write_all(format!("{message}\n").as_bytes()).map_err(|e| e.to_string())?;
    } // fermée : l'IA répond puis s'arrête
    let mut sortie = enfant.stdout.take().ok_or("sortie de l'IA indisponible")?;
    let lecteur = std::thread::spawn(move || { let mut s = String::new(); let _ = sortie.read_to_string(&mut s); s });
    let fin = std::time::Instant::now() + std::time::Duration::from_secs(60);
    loop {
        if enfant.try_wait().map_err(|e| e.to_string())?.is_some() { break; }
        if std::time::Instant::now() > fin { let _ = enfant.kill(); return Err("L'IA n'a pas répondu à temps (1 min).".into()); }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    let texte = lecteur.join().unwrap_or_default();
    let resultat = texte.lines().rev().filter_map(|l| serde_json::from_str::<Value>(l).ok()).find(|v| v["type"] == "result")
        .ok_or("Réponse de l'IA illisible.")?;
    if resultat["is_error"] == true { return Err(format!("L'IA n'a pas pu lire les pièces : {}", resultat["result"].as_str().unwrap_or("erreur"))); }
    let s = resultat["structured_output"].clone();
    if !s.is_object() { return Err("L'IA n'a pas rendu de résultat.".into()); }
    Ok(s)
}

/* ------------------------------------------------------------------ dossier client sur le serveur */

const MISTER: [&str; 3] = ["M", "Mister Enseignes", "Client MR Enseignes"];

fn majuscules(s: &str) -> String { s.trim().to_uppercase() }

/// Clients rangés sur le serveur sous un AUTRE nom : (nom lu dans les pièces, dossier du serveur).
/// EDRA = AXIAL chez nous (Jordan, 30/11/2026 : le dossier « EDRA - CARROSSERIE FRANCIS » pointait vers Z:\E\EDRA, qui n'existe pas)
const ALIAS_CLIENTS: [(&str, &str); 1] = [("edra", "AXIAL")];

fn client_serveur(client: &str) -> String {
    let m = mots(client);
    ALIAS_CLIENTS.iter().find(|(a, _)| m.len() == 1 && m[0] == *a).map(|(_, v)| v.to_string()).unwrap_or_else(|| client.trim().to_string())
}

fn initiale(client: &str) -> String {
    match client.trim().chars().next() {
        Some(c) if c.is_ascii_digit() => "0123 chiffres".into(),
        Some(c) => mots(&c.to_string()).first().map(|m| m.to_uppercase()).unwrap_or_else(|| c.to_uppercase().to_string()),
        None => "_".into(),
    }
}

/// Dossier d'année le plus juste (référence CO2611-… ou PR2611-… → 2026, sinon la plus récente) quand le client range par année
fn annee(p: &Path, reference: &str) -> PathBuf {
    let annees: Vec<PathBuf> = sous_dossiers(p).into_iter()
        .filter(|s| s.file_name().map(|n| { let n = n.to_string_lossy(); n.len() == 4 && n.starts_with("20") && n.chars().all(|c| c.is_ascii_digit()) }).unwrap_or(false))
        .collect();
    if annees.is_empty() { return p.to_path_buf(); }
    let r = reference.to_uppercase();
    let voulue = r.strip_prefix("CO").or_else(|| r.strip_prefix("PR")).and_then(|r| r.get(..2)).map(|a| format!("20{a}"));
    if let Some(v) = voulue { if let Some(a) = annees.iter().find(|a| a.file_name().map(|n| n.to_string_lossy() == v.as_str()).unwrap_or(false)) { return a.clone(); } }
    annees.into_iter().max().unwrap_or_else(|| p.to_path_buf())
}

/// Le nom d'un dossier du serveur désigne-t-il ce client ? Dans les DEUX sens (sinon « Boulanger » ≈ « Boulangerie Dupontel »,
/// « ANTO'S » ≈ « Antoine Le Bihan ») ; « Tartine et chocolat » = « TARTINE ET CHOCOLAT », « SUSHIMAN » = « Sushi Man »
fn meme_client(dossier: &[String], client: &[String]) -> bool {
    !dossier.is_empty() && !client.is_empty() && score(dossier, client) >= 0.6 && score(client, dossier) >= 0.6
}

/// { chemin, existe, autres[] } : le dossier client trouvé, ou le chemin à créer (nouveau client / nouvelle agence)
/// Mots propres au magasin (sans ceux du client ni les mots de métier) : « CARROSSERIE SAINT MARCELLINOISE » → saint, marcellinoise
fn mots_magasin(magasin: &str, client: &str) -> Vec<String> {
    const METIERS: [&str; 6] = ["carrosserie", "garage", "magasin", "boutique", "sarl", "ets"];
    let c = mots(client);
    mots(magasin).into_iter().filter(|m| !c.contains(m) && !METIERS.contains(&m.as_str())).collect()
}

/// Nom d'un nouveau dossier d'agence, au format des agences déjà rangées chez ce client : « SAINT MARCELLIN_CARROSSERIE SAINT
/// MARCELLINOISE » chez AXIAL (VILLE_MAGASIN), « LOURDES » chez Camif Habitat (VILLE)
fn nom_agence(dossier_client: &Path, ville: &str, magasin: &str) -> String {
    let soeurs = sous_dossiers(dossier_client);
    let soulignees = soeurs.iter().filter(|s| s.file_name().map(|n| n.to_string_lossy().contains('_')).unwrap_or(false)).count();
    let (v, m) = (majuscules(ville), majuscules(magasin));
    if !m.is_empty() && soulignees * 2 > soeurs.len() { if v.is_empty() { m } else { format!("{v}_{m}") } }
    else if v.is_empty() { m } else { v }
}

pub(crate) fn localiser(racine_serveur: &str, client: &str, ville: &str, magasin: &str, reference: &str, mister: bool) -> Value {
    let r = PathBuf::from(racine_serveur);
    let mots_client = mots(client);
    let mut cands: Vec<(String, f32)> = vec![];
    // clients Mister Enseignes : « 1001 - CAPELA », « 1059_Pharmacie dampmartoise »
    let dossier_mister = MISTER.iter().fold(r.clone(), |p, s| p.join(s));
    if !mots_client.is_empty() {
        for d in sous_dossiers(&dossier_mister) {
            let n = d.file_name().unwrap_or_default().to_string_lossy().to_string();
            let propres: Vec<String> = mots(&n).into_iter().filter(|m| !m.chars().all(|c| c.is_ascii_digit())).collect();
            if meme_client(&propres, &mots_client) { cands.push((d.to_string_lossy().to_string(), 1.0 + if mister { 1.0 } else { 0.0 })); }
        }
    }
    if let Ok(v) = chercher_dossier(racine_serveur.to_string(), format!("{client} {ville} {magasin}")) {
        // le client lui-même doit correspondre (pas seulement la ville)
        for c in v {
            let p = Path::new(&c.chemin);
            let nom_client = p.strip_prefix(&r).ok().and_then(|x| x.components().nth(1)).map(|x| x.as_os_str().to_string_lossy().to_string()).unwrap_or_default();
            if meme_client(&mots(&nom_client), &mots_client) { cands.push((c.chemin, c.score)); }
        }
    }
    cands.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    cands.dedup_by(|a, b| a.0 == b.0);
    // un dossier de CETTE commande existe déjà chez le client (« CO2612-6021_JULIAN_OPTIQUE », Jordan 02/12/2026 : ECOPUB avait deux
    // dossiers, « 1776 - ECOPUB » et « ECOPUB ») : c'est lui, sans hésiter
    let co = reference.trim().to_uppercase();
    if co.starts_with("CO") && co.len() >= 8 {
        let de_la_commande = |p: &Path| p.file_name().map(|n| {
            let n = n.to_string_lossy().to_uppercase();
            n.strip_prefix(&co).map(|reste| !reste.starts_with(|c: char| c.is_ascii_digit())).unwrap_or(false)
        }).unwrap_or(false);
        let trouves: Vec<PathBuf> = cands.iter().flat_map(|c| sous_dossiers(Path::new(&c.0))).filter(|p| de_la_commande(p)).collect();
        if let Some(p) = trouves.first() {
            let autres: Vec<String> = cands.iter().take(4).map(|c| c.0.clone()).collect();
            return json!({ "chemin": p.to_string_lossy(), "existe": true, "autres": autres });
        }
    }
    let autres: Vec<String> = cands.iter().skip(1).take(4).map(|c| c.0.clone()).collect();
    let (mots_ville, propres_magasin) = (mots(ville), mots_magasin(magasin, client));
    if let Some((meilleur, _)) = cands.first() {
        let p = PathBuf::from(meilleur);
        let dans_mister = p.starts_with(&dossier_mister);
        // le dossier du client lui-même (Z:\A\AXIAL), même si le meilleur candidat est une de ses agences
        let dossier_client = p.strip_prefix(&r).ok().and_then(|x| { let mut c = x.components(); Some(r.join(c.next()?).join(c.next()?)) }).unwrap_or_else(|| p.clone());
        // une agence ne se reconnaît pas à un seul mot commun (« SAINT » de SAINT GENIS LAVAL ou SAINT MEMMIE ≠ SAINT MARCELLIN) :
        // TOUTE la ville, ou l'essentiel du nom propre du magasin
        // quand le magasin est connu, c'est LUI qui désigne l'agence : la ville seule confondrait deux adhérents d'une même ville
        // (« CARROSSERIE FRANCIS » ≠ MARSEILLE_CARROSSERIE_AYVAZIAN, Jordan 30/11/2026)
        let ressemble = |c: &Path| {
            let f = mots(&c.file_name().unwrap_or_default().to_string_lossy());
            if !propres_magasin.is_empty() { score(&propres_magasin, &f) >= 0.6 } else { !mots_ville.is_empty() && score(&mots_ville, &f) >= 1.0 }
        };
        let est_agence = p != dossier_client && ressemble(&p);
        let sans_precision = mots_ville.is_empty() && propres_magasin.is_empty();
        // autres dossiers proposés : seulement ceux qui ressemblent vraiment, pas toutes les « CARROSSERIE … » du client
        let autres: Vec<String> = if sans_precision || dans_mister { autres }
            else { std::iter::once(meilleur.clone()).chain(autres).filter(|c| *c != *meilleur || !est_agence).filter(|c| ressemble(Path::new(c))).take(4).collect() };
        if dans_mister || est_agence || sans_precision {
            return json!({ "chemin": annee(&p, reference).to_string_lossy(), "existe": true, "autres": autres });
        }
        // client connu, agence nouvelle : sous-dossier du CLIENT à créer, nommé comme ses autres agences
        return json!({ "chemin": dossier_client.join(nom_agence(&dossier_client, ville, magasin)).to_string_lossy(), "existe": false, "autres": autres });
    }
    // nouveau client
    let chemin = if mister {
        let n = sous_dossiers(&dossier_mister).iter().filter_map(|d| d.file_name()?.to_string_lossy().chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse::<u32>().ok()).max().unwrap_or(1000) + 1;
        dossier_mister.join(format!("{n} - {}", majuscules(client)))
    } else { r.join(initiale(client)).join(majuscules(client)) };
    json!({ "chemin": chemin.to_string_lossy(), "existe": false, "autres": autres })
}

/// « SID Sud-Est (Service d'Infrastructure de la Défense) » → « SID Sud-Est »
fn sans_parentheses(s: &str) -> String {
    let mut r = String::new(); let mut prof = 0;
    for ch in s.chars() { match ch { '(' => prof += 1, ')' if prof > 0 => prof -= 1, _ if prof == 0 => r.push(ch), _ => {} } }
    r.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Nom du dossier : « CLIENT - MAGASIN » pour une franchise (« AXIAL - CARROSSERIE SAINT MARCELLINOISE », Jordan 27/11/2026 :
/// « AXIAL » seul ne dit pas quel adhérent), sinon « CLIENT - VILLE », ou « MISTER ENSEIGNES - CLIENT »
fn nom_dossier(client: &str, ville: &str, magasin: &str, mister: bool) -> String {
    // jamais de parenthèse dans un nom de dossier (développement d'un sigle, précision…) : le nom reste court
    let (c, m) = (sans_parentheses(client), sans_parentheses(magasin));
    let (client, magasin) = (c.as_str(), m.as_str());
    if mister { return format!("MISTER ENSEIGNES - {}", majuscules(client)); }
    let suite = if mots_magasin(magasin, client).is_empty() { ville } else { magasin };
    if suite.trim().is_empty() { majuscules(client) } else { format!("{} - {}", majuscules(client), majuscules(suite)) }
}

/// Lecture des pièces (≈ 4 s) puis recherche du dossier client sur le serveur
#[tauri::command]
pub async fn atelier_lire_pieces(pieces: Vec<Piece>, racine_serveur: String, objet: Option<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if pieces.is_empty() { return Err("Aucune pièce.".to_string()); }
        if objet.as_deref() == Some("livrables") { return demander_ia(&pieces, true); }
        let l = demander_ia(&pieces, false)?;
        let client = client_serveur(l["client"].as_str().unwrap_or(""));
        let (client, ville, reference) = (client.as_str(), l["ville"].as_str().unwrap_or(""), l["reference"].as_str().unwrap_or(""));
        let magasin = l["magasin"].as_str().unwrap_or("");
        let mister = l["mister_enseignes"] == true;
        let r = if racine_serveur.trim().is_empty() { "Z:\\".to_string() } else { format!("{}\\", racine_serveur.trim().trim_end_matches(['\\', '/'])) };
        let lieu = if client.trim().is_empty() { json!({ "chemin": "", "existe": false, "autres": [] }) } else { localiser(&r, client, ville, magasin, reference, mister) };
        Ok(json!({
            "nom": if client.trim().is_empty() { String::new() } else { nom_dossier(client, ville, magasin, mister) },
            "client": client, "ville": ville, "magasin": magasin, "reference": reference, "mister_enseignes": mister,
            "explication": l["explication"], "chemin": lieu["chemin"], "existe": lieu["existe"], "autres": lieu["autres"],
        }))
    }).await.map_err(|e| e.to_string())?
}

/// Dépose une pièce (PDF, mail, .ai…) dans `pieces\` de la session ; renvoie le nom du fichier
#[tauri::command]
pub fn atelier_deposer_piece(id: String, nom: String, contenu_base64: String) -> Result<String, String> {
    let d = dossier(&id)?.join("pieces");
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let propre: String = Path::new(&nom).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| format!("piece_{}", horodatage().1))
        .chars().map(|c| if r#"<>:"/\|?*"#.contains(c) || c.is_control() { '_' } else { c }).collect();
    let mut cible = d.join(&propre);
    let mut n = 2;
    while cible.exists() {
        let p = Path::new(&propre);
        let base = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
        cible = d.join(format!("{base} ({n}){ext}"));
        n += 1;
    }
    fs::write(&cible, B64.decode(contenu_base64).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    Ok(cible.file_name().unwrap_or_default().to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    #[test]
    fn mail_multipart_lu() {
        let eml = "From: =?utf-8?Q?Yosra_SATY?= <vitrines@tartine-et-chocolat.fr>\r\nSubject: =?utf-8?B?Tm91dmVsbGUgdml0cm9waGFuaWU=?=\r\n\
Content-Type: multipart/alternative; boundary=\"XX\"\r\n\r\n--XX\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n\
Bonjour, boutique de Pontchartrain =C3=A0 voir.\r\n--XX\r\nContent-Type: text/html\r\n\r\n<p>html</p>\r\n--XX--\r\n";
        let r = super::resume_eml(eml.as_bytes(), 6000);
        assert!(r.contains("from: Yosra SATY <vitrines@tartine-et-chocolat.fr>"), "{r}");
        assert!(r.contains("subject: Nouvelle vitrophanie"), "{r}");
        assert!(r.contains("Pontchartrain à voir"), "{r}");
    }

    /// Chaîne complète sur une vraie capture (quelques centimes) : `PIECE=<image> cargo test chaine_reelle -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn chaine_reelle() {
        use base64::Engine;
        let f = std::env::var("PIECE").expect("PIECE");
        let b = super::B64.encode(std::fs::read(&f).unwrap());
        let pieces = vec![super::Piece { nom: "capture.png".into(), contenu_base64: Some(b), texte: None, entetes: vec![] }, super::Piece { nom: "Devis signé.pdf".into(), contenu_base64: None, texte: None, entetes: vec![] }];
        let t = std::time::Instant::now();
        let v = tauri::async_runtime::block_on(super::atelier_lire_pieces(pieces, "Z:".into(), std::env::var("OBJET").ok())).unwrap();
        println!("{v} en {:?}", t.elapsed());
        assert!(v["chemin"].as_str().unwrap().contains("PONTCHARTRAIN"));
    }

    /// Pièces préparées comme l'interface (pieces_test.py) : `PIECES_JSON=<fichier> cargo test pieces_json -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn pieces_json() {
        // même désérialisation que la commande Tauri (champs tels que l'interface les envoie)
        let pieces: Vec<super::Piece> = serde_json::from_str(&std::fs::read_to_string(std::env::var("PIECES_JSON").unwrap()).unwrap()).unwrap();
        let t = std::time::Instant::now();
        let r = tauri::async_runtime::block_on(super::atelier_lire_pieces(pieces, "Z:".into(), std::env::var("OBJET").ok())).unwrap();
        println!("{} en {:?}", serde_json::to_string_pretty(&r).unwrap(), t.elapsed());
    }

    /// Recherche réelle sur le serveur : `cargo test localiser_reel -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn localiser_reel() {
        for (c, v, g, r, m) in [("Ecopub", "", "", "CO2612-6021", true), ("Tartine et Chocolat", "Pontchartrain", "", "CO2611-5990", false), ("Camif Habitat", "Lourdes", "", "", false),
            ("Camif Habitat", "Vannes", "", "", false), ("Antoine Le Bihan", "", "", "", true), ("Nouvelle Attitude", "", "", "", false), ("Boulangerie Dupontel", "Lyon", "", "", false),
            ("AXIAL", "Saint-Marcellin", "Carrosserie Saint Marcellinoise", "CO2611-5992", false), ("AXIAL", "Reims", "Carrosserie Badet", "", false),
            ("AXIAL", "Tinqueux", "", "", false), ("AXIAL", "", "", "", false), ("EDRA", "Marseille", "Carrosserie Francis", "CO2611-6001", false)] {
            let c = &super::client_serveur(c);
            let t = std::time::Instant::now();
            println!("{c} / {v} / {g} → {} → {} ({:?})", super::nom_dossier(c, v, g, m), super::localiser("Z:\\", c, v, g, r, m), t.elapsed());
        }
    }
}

#[cfg(test)]
mod test_noms_champs {
    #[test]
    fn piece_venue_de_l_interface() {
        let p: super::Piece = serde_json::from_str(r#"{"nom":"capture-1.jpg","contenuBase64":"QUJD","entetes":["RA=="]}"#).unwrap();
        assert_eq!(p.contenu_base64.as_deref(), Some("QUJD"));
        assert_eq!(p.entetes.len(), 1);
    }
    #[test]
    fn dossier_de_la_commande_prioritaire() {
        let r = std::env::temp_dir().join(format!("batizy_loc_{}", std::process::id()));
        let mr = r.join("M").join("Mister Enseignes").join("Client MR Enseignes");
        for d in ["1776 - ECOPUB/CO2509-4213", "ECOPUB/CO2612-60210", "ECOPUB/FAB-CO2612-6021", "ECOPUB/CO2612-6021_JULIAN_OPTIQUE"] { std::fs::create_dir_all(mr.join(d)).unwrap(); }
        let v = super::localiser(&r.to_string_lossy(), "Ecopub", "", "", "CO2612-6021", true);
        assert!(v["chemin"].as_str().unwrap().ends_with("CO2612-6021_JULIAN_OPTIQUE"), "{v}");
        // commande sans dossier : comme avant, le dossier du client
        let v = super::localiser(&r.to_string_lossy(), "Ecopub", "", "", "CO2612-9999", true);
        assert!(v["chemin"].as_str().unwrap().ends_with("ECOPUB"), "{v}");
        let _ = std::fs::remove_dir_all(&r);
    }
    #[test]
    fn nom_sans_parentheses() {
        assert_eq!(super::nom_dossier("SID Sud-Est (Service d'Infrastructure de la Défense)", "Lyon", "", false), "SID SUD-EST - LYON");
    }
}
