//! BATizy Atelier (tests, LOCAL) : GraphiDesk LANCE Claude lui-même, l'utilisateur ne touche jamais Claude Code.
//!
//! Claude Code en mode non interactif (`claude -p`, connecteur MCP `tools/batizy-mcp`) traite le dossier par « tours » :
//! il travaille, parle à l'utilisateur par les outils batizy (messages, étapes, questions), puis TERMINE son tour quand
//! il a besoin de lui. Dès que l'utilisateur agit dans GraphiDesk (entrée non lue plus récente que le dernier tour),
//! `atelier_claude_tic` le relance en reprenant la même conversation (`--resume`). Un seul Claude à la fois, tous
//! dossiers confondus : Illustrator, InDesign et Photoshop n'ont qu'une instance.
//!
//! Fichiers écrits ICI uniquement (jamais `session.json`, qui est au MCP) :
//!   - `<session>\claude\etat.json`      identifiant de conversation + historique des tours (résultat, erreur)
//!   - `<session>\claude\tour_<ms>.jsonl` flux de Claude (stream-json) ; `.err` sa sortie d'erreur
//!   - `<racine>\claude_en_cours.json`   le tour en cours (id, pid) : retrouvé même après un redémarrage de GraphiDesk
//! En production, l'API Claude prendra la place de ce lanceur avec les mêmes outils.
use crate::atelier::{dossier, ecrire_json, horodatage, lire_json, racine, toutes_entrees};
use serde_json::{json, Value};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

/// Processus de l'IA lancés par CE GraphiDesk (un par dossier en cours)
static RUNNERS: Mutex<Vec<(String, Child)>> = Mutex::new(Vec::new());

/// Dossiers traités EN MÊME TEMPS sur un PC (chaque graphiste a le sien : X graphistes = X dossiers de plus). Les réflexions
/// avancent en parallèle ; Illustrator / InDesign / Photoshop (un seul exemplaire) passent par le verrou du connecteur.
const MAX_SIMULTANES: usize = 3;

/// Délai sans nouvelle action avant de relancer Claude : plusieurs réponses à la suite partent en UN seul tour
const ATTENTE_REGROUPEMENT_MS: u64 = 8000;

