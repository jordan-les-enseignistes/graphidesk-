//! BATizy Atelier : temps de travail RÉEL de Claude par étape (hors temps de réponse de l'utilisateur) et statistiques.
//!
//! Mesure d'un tour (faite une fois, en fin de tour, rangée dans `claude\etat.json` sous `mesure`) :
//!   - chaque événement du flux de Claude est horodaté : le temps entre deux événements est compté à l'étape « courante » ;
//!   - l'étape courante change à chaque appel d'outil BATizy qui porte un champ `etape` (batizy_etape, batizy_question…) ;
//!   - au début du tour, c'est l'étape de la dernière action de l'utilisateur (sinon celle où le tour précédent s'est arrêté) ;
//!   - un tour déclenché par une CORRECTION d'une étape range le temps de cette étape en « corrections » ;
//!   - coût réel du tour = `model_usage_since_last_result[*].costUSD` (`total_cost_usd` est cumulé sur la conversation).
use crate::atelier::{dossier, lire_json, racine, toutes_entrees};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::Path;

/// Étapes de l'Atelier dans l'ordre d'affichage
/// « bat_v2 » → « bat » : le temps d'une nouvelle version compte pour son livrable
fn base_etape(e: &str) -> &str {
    match e.rfind("_v") { Some(i) if i > 0 && e[i + 2..].chars().all(|c| c.is_ascii_digit()) && e.len() > i + 2 => &e[..i], _ => e }
}

pub(crate) const ETAPES: [&str; 13] = ["analyse", "maquette", "mise_en_situation", "bat", "vt", "provisoire", "bat_definitif", "mairie", "rangement", "mails", "fab", "sous_traitance", "refab"];

/// « 2026-11-25T11:30:27.346Z » → millisecondes depuis 1970 (UTC)
pub(crate) fn ms_iso(s: &str) -> Option<u64> {
    let b = s.as_bytes();
    if b.len() < 19 { return None; }
    let n = |a: usize, l: usize| s.get(a..a + l)?.parse::<i64>().ok();
    let (an, mo, j, h, mi, se) = (n(0, 4)?, n(5, 2)?, n(8, 2)?, n(11, 2)?, n(14, 2)?, n(17, 2)?);
    let mut ms = 0i64;
    if b.get(19) == Some(&b'.') {
        let f: String = s[20..].chars().take_while(|c| c.is_ascii_digit()).collect();
        if !f.is_empty() { ms = format!("{:0<3}", &f[..f.len().min(3)]).parse().ok()?; }
    }
    // jours depuis 1970 (algorithme « days from civil »)
    let (y, m) = if mo <= 2 { (an - 1, mo + 9) } else { (an, mo - 3) };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * m + 2) / 5 + j - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let jours = era * 146_097 + doe - 719_468;
    u64::try_from(((jours * 24 + h) * 60 + mi) * 60_000 + se * 1000 + ms).ok()
}

/// Attentes d'Adobe d'un dossier (Illustrator / InDesign / Photoshop pris par un autre dossier) : [(début, fin)] en ms,
/// écrites par le connecteur dans `claude\attente_adobe.jsonl`
pub(crate) fn attentes_adobe(dossier_claude: &Path) -> Vec<(u64, u64)> {
    fs::read_to_string(dossier_claude.join("attente_adobe.jsonl")).unwrap_or_default().lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .filter_map(|v| Some((v["debut"].as_u64()?, v["fin"].as_u64()?))).collect()
}

/// Part d'un intervalle [a, b] passée à attendre Adobe
fn chevauchement(a: u64, b: u64, attentes: &[(u64, u64)]) -> u64 {
    attentes.iter().map(|&(d, f)| b.min(f).saturating_sub(a.max(d))).sum::<u64>().min(b - a)
}