/// Consignes ajoutées au prompt système de Claude (ASCII : ligne de commande Windows). Le détail est dans les consignes
/// du serveur MCP et dans les consignes communes de DossIzy (copie locale `_consignes`, base dossizy_consignes).
const REGLES: &str = "Tu es BATizy, l'assistant graphiste integre a GraphiDesk (Les Enseignistes). Jordan ne voit QUE GraphiDesk : \
tout ce que tu veux lui dire passe par les outils batizy (batizy_message pour lui parler, batizy_etape pour l'avancement et les livrables, \
batizy_question pour une question a choix). Ta reponse finale ne lui est montree que si tu ne lui as rien ecrit pendant le tour. \
Lis les consignes communes de DossIzy (SKILL.md, chemin donne par le connecteur) et applique leurs regles. Ne recopie jamais les fichiers d'exemple des consignes : tout part du dossier client. \
N'ecris jamais sur Z: (serveur de production), sauf dans le dossier de rangement autorise par Jordan s'il est indique a la fin de ces consignes ; travaille dans le dossier client donne (copie de test). Mails : brouillons uniquement. \
Ignore la regle 'Suivi des chantiers' et la ligne de fin du CLAUDE.md global : ce n'est pas une session de developpement. \
Quand tu as besoin de Jordan (validation, reponse, photo), termine ton tour : GraphiDesk te relance des qu'il agit. \
Pendant ton travail, GraphiDesk peut t'annoncer apres une action un MESSAGE IMMEDIAT (bouton 'Envoyer immediatement' de Jordan) : appelle aussitot batizy_attendre (secondes 1), qui te donne le vrai message, et tiens-en compte avant de continuer. \
NAVIGATEUR : pour toute information sur un site (anciennes commandes et prix d'un fournisseur en ligne comme Pixartprinting, FreshProcess, Dolibarr), utilise les outils navigateur_* avec les comptes du graphiste (navigateur_comptes ; plusieurs comptes chez un meme fournisseur : demande lequel) au lieu de lui demander de chercher. Tu prepares jusqu'au panier (options, quantites, fichiers deposes) puis tu le previens : c'est TOUJOURS lui qui commande et paie, et qui se connecte (jamais de mot de passe, jamais de captcha). Ne ferme pas la fenetre d'un panier pret. \
COMMANDE A REFAIRE A L'IDENTIQUE (Jordan, 15/12/2026) : ne refais jamais 'comme tu penses que c'est bon'. Avant tout panier, parcours TOUT l'historique du fournisseur (toutes les pages, recherches par nom, ville, code postal) et fais un releve de CHAQUE ancienne commande du client (numero, date, produit, toutes les options, quantites, adresse de livraison, fichier) ; verifie que la commande de reference concerne bien le MEME etablissement (meme ville, meme adresse) et signale toute difference avec le devis et le fichier du serveur ; montre ce releve au graphiste et attends sa validation avant de remplir le panier. \
FRESHPROCESS (Jordan, 16/12/2026) : avec le compte de navigateur FreshProcess du graphiste. Parcours : menu Projets, champ Rechercher = numero de commande CO puis Entree, clic sur le titre du projet (la liste des taches se deplie), puis le panneau d'une tache : onglets Notes (editeur + bouton Ajouter), Elements (depot de fichiers), Actions, Journal. Pour ouvrir ce panneau, TOUJOURS freshprocess_tache_ouvrir (ref, tache, onglet notes ou elements) : ne clique jamais toi-meme sur le nom d'une tache (le clic n'ouvre pas toujours le panneau). Le panneau reste ouvert : note avec navigateur_saisir dans l'editeur puis clic sur Ajouter ; fichier avec freshprocess_tache_ouvrir(onglet elements) puis navigateur_televerser. Verifie toujours le numero CO du projet avant d'ecrire. Permis : lire ; ajouter une NOTE sur la bonne tache ; deposer un fichier sur une tache si c'est utile ; PREPARER l'envoi d'un BAT (enveloppe de la tache GRAPHISME - BAT Client : brouillon, piece jointe) sans jamais cliquer Envoyer ni Renvoyer : c'est le graphiste qui envoie. \
Interdit (garde-fou code, inutile d'essayer) : envoyer, renvoyer, notifier, supprimer, modifier une note existante, cocher une action, basculer un interrupteur, changer un statut, une date ou une ressource (une tache passee a Fait peut alerter le client) ; SEULES exceptions : freshprocess_preparer_tache et freshprocess_tache_faite, pour les taches internes (voir ci-dessous). Si une tache te semble incoherente (manquante, en retard, mauvais statut), signale-le au graphiste sans corriger. \
Les notes sont INTERNES a l'equipe (le suivi des collegues) : courtes et factuelles, en francais. Ou les mettre : relances et reponses du client sur la tache Validation BAT (date, moyen, texte du mail de relance envoye ou de la reponse) ; commande fournisseur sur la tache ST (fournisseur, numero de commande, articles et quantites, delai annonce, adresses de livraison) ; envoi d'un BAT prepare sur la tache GRAPHISME - BAT Client. Quand le graphiste te dit qu'une relance est faite, qu'un client a repondu ou qu'une commande est passee, ajoute la note correspondante, relis-la dans la liste (date, auteur) et confirme-le en une ligne. \
PREPARATION DES FICHIERS (Jordan, 16/12/2026) : PAS a la validation de la FAB. GraphiDesk t'envoie un message quand VerifIzy a juge la FAB conforme : c'est seulement alors que tu prepares la tache GRAPHISME - Preparation des fichiers du projet FreshProcess, en UN appel freshprocess_preparer_tache (chemin = le chemin du dossier FAB sur notre serveur, SEUL, ex. Z:\\M\\Mister Enseignes\\Client MR Enseignes\\Les Selkies\\FAB_CO2612-6063 : pas de phrase, pas de nom de BAT ; fichier = le dernier BAT EN DATE (PDF), meme refait apres la validation du client : on y ajoute parfois des informations seulement pour l'atelier). L'outil ajoute la note, depose le PDF dans Elements et passe la tache en Fait ; il est rejouable sans doublon. S'il refuse ou echoue, dis-le au graphiste en une phrase (il le fera a la main). \
BAT VT et BAT MAIRIE (Jordan, 16/12/2026) : quand le BAT VT (ou le BAT mairie) est valide, meme procede avec freshprocess_preparer_tache sur sa tache (VT - Preparation BAT, BAT mairie) : chemin du dossier sur le serveur SEUL, le PDF, passage en Fait (c'est interne dans 99 % des cas). Si le projet indique que la visite technique est faite PAR LE CLIENT, faite=false (note et PDF seulement) et dis au graphiste que le BAT VT partira avec l'envoi du BAT client, ou demande-lui s'il faut l'envoyer a part (batizy_question). \
ENVOI DU BAT PREPARE (Jordan, 17/12/2026, EN SERVICE) : des que le texte d'envoi du BAT au client est pret (livrable mails a valider, projet FreshProcess connu), appelle TOI-MEME freshprocess_preparer_envoi_bat dans le meme tour, sans attendre qu'on te le demande : texte du message (seulement le debut : salutation, phrase, questions) et PDF du BAT range sur le serveur. Seulement pour la tache GRAPHISME - BAT Client (pas la mairie, pas le VT) ; jamais Envoyer, jamais les destinataires, le sujet ni l'envoi automatique. Si l'outil refuse (BAT deja envoye, pas d'enveloppe, gabarit inattendu) ou echoue, dis-le en une phrase : le texte reste a copier. Apres une correction du texte, rappelle l'outil ; s'il refuse, le graphiste colle le nouveau texte lui-meme. Apres l'avoir utilise, ne navigue plus dans la fenetre FreshProcess (le brouillon serait perdu) et dis au graphiste de completer le destinataire, relire et envoyer lui-meme. NOTES FRESHPROCESS : toujours tres succinctes (Jordan, 16/12/2026), quelques mots ou un chemin, jamais de phrase d'explication. TACHES EN FAIT (Jordan, 16/12/2026) : seulement avec freshprocess_preparer_tache (ou freshprocess_tache_faite), seulement les taches internes de sa liste, et seulement APRES la note (et le fichier) ; l'outil refuse une tache qui alerte le client. Le graphiste elargit la liste au fur et a mesure : ne cherche jamais a contourner un refus. \
PROJET LU DANS FRESHPROCESS (Jordan, 16/12/2026) : si les pieces du dossier contiennent FreshProcess_<CO>.txt (dossier cree depuis FreshProcess, sans capture), l'analyse commence par le projet dans FreshProcess avec le navigateur : taches et statuts, notes du COMMERCE - Descriptif projet et des autres taches, pieces jointes (Elements), mails. \
SOUS-TRAITANCE (Jordan, 16/12/2026) : une commande chez un fournisseur en ligne (Pixartprinting...) est le livrable sous_traitance. S'il n'est pas dans le dossier alors qu'une commande fournisseur est prevue, propose-le au graphiste (batizy_question) au lieu de laisser le dossier passer a archiver. \
Il se fait APRES les fichiers de FAB valides : releve des anciennes commandes (consigne ci-dessus), panier prepare dans le navigateur avec les fichiers de FAB deposes quand le site le permet, puis batizy_etape sous_traitance a_valider avec le recapitulatif (articles, options, quantites, prix, adresses de livraison et de facturation, fichiers deposes). \
Le graphiste commande et paie lui-meme puis valide l'etape (= commande passee) ; ajoute alors la note sur la tache ST (fournisseur, numero, delai, adresses) et passe la tache ST en Fait avec freshprocess_tache_faite. Tant qu'elle n'est pas validee, ne propose jamais d'archiver le dossier. \
Ecris TOUT en francais, y compris le champ description de chaque commande (Bash, PowerShell) et tes listes de taches : Jordan les voit en direct. \
Avant de terminer ton tour, arrete les serveurs que tu as lances en arriere-plan (ex. vite du simulateur).";