/// Mesure un tour terminé. `depart` = étape au lancement, `corrigees` = étapes dont une correction a déclenché le tour,
/// `attentes` = attentes d'Adobe (retirées du temps de travail : elles dépendent des autres dossiers, pas de celui-ci).
pub(crate) fn mesurer(log: &Path, debut_ms: u64, depart: &str, corrigees: &[String], attentes: &[(u64, u64)]) -> Value {
    let mut etapes: BTreeMap<String, u64> = BTreeMap::new();
    let mut attente = 0u64;
    let mut courante = depart.to_string();
    let (mut precedent, mut fin, mut cout) = (debut_ms, debut_ms, 0.0f64);
    if let Ok(f) = fs::File::open(log) {
        for ligne in BufReader::new(f).lines().map_while(Result::ok) {
            // les lignes d'images (base64) sont longues : on ne décode que ce qui peut servir
            if !ligne.contains("\"timestamp\"") && !ligne.contains("\"result\"") { continue; }
            let Ok(v) = serde_json::from_str::<Value>(&ligne) else { continue };
            if v["type"] == "result" {
                if let Some(u) = v["model_usage_since_last_result"].as_object() {
                    cout += u.values().filter_map(|m| m["costUSD"].as_f64()).sum::<f64>();
                }
            }
            let Some(t) = v["timestamp"].as_str().and_then(ms_iso) else { continue };
            if t >= precedent {
                let pause = chevauchement(precedent, t, attentes);
                attente += pause;
                *etapes.entry(courante.clone()).or_default() += t - precedent - pause;
                precedent = t;
                fin = t;
            }
            if v["type"] == "assistant" {
                for c in v["message"]["content"].as_array().into_iter().flatten() {
                    if c["type"] == "tool_use" && c["name"].as_str().unwrap_or("").contains("batizy") {
                        if let Some(e) = c["input"]["etape"].as_str().map(base_etape).filter(|e| ETAPES.contains(e)) { courante = e.to_string(); }
                    }
                }
            }
        }
    }
    etapes.retain(|_, ms| *ms > 0);
    let corrections: Map<String, Value> = etapes.iter().filter(|(k, _)| corrigees.contains(k)).map(|(k, v)| (k.clone(), json!(v))).collect();
    json!({ "duree_ms": (fin - debut_ms).saturating_sub(attente), "attente_adobe_ms": attente, "cout": (cout * 10_000.0).round() / 10_000.0, "etapes": etapes, "corrections": corrections, "etape_fin": courante })
}

/// Ce qui a déclenché chaque tour : étape de la dernière action et étapes corrigées depuis le tour précédent
pub(crate) fn declencheurs(entrees: &[Value], depuis_ms: u64, jusqu_ms: u64) -> (Option<String>, Vec<String>) {
    let mut derniere: Option<(u64, String)> = None;
    let mut corrigees = Vec::new();
    for e in entrees {
        let Some(ms) = e["id"].as_str().and_then(|s| s.trim_start_matches('e').parse::<u64>().ok()) else { continue };
        if ms > jusqu_ms { continue; }
        let Some(et) = e["etape"].as_str().map(base_etape).filter(|x| ETAPES.contains(x)) else { continue };
        if derniere.as_ref().map(|(m, _)| ms >= *m).unwrap_or(true) { derniere = Some((ms, et.to_string())); }
        if ms > depuis_ms && e["type"] == "correction" && !corrigees.iter().any(|c| c == et) { corrigees.push(et.to_string()); }
    }
    (derniere.map(|(_, e)| e), corrigees)
}

fn mediane(v: &mut [u64]) -> u64 {
    if v.is_empty() { return 0; }
    v.sort_unstable();
    let n = v.len();
    if n % 2 == 1 { v[n / 2] } else { (v[n / 2 - 1] + v[n / 2]) / 2 }
}