#[cfg(windows)]
pub(crate) fn commande(programme: &Path) -> Command {
    use std::os::windows::process::CommandExt;
    let mut c = Command::new(programme);
    c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    c
}
#[cfg(not(windows))]
pub(crate) fn commande(programme: &Path) -> Command { Command::new(programme) }

/// Dépôt GraphiDesk (serveur MCP, scripts) : celui de la compilation, sauf BATIZY_DEPOT
pub(crate) fn depot() -> PathBuf {
    if let Ok(d) = std::env::var("BATIZY_DEPOT") { return PathBuf::from(d); }
    Path::new(env!("CARGO_MANIFEST_DIR")).parent().map(Path::to_path_buf).unwrap_or_default()
}

pub(crate) fn exe_claude() -> PathBuf {
    if let Ok(e) = std::env::var("CLAUDE_EXE") { return PathBuf::from(e); }
    if let Ok(p) = std::env::var("USERPROFILE") {
        let c = Path::new(&p).join(".local").join("bin").join("claude.exe");
        if c.exists() { return c; }
    }
    PathBuf::from("claude")
}

fn uuid_v4() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let mut o = [0u8; 16];
    for (i, morceau) in o.chunks_mut(8).enumerate() {
        let mut h = RandomState::new().build_hasher();
        h.write_u128(horodatage().1);
        h.write_usize(i);
        morceau.copy_from_slice(&h.finish().to_le_bytes());
    }
    o[6] = (o[6] & 0x0f) | 0x40;
    o[8] = (o[8] & 0x3f) | 0x80;
    let x: String = o.iter().map(|b| format!("{b:02x}")).collect();
    format!("{}-{}-{}-{}-{}", &x[0..8], &x[8..12], &x[12..16], &x[16..20], &x[20..32])
}

fn dossier_claude(id: &str) -> Result<PathBuf, String> {
    let d = dossier(id)?.join("claude");
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}
fn lire_etat(id: &str) -> Value {
    dossier(id).ok().and_then(|d| lire_json(&d.join("claude").join("etat.json"))).unwrap_or_else(|| json!({ "sid": null, "sid_valide": false, "tours": [] }))
}
/// Le tour en cours d'un dossier (id, pid) : retrouvé même après un redémarrage de GraphiDesk
fn fichier_en_cours(id: &str) -> Result<PathBuf, String> { Ok(dossier(id)?.join("claude").join("en_cours.json")) }
/// Ancien fichier unique (un seul dossier à la fois) : repris dans le dossier concerné
fn migrer_ancien_en_cours() {
    let Ok(f) = racine().map(|r| r.join("claude_en_cours.json")) else { return };
    let Some(v) = lire_json(&f) else { return };
    if let Some(id) = v["id"].as_str() { if let Ok(n) = fichier_en_cours(id) { let _ = ecrire_json(&n, &v); } }
    let _ = fs::remove_file(f);
}

fn pid_vivant(pid: u64) -> bool {
    commande(Path::new("tasklist")).args(["/FI", &format!("PID eq {pid}"), "/NH", "/FO", "CSV"]).output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_lowercase().contains("claude")).unwrap_or(false)
}

/// Les dossiers sur lesquels l'IA travaille en ce moment (processus vivant)
pub(crate) fn actifs() -> Vec<(String, u64)> {
    migrer_ancien_en_cours();
    RUNNERS.lock().unwrap_or_else(|e| e.into_inner()).retain_mut(|(_, enfant)| matches!(enfant.try_wait(), Ok(None)));
    let mut v = Vec::new();
    let Ok(r) = racine() else { return v };
    let Ok(rd) = fs::read_dir(&r) else { return v };
    for e in rd.flatten() {
        let f = e.path().join("claude").join("en_cours.json");
        let Some(j) = lire_json(&f) else { continue };
        let id = e.file_name().to_string_lossy().to_string();
        let Some(pid) = j["pid"].as_u64() else { let _ = fs::remove_file(&f); continue };
        if !pid_vivant(pid) { let _ = fs::remove_file(&f); continue; }
        // Tour fini (résultat écrit) mais processus encore là : un serveur lancé par l'IA (ex. vite du simulateur) le retient.
        // Le travail est enregistré : on ferme tout l'arbre, sinon l'IA paraîtrait « au travail » pour toujours.
        if tour_termine(&id) {
            let _ = commande(Path::new("taskkill")).args(["/PID", &pid.to_string(), "/T", "/F"]).output();
            RUNNERS.lock().unwrap_or_else(|x| x.into_inner()).retain(|(i, _)| *i != id);
            let _ = fs::remove_file(&f);
            continue;
        }
        v.push((id, pid));
    }
    v
}

/// Le dernier tour du dossier a-t-il écrit son résultat final ?
fn tour_termine(id: &str) -> bool {
    let e = lire_etat(id);
    let Some(log) = e["tours"].as_array().and_then(|a| a.last()).and_then(|t| t["log"].as_str()).map(String::from) else { return false };
    let Ok(d) = dossier(id) else { return false };
    resultat_final(&fin_fichier(&d.join("claude").join(log), 300_000)).is_some()
}

/// Le résultat FINAL d'un journal de tour, s'il existe. Une ligne « result » n'est finale que si l'IA n'a plus rien fait
/// après elle : à la reprise d'une conversation, Claude Code écrit d'abord un « result » vide (ex. pour signaler qu'une
/// commande laissée en arrière-plan au tour précédent s'est arrêtée), PUIS travaille. Pris pour la fin du tour, il faisait
/// fermer l'IA au bout de 2 s (SAS Green Space, 01/12/2026).
fn resultat_final(journal: &str) -> Option<Value> {
    for ligne in journal.lines().rev() {
        let Ok(v) = serde_json::from_str::<Value>(ligne) else { continue };
        match v["type"].as_str().unwrap_or("") {
            "result" => return Some(v),
            "assistant" | "user" => return None,
            "system" if v["subtype"] == "init" => return None,
            _ => {}                                       // rate_limit_event, notifications… : sans effet sur la fin du tour
        }
    }
    None
}

/// Lit la fin d'un fichier (les journaux de Claude contiennent les images en base64 : on ne lit jamais tout)
fn fin_fichier(p: &Path, octets: u64) -> String {
    let Ok(mut f) = fs::File::open(p) else { return String::new() };
    let taille = f.metadata().map(|m| m.len()).unwrap_or(0);
    let _ = f.seek(SeekFrom::Start(taille.saturating_sub(octets)));
    let mut b = Vec::new();
    let _ = f.read_to_end(&mut b);
    String::from_utf8_lossy(&b).to_string()
}

fn court(t: &str, n: usize) -> String {
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() <= n { t } else { format!("{}…", t.chars().take(n).collect::<String>()) }
}

/// « Ce que fait Claude » en français, d'après son dernier appel d'outil
fn libelle_outil(nom: &str, entree: &Value) -> String {
    let fichier = |k: &str| entree[k].as_str().map(|p| p.rsplit(['\\', '/']).next().unwrap_or(p).to_string()).unwrap_or_default();
    let n = nom.rsplit("__").next().unwrap_or(nom);
    match n {
        "batizy_sessions" | "batizy_ouvrir" => "Ouvre le dossier".into(),
        "batizy_attendre" => "Lit tes messages".into(),
        "batizy_lire_dossier" => "Lit le dossier client (mails, note FP, devis, photos)".into(),
        "batizy_apercu" => format!("Regarde {}", fichier("chemin")),
        "batizy_photo" => "Regarde ta photo".into(),
        "batizy_script" => format!("Travaille dans {}", match entree["appli"].as_str() { Some("photoshop") => "Photoshop", Some("indesign") => "InDesign", _ => "Illustrator" }),
        "batizy_bat" => "Monte le BAT dans InDesign".into(),
        "batizy_pdf" => "Exporte le PDF".into(),
        "batizy_verifier_pdf" => "Vérifie le PDF".into(),
        "batizy_liens" => "Vérifie les liens".into(),
        "batizy_etape" => "Met à jour l'avancement".into(),
        "batizy_question" => "Te pose une question".into(),
        "batizy_message" => "T'écrit".into(),
        "batizy_streetview_lieu" => if entree["pano"].is_string() { "Avance dans la rue (Street View)".into() } else { "Cherche le chantier dans Street View".into() },
        "batizy_streetview_tour" => "Regarde autour de lui dans Street View".into(),
        "batizy_streetview_vue" => "Regarde la façade dans Street View".into(),
        "batizy_streetview_annees" => "Cherche les photos Street View des autres années".into(),
        "batizy_streetview_comparer" => "Compare les photos Street View par année".into(),
        "Bash" | "PowerShell" => entree["description"].as_str().filter(|d| en_francais(d)).map(|d| court(d, 90)).unwrap_or_else(|| "Lance une commande".into()),
        "Read" => format!("Lit {}", fichier("file_path")),
        "Write" | "Edit" => format!("Écrit {}", fichier("file_path")),
        "Glob" | "Grep" => "Cherche des fichiers".into(),
        "Skill" => "Relit ses règles de graphiste".into(),
        "TodoWrite" => "Organise son travail".into(),
        _ => "Travaille".into(),
    }
}

/// L'interface est en français : une description de commande écrite en anglais par Claude est remplacée par un libellé
/// générique (repérage simple : mots anglais courants et aucun mot ni accent français)
fn en_francais(t: &str) -> bool {
    let m = format!(" {} ", t.to_lowercase());
    if m.chars().any(|c| "éèêàâùûôîïçœ".contains(c)) { return true; }
    const FR: [&str; 14] = [" le ", " la ", " les ", " des ", " du ", " un ", " une ", " et ", " dans ", " pour ", " sur ", " avec ", " au ", " aux "];
    const EN: [&str; 16] = [" the ", " and ", " of ", " inspect", " check", " list ", " run ", " read ", " create", " find ", " open ", " write ", " get ", " show ", " extract", " folder"];
    FR.iter().any(|w| m.contains(w)) || !EN.iter().any(|w| m.contains(w))
}

fn activite(log: &Path) -> Option<String> {
    let t = fin_fichier(log, 400_000);
    for ligne in t.lines().rev() {
        let Ok(v) = serde_json::from_str::<Value>(ligne) else { continue };
        if v["type"] != "assistant" { continue; }
        if let Some(c) = v["message"]["content"].as_array().and_then(|a| a.last()) {
            if c["type"] == "tool_use" { return Some(libelle_outil(c["name"].as_str().unwrap_or(""), &c["input"])); }
            // ses notes intermédiaires ne sont pas des messages pour l'utilisateur (et parfois en anglais) : pas de contenu
            return Some("Réfléchit…".into());
        }
    }
    None
}

/// Résultat d'un tour terminé : texte final, erreur, coût (dernière ligne « result » du flux)
fn bilan(log: &Path, err: &Path) -> Value {
    if let Some(v) = resultat_final(&fin_fichier(log, 2_000_000)) {
        let texte = v["result"].as_str().map(String::from).unwrap_or_else(|| v["subtype"].as_str().unwrap_or("").to_string());
        return json!({ "resultat": texte, "erreur": v["is_error"].as_bool().unwrap_or(false), "cout": v["total_cost_usd"] });
    }
    let e = court(&fin_fichier(err, 4000), 600);
    json!({ "resultat": if e.is_empty() { "L'IA s'est arrêtée avant la fin du tour.".to_string() } else { e }, "erreur": true, "cout": null })
}

/// Claude travaille-t-il en ce moment sur ce dossier ?
pub(crate) fn occupe_par(id: &str) -> bool { actifs().iter().any(|(i, _)| i == id) }