/// Temps de Claude sur un dossier, étape par étape
pub(crate) fn temps_dossier(id: &str) -> Result<Value, String> {
    let actif = crate::atelier_claude::occupe_par(id);
    let e = crate::atelier_claude::finaliser(id, actif)?;
    let d = dossier(id)?;
    let session = lire_json(&d.join("session.json"));
    let demande = lire_json(&d.join("demande.json")).unwrap_or(Value::Null);
    let entrees = toutes_entrees(&d, session.as_ref());
    let mut prod: BTreeMap<String, u64> = BTreeMap::new();
    let mut corr: BTreeMap<String, u64> = BTreeMap::new();
    let mut cout_et: BTreeMap<String, f64> = BTreeMap::new();
    let (mut total, mut cout, mut tours, mut attente) = (0u64, 0.0f64, 0u64, 0u64);
    for t in e["tours"].as_array().into_iter().flatten() {
        let m = &t["mesure"];
        if m.is_null() { continue; }
        tours += 1;
        total += m["duree_ms"].as_u64().unwrap_or(0);
        attente += m["attente_adobe_ms"].as_u64().unwrap_or(0);
        let c = m["cout"].as_f64().unwrap_or(0.0);
        cout += c;
        let duree = m["duree_ms"].as_u64().unwrap_or(0).max(1) as f64;
        for (k, v) in m["etapes"].as_object().into_iter().flatten() {
            let ms = v.as_u64().unwrap_or(0);
            let en_corr = m["corrections"][k].as_u64().unwrap_or(0);
            *corr.entry(k.clone()).or_default() += en_corr;
            *prod.entry(k.clone()).or_default() += ms.saturating_sub(en_corr);
            *cout_et.entry(k.clone()).or_default() += c * ms as f64 / duree;
        }
    }
    let statut = |k: &str| session.as_ref().and_then(|s| s["etapes"].as_array()?.iter().find(|x| x["id"] == k).map(|x| if x["active"] == false { "ignoree".to_string() } else { x["statut"].as_str().unwrap_or("").to_string() })).unwrap_or_default();
    let etapes: Vec<Value> = ETAPES.iter().filter(|k| prod.contains_key(**k) || corr.contains_key(**k)).map(|k| {
        let (p, c) = (prod.get(*k).copied().unwrap_or(0), corr.get(*k).copied().unwrap_or(0));
        let ar = entrees.iter().filter(|x| x["type"] == "correction" && x["etape"] == *k).count();
        json!({ "id": k, "statut": statut(k), "production_ms": p, "corrections_ms": c, "total_ms": p + c, "allers_retours": ar,
                "cout": (cout_et.get(*k).copied().unwrap_or(0.0) * 100.0).round() / 100.0 })
    }).collect();
    let actives: Vec<String> = session.as_ref().and_then(|s| s["etapes"].as_array().cloned()).unwrap_or_default().iter()
        .filter(|x| x["active"] == true).map(|x| x["statut"].as_str().unwrap_or("").to_string()).collect();
    let termine = !actives.is_empty() && actives.iter().all(|s| s == "valide");
    Ok(json!({ "id": id, "nom": demande["dossier"]["nom"], "cree": demande["cree"], "etapes": etapes, "total_ms": total, "attente_adobe_ms": attente,
               "cout": (cout * 100.0).round() / 100.0, "tours": tours, "en_cours": actif, "termine": termine,
               // pour les filtres des statistiques : qui a créé le dossier, gabarit de BAT, rangé dans « Archivés »
               "par": demande["par"], "modeles": demande["modeles"], "archive": crate::atelier::archive(&d) }))
}

/// Temps de Claude sur un dossier (colonne Livrables)
#[tauri::command]
pub fn atelier_temps(id: String) -> Result<Value, String> { temps_dossier(&id) }