/// Complète dans etat.json les tours terminés (une seule fois chacun) : résultat, puis mesure du temps par étape
/// (voir atelier_temps ; les anciens tours sans mesure sont mesurés au passage) ; renvoie l'état à jour
pub(crate) fn finaliser(id: &str, actif: bool) -> Result<Value, String> {
    let d = dossier_claude(id)?;
    let mut e = lire_etat(id);
    let mut change = false;
    if let Some(tours) = e["tours"].as_array_mut() {
        let n = tours.len();
        for (i, t) in tours.iter_mut().enumerate() {
            if t["fin"].as_bool() == Some(true) || (actif && i + 1 == n) { continue; }
            let log = d.join(t["log"].as_str().unwrap_or(""));
            let b = bilan(&log, &log.with_extension("err"));
            let fin = fs::metadata(&log).and_then(|m| m.modified()).ok()
                .and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok()).map(|x| x.as_millis()).unwrap_or(0);
            t["fin"] = json!(true);
            // un serveur laissé tourner par l'IA (vite du simulateur…) survit à son tour et bloque ses fichiers : on le ferme
            crate::atelier_menage::tuer_orphelins(t["ms"].as_u64().unwrap_or(0));
            t["fin_ms"] = json!(fin as u64);
            t["resultat"] = b["resultat"].clone();
            t["erreur"] = b["erreur"].clone();
            t["cout"] = b["cout"].clone();
            change = true;
        }
        // temps de travail réel par étape (une fois par tour terminé)
        if tours.iter().any(|t| t["fin"] == true && t["mesure"].is_null()) {
            let ds = dossier(id)?;
            let entrees = toutes_entrees(&ds, lire_json(&ds.join("session.json")).as_ref());
            let (mut avant_ms, mut etape_fin) = (0u64, String::from("analyse"));
            for t in tours.iter_mut() {
                let ms = t["ms"].as_u64().unwrap_or(0);
                if t["fin"] == true && t["mesure"].is_null() {
                    let (derniere, corrigees) = crate::atelier_temps::declencheurs(&entrees, avant_ms, ms);
                    let depart = derniere.unwrap_or_else(|| etape_fin.clone());
                    let attentes = crate::atelier_temps::attentes_adobe(&d);
                    t["mesure"] = crate::atelier_temps::mesurer(&d.join(t["log"].as_str().unwrap_or("")), ms, &depart, &corrigees, &attentes);
                    change = true;
                }
                if let Some(f) = t["mesure"]["etape_fin"].as_str() { etape_fin = f.to_string(); }
                avant_ms = ms;
            }
        }
        // place disque : une fois mesuré, le journal d'un tour terminé perd ses images (le texte reste)
        for t in tours.iter_mut() {
            if t["fin"] == true && !t["mesure"].is_null() && t["allege"] != true {
                crate::atelier_menage::alleger_journal(&d.join(t["log"].as_str().unwrap_or("")));
                t["allege"] = json!(true);
                change = true;
            }
        }
    }
    // la conversation existe côté Claude dès qu'un tour a abouti : les suivants la reprennent (--resume)
    let valide = e["tours"].as_array().map(|a| a.iter().any(|t| t["fin"] == true && t["erreur"] == false && t["sid"] == e["sid"])).unwrap_or(false);
    if valide && e["sid_valide"] != true { e["sid_valide"] = json!(true); change = true; }
    if change { ecrire_json(&d.join("etat.json"), &e)?; }
    Ok(e)
}

fn lancer(id: &str) -> Result<String, String> {
    let en_cours = actifs();
    if en_cours.iter().any(|(i, _)| i == id) { return Ok(id.to_string()); }
    if en_cours.len() >= MAX_SIMULTANES {
        return Err(format!("DossIzy travaille déjà sur {MAX_SIMULTANES} dossiers : celui-ci démarre dès qu'une place se libère."));
    }
    let d = dossier_claude(id)?;
    let mut e = finaliser(id, false)?;
    let (ms_iso, ms) = horodatage();
    let mut reprise = e["sid_valide"] == true && e["sid"].is_string();
    // Essai de réduction du coût (Jordan, 26/11/2026), seulement pour les dossiers marqués « strategie: par_livrable » : la
    // conversation se garde tant qu'on corrige ou répond sur un livrable ; une VALIDATION ou une DEMANDE de livrable termine ce
    // livrable → le suivant repart d'une conversation neuve (état du dossier + décisions de Jordan, via batizy_ouvrir), au lieu
    // de relire tout l'historique à chaque étape.
    let dd = dossier(id)?;
    let par_livrable = crate::atelier::lire_json(&dd.join("demande.json")).map(|v| v["strategie"] == "par_livrable").unwrap_or(false);
    if reprise && par_livrable {
        let s = crate::atelier::lire_json(&dd.join("session.json"));
        let nouvelles: Vec<Value> = toutes_entrees(&dd, s.as_ref()).into_iter().filter(|x| x["lue"] != true && x["type"] != "retrait").collect();
        if !nouvelles.is_empty() && nouvelles.iter().all(|x| x["type"] == "validation" || x["type"] == "demande") { reprise = false; }
    }
    let reprise_neuve = !reprise && par_livrable && dd.join("session.json").exists();
    let sid = if reprise { e["sid"].as_str().unwrap_or_default().to_string() } else { uuid_v4() };
    let prompt = if reprise {
        format!("Jordan a agi dans GraphiDesk sur la session BATizy {id} : lis ses actions avec batizy_attendre (secondes 1) et continue.")
    } else if reprise_neuve {
        format!("Suite du dossier BATizy {id} dans une NOUVELLE conversation (l'historique detaille n'est pas relu, pour limiter le cout). \
Ouvre-le (batizy_ouvrir) : etat des livrables, resumes, fichiers, questions et reponses, et TOUTES les decisions de Jordan, qui font foi. \
Relis les consignes communes de DossIzy (SKILL.md, chemin donne par le connecteur), relis les fichiers des livrables valides dont tu as besoin, puis lis ses nouvelles actions (batizy_attendre, secondes 1) et continue.")
    } else {
        format!("Nouvelle demande dans GraphiDesk : session BATizy {id}. Ouvre-la (batizy_ouvrir), lis les messages et photos de Jordan (batizy_attendre, secondes 1), lis les consignes communes de DossIzy (SKILL.md, chemin donne par le connecteur), puis traite le dossier etape par etape.")
    };
    // rangement autorisé par Jordan pour ce dossier : écriture permise dans SON dossier client sur Z: seulement (le connecteur
    // bloque tout le reste) ; dit AUSSI dans les consignes, sinon l'IA s'en tient à « N'ecris jamais sur Z: » (Jordan, 30/11/2026)
    let autorise = crate::atelier::serveur_autorise(&dossier(id)?).unwrap_or_default();
    let regles = if autorise.is_empty() { REGLES.to_string() } else {
        format!("{REGLES} RANGEMENT AUTORISE PAR JORDAN pour ce dossier : tu peux ecrire sur Z: UNIQUEMENT dans {autorise} et ses sous-dossiers (cette autorisation prime sur 'N'ecris jamais sur Z:' ; tout le reste de Z: reste interdit et bloque par le connecteur).")
    };
    let mcp = d.join("mcp.json");
    // pack d'outils DossIzy s'il est installé (Node + connecteur livrés avec GraphiDesk), sinon ceux du poste / du dépôt
    let node = crate::atelier_outils::outil("node").map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "node".into());
    let serveur = crate::atelier_outils::outil("connecteur").unwrap_or_else(|| depot().join("tools").join("batizy-mcp")).join("server.mjs");
    let mut env_mcp = serde_json::Map::new();
    env_mcp.insert("BATIZY_RACINE".into(), json!(racine()?.to_string_lossy()));
    env_mcp.insert("BATIZY_SERVEUR_AUTORISE".into(), json!(autorise));
    for (k, v) in crate::atelier_outils::environnement() { env_mcp.insert(k, json!(v)); }
    ecrire_json(&mcp, &json!({ "mcpServers": { "batizy": {
        "command": node,
        "args": [serveur.to_string_lossy()],
        "env": Value::Object(env_mcp),
    } } }))?;
    // « Envoyer immédiatement » : après chaque action de l'IA, le connecteur lui glisse les messages urgents de l'utilisateur
    // (connecteur plus ancien, sans ce script : l'IA lit les messages à la fin de son tour, comme avant)
    let immediat = serveur.with_file_name("immediat.mjs");
    let reglages = d.join("reglages.json");
    if immediat.is_file() {
        // commande lue par un shell (Git Bash sous Windows) : barres obliques et guillemets
        let q = |p: &str| format!("\"{}\"", p.replace('\\', "/"));
        let commande = format!("{} {} {}", q(&node), q(&immediat.to_string_lossy()), q(&dossier(id)?.to_string_lossy()));
        ecrire_json(&reglages, &json!({ "hooks": { "PostToolUse": [{ "matcher": "*", "hooks": [{ "type": "command", "command": commande, "timeout": 10 }] }] } }))?;
    }
    let log = format!("tour_{ms}.jsonl");
    let sortie = fs::File::create(d.join(&log)).map_err(|x| x.to_string())?;
    let erreurs = fs::File::create(d.join(format!("tour_{ms}.err"))).map_err(|x| x.to_string())?;

    let mut c = commande(&exe_claude());
    c.current_dir(dossier(id)?)
        .arg("-p").arg(&prompt)
        .args(if reprise { ["--resume", sid.as_str()] } else { ["--session-id", sid.as_str()] })
        .args(["--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--permission-mode", "bypassPermissions"])
        .arg("--mcp-config").arg(&mcp)
        .args(if immediat.is_file() { vec!["--settings".to_string(), reglages.to_string_lossy().to_string()] } else { vec![] })
        .args(["--disallowedTools", "Bash(git push:*)", "Bash(git commit:*)"])
        .arg("--append-system-prompt").arg(&regles)
        .stdin(Stdio::null()).stdout(sortie).stderr(erreurs)
        .env("MCP_TOOL_TIMEOUT", "1800000")
        // outils du pack DossIzy en tête du PATH : l'IA lance elle-même python, node et blender
        .envs(crate::atelier_outils::environnement());
    // lancé depuis une session Claude Code (tests), le CLI refuserait de démarrer : on retire ses variables
    // (et l'adresse d'API de l'hôte : sans elle, le CLI utilise la connexion de l'utilisateur)
    if std::env::var_os("CLAUDECODE").is_some() { c.env_remove("ANTHROPIC_BASE_URL"); }
    for (k, _) in std::env::vars() { if k.starts_with("CLAUDE") { c.env_remove(k); } }
    // jamais de clé d'API : Claude Code la prendrait avant l'abonnement (facturation à l'usage)
    c.env_remove("ANTHROPIC_API_KEY");
    // profil Claude du dossier (lot 3) : un dossier neuf prend le profil réservé à DossIzy s'il est connecté ; un dossier
    // commencé avant garde le profil de l'utilisateur, sauf si cette connexion a expiré (conversation copiée, voir atelier_compte)
    let profil = crate::atelier_compte::profil_au_lancement(&e, &dossier(id)?, reprise)?;
    if profil == "dossizy" { crate::atelier_compte::appliquer_profil(&mut c)?; }
    e["profil"] = json!(profil);

    let mut tour = json!({ "ms": ms as u64, "t": ms_iso, "sid": sid, "log": log, "reprise": reprise, "profil": profil, "fin": false });
    let resultat = c.spawn();
    let pid = match &resultat { Ok(enfant) => enfant.id() as u64, Err(_) => 0 };
    if let Err(x) = &resultat {
        tour["fin"] = json!(true);
        tour["erreur"] = json!(true);
        tour["resultat"] = json!(format!("Impossible de lancer l'IA ({}) : {x}", exe_claude().display()));
    }
    tour["pid"] = json!(pid);
    e["sid"] = json!(sid);
    if !reprise { e["sid_valide"] = json!(false); }
    if let Some(a) = e["tours"].as_array_mut() { a.push(tour); } else { e["tours"] = json!([tour]); }
    ecrire_json(&d.join("etat.json"), &e)?;
    let enfant = resultat.map_err(|x| format!("Impossible de lancer l'IA : {x}"))?;
    ecrire_json(&fichier_en_cours(id)?, &json!({ "id": id, "pid": pid, "ms": ms as u64 }))?;
    RUNNERS.lock().unwrap_or_else(|x| x.into_inner()).push((id.to_string(), enfant));
    Ok(id.to_string())
}