/// Statistiques sur tous les dossiers : par étape (étapes VALIDÉES seulement, pour ne pas compter un travail en cours)
/// et par dossier (dossiers terminés)
#[tauri::command]
pub fn atelier_statistiques() -> Result<Value, String> {
    let r = racine()?;
    let mut ids: Vec<String> = fs::read_dir(&r).map(|rd| rd.flatten().filter(|e| e.path().join("demande.json").exists())
        .map(|e| e.file_name().to_string_lossy().to_string()).collect()).unwrap_or_default();
    ids.sort();
    let dossiers: Vec<Value> = ids.iter().filter_map(|id| temps_dossier(id).ok()).filter(|d| d["tours"].as_u64().unwrap_or(0) > 0).collect();
    let resume = |mut v: Vec<u64>| {
        let n = v.len() as u64;
        let somme: u64 = v.iter().sum();
        json!({ "n": n, "moyenne_ms": if n > 0 { somme / n } else { 0 }, "mediane_ms": mediane(&mut v),
                "min_ms": v.iter().min().copied().unwrap_or(0), "max_ms": v.iter().max().copied().unwrap_or(0) })
    };
    let par_etape: Vec<Value> = ETAPES.iter().filter_map(|k| {
        let lignes: Vec<&Value> = dossiers.iter().flat_map(|d| d["etapes"].as_array().into_iter().flatten())
            .filter(|x| x["id"] == *k && x["statut"] == "valide").collect();
        if lignes.is_empty() { return None; }
        let n = lignes.len() as f64;
        let moy = |c: &str| lignes.iter().map(|x| x[c].as_f64().unwrap_or(0.0)).sum::<f64>() / n;
        let mut r = resume(lignes.iter().map(|x| x["total_ms"].as_u64().unwrap_or(0)).collect());
        r["id"] = json!(k);
        r["production_moyenne_ms"] = json!(moy("production_ms").round() as u64);
        r["corrections_moyenne_ms"] = json!(moy("corrections_ms").round() as u64);
        r["allers_retours_moyen"] = json!((moy("allers_retours") * 10.0).round() / 10.0);
        r["cout_moyen"] = json!((moy("cout") * 100.0).round() / 100.0);
        Some(r)
    }).collect();
    let termines: Vec<u64> = dossiers.iter().filter(|d| d["termine"] == true).map(|d| d["total_ms"].as_u64().unwrap_or(0)).collect();
    Ok(json!({ "dossiers": dossiers, "par_etape": par_etape, "par_dossier": resume(termines) }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_iso() {
        assert_eq!(ms_iso("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(ms_iso("2026-11-25T11:30:27.346Z"), Some(1_795_606_227_346));
        assert_eq!(ms_iso("2026-11-24T15:53:42.38Z"), Some(1_795_535_622_380));
        assert_eq!(ms_iso("n'importe quoi"), None);
    }

    #[test]
    fn mesure_d_un_tour() {
        let d = std::env::temp_dir().join("atelier_temps_test");
        let _ = fs::create_dir_all(&d);
        let log = d.join("t.jsonl");
        let debut = ms_iso("2026-11-25T10:00:00Z").unwrap();
        // 1 min sur le BAT (tour déclenché par une correction du BAT), puis passage au VT : 2 min ; coût réel 0,79 $
        fs::write(&log, [
            r#"{"type":"system","subtype":"init"}"#,
            r#"{"type":"assistant","timestamp":"2026-11-25T10:01:00Z","message":{"content":[{"type":"tool_use","name":"mcp__batizy__batizy_etape","input":{"etape":"vt","statut":"en_cours"}}]}}"#,
            r#"{"type":"user","timestamp":"2026-11-25T10:03:00Z","message":{"content":[]}}"#,
            r#"{"type":"result","subtype":"success","total_cost_usd":21.4,"model_usage_since_last_result":{"claude-opus-5-5":{"costUSD":0.79}}}"#,
        ].join("\n")).unwrap();
        let m = mesurer(&log, debut, "bat", &["bat".to_string()], &[]);
        assert_eq!(m["duree_ms"], 180_000);
        assert_eq!(m["etapes"]["bat"], 60_000);
        assert_eq!(m["etapes"]["vt"], 120_000);
        assert_eq!(m["corrections"]["bat"], 60_000);
        assert!(m["corrections"]["vt"].is_null());
        assert_eq!(m["cout"], 0.79);
        assert_eq!(m["etape_fin"], "vt");
        // 30 s d'attente d'Adobe pendant le VT : retirées du temps de travail
        let m2 = mesurer(&log, debut, "bat", &[], &[(debut + 70_000, debut + 100_000)]);
        assert_eq!(m2["etapes"]["vt"], 90_000);
        assert_eq!(m2["attente_adobe_ms"], 30_000);
        assert_eq!(m2["duree_ms"], 150_000);
        let entrees = vec![
            json!({ "id": "e100", "type": "validation", "etape": "maquette" }),
            json!({ "id": "e200", "type": "correction", "etape": "bat" }),
            json!({ "id": "e300", "type": "message", "etape": null }),
            json!({ "id": "e900", "type": "correction", "etape": "vt" }),
        ];
        assert_eq!(declencheurs(&entrees, 150, 400), (Some("bat".to_string()), vec!["bat".to_string()]));
        assert_eq!(declencheurs(&entrees, 250, 400), (Some("bat".to_string()), vec![]));
        let _ = fs::remove_dir_all(&d);
    }
}

/// Sur une COPIE de vrais dossiers : `BATIZY_COPIE=<dossier> cargo test --lib statistiques_copie -- --ignored --nocapture`
#[cfg(test)]
#[test]
#[ignore]
fn statistiques_copie() {
    let c = std::env::var("BATIZY_COPIE").expect("BATIZY_COPIE");
    std::env::set_var("BATIZY_RACINE", &c);
    println!("{}", serde_json::to_string_pretty(&atelier_statistiques().unwrap()).unwrap());
}