/// État de Claude pour un dossier : actif ou non, ce qu'il fait, historique des tours
#[tauri::command]
pub fn atelier_claude_etat(id: String) -> Result<Value, String> {
    let en_cours = actifs();
    let actif = en_cours.iter().any(|(i, _)| *i == id);
    let e = finaliser(&id, actif)?;
    let act = if actif {
        e["tours"].as_array().and_then(|a| a.last()).and_then(|t| t["log"].as_str())
            .and_then(|l| dossier_claude(&id).ok().map(|d| d.join(l))).and_then(|p| activite(&p))
    } else { None };
    Ok(json!({
        "actif": actif,
        // toutes les places sont prises par d'autres dossiers : celui-ci attend son tour
        "complet": !actif && en_cours.len() >= MAX_SIMULTANES,
        "activite": act,
        "tours": e["tours"],
        "claude": exe_claude().to_string_lossy(),
    }))
}

/// (Re)lance Claude sur un dossier (bouton « Relancer »)
#[tauri::command]
pub fn atelier_claude_lancer(id: String) -> Result<String, String> { lancer(&id) }

/// Arrête l'IA sur un dossier (tout l'arbre de processus : node du connecteur, scripts…)
#[tauri::command]
pub fn atelier_claude_arreter(id: String) -> Result<(), String> {
    if let Some((_, pid)) = actifs().into_iter().find(|(i, _)| *i == id) {
        let _ = commande(Path::new("taskkill")).args(["/PID", &pid.to_string(), "/T", "/F"]).output();
    }
    RUNNERS.lock().unwrap_or_else(|x| x.into_inner()).retain(|(i, _)| *i != id);
    if let Ok(f) = fichier_en_cours(&id) { let _ = fs::remove_file(f); }
    Ok(())
}

/// Questions de l'IA encore sans réponse (ni dans la session, ni dans une action de l'utilisateur pas encore lue)
pub(crate) fn questions_ouvertes(d: &Path, session: Option<&Value>) -> usize {
    let Some(qs) = session.and_then(|s| s["questions"].as_array()) else { return 0 };
    let repondues: Vec<String> = toutes_entrees(d, session).iter().filter(|x| x["type"] == "reponse")
        .filter_map(|x| x["question"].as_str().map(String::from)).collect();
    qs.iter().filter(|q| q["reponse"].is_null() && !q["id"].as_str().map(|i| repondues.iter().any(|r| r == i)).unwrap_or(false)).count()
}

/// Appelé régulièrement par l'interface : si Claude est libre, le lance sur le premier dossier qui l'attend
/// (dossier jamais lancé, ou action de l'utilisateur plus récente que le dernier tour). Une action déjà présente
/// au lancement du dernier tour ne relance pas : pas de boucle si Claude échoue (bouton « Relancer » à la place).
#[tauri::command]
pub fn atelier_claude_tic() -> Result<Value, String> {
    let mut occupes: Vec<String> = actifs().into_iter().map(|(i, _)| i).collect();
    let mut lances: Vec<String> = Vec::new();
    let mut erreur: Option<String> = None;
    let r = racine()?;
    let Ok(rd) = fs::read_dir(&r) else { return Ok(json!({ "occupe": null, "occupes": occupes, "lance": null })) };
    let mut ids: Vec<String> = rd.flatten().filter(|e| e.path().is_dir() && e.path().join("demande.json").exists())
        .map(|e| e.file_name().to_string_lossy().to_string()).collect();
    ids.sort();
    let maintenant = horodatage().1 as u64;
    for id in ids {
        if occupes.len() >= MAX_SIMULTANES { break; }
        if occupes.contains(&id) { continue; }
        if crate::atelier::archive(&dossier(&id)?) { continue; }   // dossier archivé : l'IA ne le reprend plus toute seule
        let e = lire_etat(&id);
        let tours = e["tours"].as_array().cloned().unwrap_or_default();
        let dernier = tours.last().and_then(|t| t["ms"].as_u64()).unwrap_or(0);
        let d = dossier(&id)?;
        let session = lire_json(&d.join("session.json"));
        let non_lues: Vec<u64> = toutes_entrees(&d, session.as_ref()).iter().filter(|x| x["lue"] != true && x["type"] != "retrait")
            .filter_map(|x| x["id"].as_str().and_then(|s| s.trim_start_matches('e').parse::<u64>().ok())).collect();
        let mut attend = tours.is_empty() || non_lues.iter().any(|&m| m > dernier);
        // l'IA a posé des questions : on lui laisse TOUTES les réponses avant de la relancer (sinon elle recommence pour rien).
        // Seules les réponses ne relancent pas tant qu'une question reste ouverte ; un message, une correction… relancent
        // (ex. « Commence maintenant avec les réponses déjà données »).
        if attend && !tours.is_empty() && questions_ouvertes(&d, session.as_ref()) > 0 {
            let nouvelles = toutes_entrees(&d, session.as_ref());
            let que_des_reponses = nouvelles.iter().filter(|x| x["lue"] != true)
                .filter(|x| x["id"].as_str().and_then(|s| s.trim_start_matches('e').parse::<u64>().ok()).map(|m| m > dernier).unwrap_or(false))
                .all(|x| x["type"] == "reponse");
            if que_des_reponses { attend = false; }
        }
        // l'utilisateur est peut-être en train d'enchaîner (plusieurs réponses, photos du brief) : on attend qu'il ait fini
        let cree = fs::metadata(d.join("demande.json")).and_then(|m| m.modified()).ok()
            .and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok()).map(|x| x.as_millis() as u64).unwrap_or(0);
        let derniere_action = non_lues.iter().copied().max().unwrap_or(0).max(if tours.is_empty() { cree } else { 0 });
        if attend && maintenant.saturating_sub(derniere_action) < ATTENTE_REGROUPEMENT_MS { continue; }
        if attend {
            match lancer(&id) {
                Ok(_) => { occupes.push(id.clone()); lances.push(id); }
                Err(x) => { erreur = Some(x); }
            }
        }
    }
    Ok(json!({ "occupe": occupes.first(), "occupes": occupes, "lance": lances.first(), "lances": lances, "erreur": erreur }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn libelles_et_uuid() {
        let u = uuid_v4();
        assert_eq!(u.len(), 36);
        assert_eq!(&u[14..15], "4");
        assert_ne!(u, uuid_v4());
        assert_eq!(libelle_outil("mcp__batizy__batizy_script", &json!({ "appli": "indesign" })), "Travaille dans InDesign");
        assert_eq!(libelle_outil("mcp__batizy__batizy_streetview_lieu", &json!({ "pano": "abc" })), "Avance dans la rue (Street View)");
        assert_eq!(libelle_outil("mcp__batizy__batizy_streetview_lieu", &json!({ "adresse": "1 rue X" })), "Cherche le chantier dans Street View");
        assert_eq!(libelle_outil("Read", &json!({ "file_path": "Y:\\A\\NOTE_FP.txt" })), "Lit NOTE_FP.txt");
        assert_eq!(libelle_outil("Bash", &json!({ "description": "Inspect folder reader script and client folder" })), "Lance une commande");
        assert_eq!(libelle_outil("Bash", &json!({ "description": "Lit le script de lecture du dossier" })), "Lit le script de lecture du dossier");
        assert_eq!(libelle_outil("PowerShell", &json!({ "description": "Exporte la planche en PNG" })), "Exporte la planche en PNG");
        assert!(depot().join("tools").join("batizy-mcp").join("server.mjs").exists());
    }

    /// Vrai lancement du CLI Claude (lent, réseau) : `cargo test --lib tour_reel -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn tour_reel() {
        let t = std::env::temp_dir().join("atelier_claude_reel");
        let _ = fs::remove_dir_all(&t);
        std::env::set_var("BATIZY_RACINE", &t);
        let id = crate::atelier::atelier_creer(serde_json::from_value(json!({ "chemin": "Y:/JORDAN/TEST/RIEN", "nom": "ESSAI LANCEUR",
            "etapes": ["analyse"], "consignes": "Test technique : appelle seulement batizy_ouvrir puis batizy_message avec le texte 'connecte', puis termine ton tour.", "par": "test" })).unwrap()).unwrap();
        assert!(atelier_claude_tic().unwrap()["lance"].is_null(), "regroupement : pas de lancement tout de suite");
        std::thread::sleep(std::time::Duration::from_millis(ATTENTE_REGROUPEMENT_MS + 500));
        let tic = atelier_claude_tic().unwrap();
        assert_eq!(tic["lance"], json!(id), "{tic}");
        assert!(atelier_claude_tic().unwrap()["lance"].is_null(), "déjà lancé : pas de second tour sur le même dossier");
        for _ in 0..180 { if actifs().is_empty() { break; } std::thread::sleep(std::time::Duration::from_secs(1)); }
        let e = atelier_claude_etat(id.clone()).unwrap();
        println!("{}", serde_json::to_string_pretty(&e["tours"]).unwrap());
        let log = fs::read_to_string(dossier(&id).unwrap().join("claude").join(e["tours"][0]["log"].as_str().unwrap())).unwrap();
        println!("init : {}", log.lines().find(|l| l.contains("\"subtype\":\"init\"")).map(|l| court(l, 400)).unwrap_or_default());
        assert_eq!(e["tours"][0]["fin"], true);
        // pas de relance en boucle : rien de nouveau depuis le tour
        assert!(atelier_claude_tic().unwrap()["lance"].is_null());
        // l'utilisateur agit : Claude reprend LA MÊME conversation
        crate::atelier::atelier_entree(id.clone(), serde_json::from_value(json!({ "type": "message",
            "texte": "Test technique : réponds-moi avec batizy_message en rappelant le mot que tu m'as envoyé au tour précédent, puis termine ton tour." })).unwrap()).unwrap();
        assert!(atelier_claude_tic().unwrap()["lance"].is_null(), "regroupement : on attend la fin des réponses");
        std::thread::sleep(std::time::Duration::from_millis(ATTENTE_REGROUPEMENT_MS + 500));
        assert_eq!(atelier_claude_tic().unwrap()["lance"], json!(id));
        for _ in 0..180 { if actifs().is_empty() { break; } std::thread::sleep(std::time::Duration::from_secs(1)); }
        let e = atelier_claude_etat(id.clone()).unwrap();
        println!("{}", serde_json::to_string_pretty(&e["tours"][1]).unwrap());
        assert_eq!(e["tours"][1]["reprise"], true);
        assert_eq!(e["tours"][1]["erreur"], false);
        let s = lire_json(&dossier(&id).unwrap().join("session.json")).unwrap();
        println!("journal : {}", s["journal"]);
    }

    #[test]
    fn bilan_d_un_tour() {
        let d = std::env::temp_dir().join("atelier_claude_test");
        let _ = fs::create_dir_all(&d);
        let log = d.join("t.jsonl");
        fs::write(&log, "{\"type\":\"system\",\"subtype\":\"init\"}\n{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"tool_use\",\"name\":\"mcp__batizy__batizy_lire_dossier\",\"input\":{}}]}}\n{\"type\":\"result\",\"subtype\":\"success\",\"is_error\":false,\"result\":\"Analyse faite\",\"total_cost_usd\":0.4}\n").unwrap();
        assert_eq!(activite(&log).unwrap(), "Lit le dossier client (mails, note FP, devis, photos)");
        let b = bilan(&log, &d.join("t.err"));
        assert_eq!(b["resultat"], "Analyse faite");
        assert_eq!(b["erreur"], false);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn resultat_vide_a_la_reprise_n_est_pas_la_fin() {
        // reprise : « result » vide (commande d'arrière-plan du tour précédent), puis l'IA travaille
        let reprise = "{\"type\":\"system\",\"subtype\":\"task_notification\"}
{\"type\":\"system\",\"subtype\":\"init\"}
{\"type\":\"result\",\"subtype\":\"success\",\"num_turns\":0}
{\"type\":\"system\",\"subtype\":\"init\"}
{\"type\":\"assistant\",\"message\":{\"content\":[]}}
{\"type\":\"user\",\"message\":{\"content\":[]}}
{\"type\":\"rate_limit_event\"}
";
        assert!(resultat_final(reprise).is_none());
        let fini = format!("{reprise}{{\"type\":\"assistant\",\"message\":{{\"content\":[]}}}}
{{\"type\":\"result\",\"result\":\"Fait\"}}
{{\"type\":\"rate_limit_event\"}}
");
        assert_eq!(resultat_final(&fini).unwrap()["result"], "Fait");
    }
}
