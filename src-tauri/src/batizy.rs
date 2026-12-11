//! BATizy — lancement de la mise en page InDesign (bêta).
//!
//! Le plan du BAT (donnees.js) est confié au SUPERVISEUR PowerShell (assets/batizy) : génération par étapes
//! courtes enregistrées une à une, sentinelle qui ferme InDesign s'il plante ou se bloque, relance de l'étape,
//! récupération d'InDesign mise de côté, mode dégradé. Voir tasks/todo.md « architecture anti-plantage ».
//! Ici on ne fait que le lancer SANS l'attendre et lire ce qu'il écrit (journal + compte rendu).

use std::fs;
use std::path::PathBuf;
use std::process::{Child, Stdio};
use std::sync::Mutex;
use tauri::Manager;

static GENERATION: Mutex<Option<Child>> = Mutex::new(None);

fn temp(nom: &str) -> PathBuf {
    std::env::temp_dir().join(nom)
}

#[cfg(windows)]
fn commande_cachee(programme: &str) -> std::process::Command {
    use std::os::windows::process::CommandExt;
    let mut c = std::process::Command::new(programme);
    c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    c
}

#[cfg(not(windows))]
fn commande_cachee(programme: &str) -> std::process::Command {
    std::process::Command::new(programme)
}

/// Lance la génération (rend la main tout de suite). `donnees` = contenu de donnees.js (variable D).
#[tauri::command]
pub fn batizy_generer(app: tauri::AppHandle, donnees: String, sortie: String, nb_pages: u32, anciens: Option<Vec<String>>) -> Result<(), String> {
    let mut garde = GENERATION.lock().map_err(|_| "verrou BATizy".to_string())?;
    if let Some(enfant) = garde.as_mut() {
        if enfant.try_wait().map_err(|e| e.to_string())?.is_none() {
            return Err("Une génération BATizy est déjà en cours sur ce poste.".into());
        }
    }
    // chemin « \\?\C:\… » rendu par Tauri : PowerShell n'en tire pas le dossier du script → préfixe retiré
    let ressources = app.path().resource_dir().map_err(|e| e.to_string())?;
    let ressources = PathBuf::from(ressources.to_string_lossy().trim_start_matches(r"\\?\").to_string());
    let assets = ressources.join("assets").join("batizy");
    let superviseur = assets.join("superviseur.ps1");
    if !superviseur.exists() {
        return Err(format!("Moteur BATizy introuvable : {}", superviseur.display()));
    }
    let fichier_donnees = temp("batizy_donnees.js");
    fs::write(&fichier_donnees, donnees).map_err(|e| format!("Plan impossible à écrire : {}", e))?;
    let log = temp("batizy_superviseur.log");
    let _ = fs::remove_file(&log);
    let _ = fs::remove_file(temp("batizy_journal.txt"));
    let sortie_log = fs::File::create(&log).map_err(|e| e.to_string())?;
    let erreurs_log = sortie_log.try_clone().map_err(|e| e.to_string())?;
    let enfant = commande_cachee("powershell")
        .args([
            "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
            &superviseur.to_string_lossy(),
            "-Donnees", &fichier_donnees.to_string_lossy(),
            "-Moteur", &assets.join("moteur.jsx").to_string_lossy(),
            "-Sortie", &sortie,
            "-NbPages", &nb_pages.to_string(),
            "-Anciens", &anciens.unwrap_or_default().join("|"),
        ])
        .stdout(Stdio::from(sortie_log))
        .stderr(Stdio::from(erreurs_log))
        .spawn()
        .map_err(|e| format!("PowerShell indisponible : {}", e))?;
    *garde = Some(enfant);
    Ok(())
}

#[derive(serde::Serialize)]
pub struct SuiviBatizy {
    /// compte rendu du superviseur (une ligne par étape, relances, TERMINÉ / ARRÊT)
    compte_rendu: String,
    /// dernières lignes du journal d'InDesign (étape en cours)
    journal: String,
    fini: bool,
    code: Option<i32>,
}

#[tauri::command]
pub fn batizy_suivi() -> Result<SuiviBatizy, String> {
    let mut garde = GENERATION.lock().map_err(|_| "verrou BATizy".to_string())?;
    let (fini, code) = match garde.as_mut() {
        Some(enfant) => match enfant.try_wait().map_err(|e| e.to_string())? {
            Some(statut) => (true, statut.code()),
            None => (false, None),
        },
        None => (true, None),
    };
    let lire = |p: PathBuf| -> String {
        fs::read(&p).map(|o| String::from_utf8_lossy(&o).to_string()).unwrap_or_default()
    };
    let journal = lire(temp("batizy_journal.txt"));
    let fin_journal: Vec<&str> = journal.lines().rev().take(12).collect();
    Ok(SuiviBatizy {
        compte_rendu: lire(temp("batizy_superviseur.log")),
        journal: fin_journal.into_iter().rev().collect::<Vec<_>>().join("\n"),
        fini,
        code,
    })
}

/// Premier nom de fichier LIBRE : on n'écrase JAMAIS un BAT existant (« X.indd » pris → « X_2.indd », « X_3.indd »…)
#[tauri::command]
pub fn batizy_nom_libre(chemin: String) -> String {
    let p = PathBuf::from(&chemin);
    if !p.exists() {
        return chemin;
    }
    let dossier = p.parent().map(|d| d.to_path_buf()).unwrap_or_default();
    let base = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let ext = p.extension().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "indd".into());
    for n in 2..1000 {
        let c = dossier.join(format!("{}_{}.{}", base, n, ext));
        if !c.exists() {
            return c.to_string_lossy().to_string();
        }
    }
    chemin
}

/* ------------------------------------------------------------------ aperçu des PSD (même très lourds) */

#[derive(serde::Serialize)]
pub struct ApercuPsd {
    largeur: u32,
    hauteur: u32,
    /// pixels RVB (3 octets), en base64
    rvb: String,
}

/// Image FUSIONNÉE d'un PSD/PSB (enregistrée par Photoshop à la fin du fichier, « compatibilité maximale »),
/// réduite à `cote_max` px. On ne lit QUE les lignes gardées (table des longueurs RLE) : un PSD de 1 Go se lit
/// en quelques Mo. Modes RVB, CMJN, niveaux de gris en 8 bits, données brutes ou RLE.
#[tauri::command]
pub fn batizy_apercu_psd(dossier: String, relatif: String, cote_max: u32) -> Result<ApercuPsd, String> {
    use base64::Engine;
    use std::io::{Read, Seek, SeekFrom};
    if relatif.split(['/', '\\']).any(|p| p == "..") {
        return Err("Chemin refusé".into());
    }
    let chemin = PathBuf::from(&dossier).join(relatif.replace('/', "\\"));
    let mut f = fs::File::open(&chemin).map_err(|e| format!("PSD introuvable : {}", e))?;
    let mut tete = [0u8; 26];
    f.read_exact(&mut tete).map_err(|e| e.to_string())?;
    if &tete[0..4] != b"8BPS" {
        return Err("Ce n'est pas un fichier Photoshop".into());
    }
    let u16b = |b: &[u8]| u16::from_be_bytes([b[0], b[1]]);
    let u32b = |b: &[u8]| u32::from_be_bytes([b[0], b[1], b[2], b[3]]);
    let psb = u16b(&tete[4..6]) == 2;
    let canaux = u16b(&tete[12..14]) as usize;
    let h = u32b(&tete[14..18]) as usize;
    let w = u32b(&tete[18..22]) as usize;
    let profondeur = u16b(&tete[22..24]);
    let mode = u16b(&tete[24..26]);
    if profondeur != 8 {
        return Err(format!("PSD en {} bits : aperçu indisponible (8 bits seulement)", profondeur));
    }
    let lire_u32 = |f: &mut fs::File| -> Result<u64, String> {
        let mut b = [0u8; 4];
        f.read_exact(&mut b).map_err(|e| e.to_string())?;
        Ok(u32::from_be_bytes(b) as u64)
    };
    // données de couleur, ressources, calques et masques : sautés
    let l = lire_u32(&mut f)?;
    f.seek(SeekFrom::Current(l as i64)).map_err(|e| e.to_string())?;
    let l = lire_u32(&mut f)?;
    f.seek(SeekFrom::Current(l as i64)).map_err(|e| e.to_string())?;
    let l = if psb {
        let mut b = [0u8; 8];
        f.read_exact(&mut b).map_err(|e| e.to_string())?;
        u64::from_be_bytes(b)
    } else {
        lire_u32(&mut f)?
    };
    f.seek(SeekFrom::Current(l as i64)).map_err(|e| e.to_string())?;
    let mut c = [0u8; 2];
    f.read_exact(&mut c).map_err(|e| e.to_string())?;
    let compression = u16::from_be_bytes(c);
    let debut_donnees = f.stream_position().map_err(|e| e.to_string())?;
    // l'image fusionnée est à la fin du fichier : lue d'UN SEUL bloc (une lecture par ligne sur le serveur = un aller-retour
    // réseau par ligne, 44 s pour un PSD de 97 Mo) ; au-delà de 700 Mo, lecture ligne à ligne
    let total = f.metadata().map_err(|e| e.to_string())?.len();
    let bloc: Option<Vec<u8>> = if total - debut_donnees <= 700 * 1024 * 1024 {
        let mut v = Vec::with_capacity((total - debut_donnees) as usize);
        f.read_to_end(&mut v).map_err(|e| e.to_string())?;
        Some(v)
    } else {
        None
    };
    let lire_a = |f: &mut fs::File, pos: u64, buf: &mut [u8]| -> Result<(), String> {
        if let Some(b) = &bloc {
            let d = (pos - debut_donnees) as usize;
            if d + buf.len() > b.len() { return Err("PSD tronqué".into()); }
            buf.copy_from_slice(&b[d..d + buf.len()]);
            Ok(())
        } else {
            f.seek(SeekFrom::Start(pos)).map_err(|e| e.to_string())?;
            f.read_exact(buf).map_err(|e| e.to_string())
        }
    };

    let utiles = match mode { 3 => 3, 4 => 4, 1 | 8 => 1, _ => return Err(format!("Mode de couleur PSD {} non géré", mode)) };
    if canaux < utiles {
        return Err("PSD incomplet".into());
    }
    let k = (cote_max as f64 / w.max(h) as f64).min(1.0);
    let (lw, lh) = (((w as f64) * k).round().max(1.0) as usize, ((h as f64) * k).round().max(1.0) as usize);
    let lignes: Vec<usize> = (0..lh).map(|y| ((y as f64 + 0.5) / k) as usize).map(|y| y.min(h - 1)).collect();
    let colonnes: Vec<usize> = (0..lw).map(|x| ((x as f64 + 0.5) / k) as usize).map(|x| x.min(w - 1)).collect();

    // plans[c][y][x] des lignes gardées
    let mut plans: Vec<Vec<u8>> = vec![vec![0u8; lw * lh]; utiles];
    let mut ligne = vec![0u8; w];
    match compression {
        0 => {
            for (ci, plan) in plans.iter_mut().enumerate() {
                for (yi, &y) in lignes.iter().enumerate() {
                    let pos = debut_donnees + ((ci * h + y) * w) as u64;
                    lire_a(&mut f, pos, &mut ligne)?;
                    for (xi, &x) in colonnes.iter().enumerate() { plan[yi * lw + xi] = ligne[x]; }
                }
            }
        }
        1 => {
            // table des longueurs (canaux × hauteur), puis les lignes compressées les unes après les autres
            let taille = if psb { 4 } else { 2 };
            let mut table = vec![0u8; canaux * h * taille];
            lire_a(&mut f, debut_donnees, &mut table)?;
            let longueur = |i: usize| -> u64 {
                if psb { u32b(&table[i * 4..i * 4 + 4]) as u64 } else { u16b(&table[i * 2..i * 2 + 2]) as u64 }
            };
            let mut offsets = Vec::with_capacity(canaux * h);
            let mut o = debut_donnees + table.len() as u64;
            for i in 0..canaux * h { offsets.push(o); o += longueur(i); }
            let mut brut = Vec::new();
            for (ci, plan) in plans.iter_mut().enumerate() {
                for (yi, &y) in lignes.iter().enumerate() {
                    let i = ci * h + y;
                    brut.resize(longueur(i) as usize, 0);
                    lire_a(&mut f, offsets[i], &mut brut)?;
                    // PackBits
                    let (mut p, mut x) = (0usize, 0usize);
                    while p < brut.len() && x < w {
                        let n = brut[p] as i8;
                        p += 1;
                        if n >= 0 {
                            let cnt = n as usize + 1;
                            for j in 0..cnt { if x + j < w && p + j < brut.len() { ligne[x + j] = brut[p + j]; } }
                            x += cnt; p += cnt;
                        } else if n != -128 {
                            let cnt = (1 - n as isize) as usize;
                            let v = if p < brut.len() { brut[p] } else { 0 };
                            for j in 0..cnt { if x + j < w { ligne[x + j] = v; } }
                            x += cnt; p += 1;
                        }
                    }
                    for (xi, &xx) in colonnes.iter().enumerate() { plan[yi * lw + xi] = ligne[xx]; }
                }
            }
        }
        _ => return Err("PSD compressé en ZIP : aperçu indisponible".into()),
    }

    let mut rvb = vec![0u8; lw * lh * 3];
    for i in 0..lw * lh {
        let (r, g, b) = match utiles {
            3 => (plans[0][i], plans[1][i], plans[2][i]),
            // CMJN de Photoshop : valeurs inversées (255 = pas d'encre)
            4 => {
                let kk = plans[3][i] as u32;
                ((plans[0][i] as u32 * kk / 255) as u8, (plans[1][i] as u32 * kk / 255) as u8, (plans[2][i] as u32 * kk / 255) as u8)
            }
            _ => (plans[0][i], plans[0][i], plans[0][i]),
        };
        rvb[i * 3] = r; rvb[i * 3 + 1] = g; rvb[i * 3 + 2] = b;
    }
    Ok(ApercuPsd { largeur: lw as u32, hauteur: lh as u32, rvb: base64::engine::general_purpose::STANDARD.encode(&rvb) })
}

/* ------------------------------------------------------------------ aperçus des pages (vignettes) */

fn dossier_apercu(id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("identifiant refusé".into());
    }
    let base = std::env::var("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir());
    Ok(base.join("GraphiDesk").join("batizy").join(id))
}

/// Dossier où InDesign exporte les aperçus JPEG du BAT (créé au besoin), à passer au moteur
#[tauri::command]
pub fn batizy_dossier_apercu(id: String) -> Result<String, String> {
    let d = dossier_apercu(&id)?;
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d.to_string_lossy().replace('\\', "/"))
}

/// Aperçus des pages, dans l'ordre (page.jpg, page2.jpg… : numérotation d'InDesign), en base64
#[tauri::command]
pub fn batizy_apercus(id: String) -> Result<Vec<String>, String> {
    use base64::Engine;
    let d = dossier_apercu(&id)?;
    let mut f: Vec<(u32, PathBuf)> = match fs::read_dir(&d) {
        Ok(it) => it.filter_map(|e| e.ok()).map(|e| e.path())
            .filter(|p| p.extension().map(|x| x.eq_ignore_ascii_case("jpg")).unwrap_or(false))
            .map(|p| {
                let n: String = p.file_stem().map(|s| s.to_string_lossy().chars().filter(|c| c.is_ascii_digit()).collect()).unwrap_or_default();
                (n.parse().unwrap_or(1), p)
            }).collect(),
        Err(_) => return Ok(vec![]),
    };
    f.sort_by_key(|(n, _)| *n);
    Ok(f.into_iter().filter_map(|(_, p)| fs::read(p).ok()).map(|o| base64::engine::general_purpose::STANDARD.encode(o)).collect())
}

fn copier_arbre(src: &std::path::Path, dst: &std::path::Path) -> std::io::Result<()> {
    if src.is_dir() {
        fs::create_dir_all(dst)?;
        for e in fs::read_dir(src)? {
            let e = e?;
            copier_arbre(&e.path(), &dst.join(e.file_name()))?;
        }
        Ok(())
    } else {
        fs::copy(src, dst).map(|_| ())
    }
}

/// « Prochain BAT » : nouvelles pièces (fichiers ou dossiers). Celles qui sont déjà dans le dossier client sont juste citées ;
/// les autres y sont COPIÉES dans « RETOUR CLIENT Vn » (jamais d'écrasement : nom libre). Rend les chemins relatifs au dossier.
#[tauri::command]
pub fn batizy_joindre(dossier: String, version: u32, chemins: Vec<String>) -> Result<Vec<String>, String> {
    let racine = PathBuf::from(&dossier);
    let norm = |p: &std::path::Path| p.to_string_lossy().replace('/', "\\").trim_end_matches('\\').to_lowercase();
    let base = norm(&racine);
    let rel = |p: &std::path::Path| -> String {
        let s = p.to_string_lossy().replace('/', "\\");
        s.get(base.len() + 1..).unwrap_or(&s).replace('\\', "/")
    };
    let cible = racine.join(format!("RETOUR CLIENT V{}", version));
    let mut sortie = Vec::new();
    for c in chemins {
        let src = PathBuf::from(&c);
        if !src.exists() {
            return Err(format!("introuvable : {c}"));
        }
        if norm(&src).starts_with(&(base.clone() + "\\")) {
            sortie.push(rel(&src));
            continue;
        }
        fs::create_dir_all(&cible).map_err(|e| e.to_string())?;
        let nom = src.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "piece".into());
        let mut dst = cible.join(&nom);
        let mut n = 2;
        while dst.exists() {
            let p = PathBuf::from(&nom);
            let stem = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
            dst = cible.join(match p.extension() {
                Some(x) => format!("{}_{}.{}", stem, n, x.to_string_lossy()),
                None => format!("{}_{}", stem, n),
            });
            n += 1;
        }
        copier_arbre(&src, &dst).map_err(|e| format!("copie impossible ({c}) : {e}"))?;
        sortie.push(rel(&dst));
    }
    Ok(sortie)
}

/// Range un fichier dans le sous-dossier « ANCIEN BAT » (jamais supprimé, jamais écrasé : horodaté si le nom y est pris).
fn ranger_ancien(f: &std::path::Path) -> Result<(), String> {
    let dos = f.parent().unwrap_or(std::path::Path::new(".")).join("ANCIEN BAT");
    fs::create_dir_all(&dos).map_err(|e| e.to_string())?;
    let mut dest = dos.join(f.file_name().unwrap_or_default());
    if dest.exists() {
        let base = f.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let ext = f.extension().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        dest = dos.join(format!("{}_{}.{}", base, std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0), ext));
    }
    fs::rename(f, &dest).map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
pub struct PdfBat {
    chemin: String,
    octets: u64,
}

/// « Générer le PDF client » : exporte le BAT en PDF à côté du .indd, avec les réglages PDF d'InDesign (HD).
/// L'ancien PDF du même BAT est rangé dans « ANCIEN BAT » (s'il est ouvert ailleurs : nom libre « _2 »).
/// `reduire` = chemin d'un PDF HD qu'on vient de créer et qui dépasse 20 Mo : remplacé par une version allégée (150 ppp).
/// Refusé pendant une génération (InDesign est occupé).
#[tauri::command]
pub async fn batizy_pdf(app: tauri::AppHandle, indd: String, reduire: Option<String>) -> Result<PdfBat, String> {
    if let Ok(mut garde) = GENERATION.lock() {
        if let Some(enfant) = garde.as_mut() {
            if matches!(enfant.try_wait(), Ok(None)) {
                return Err("Une mise en page BATizy est en cours : attends qu'elle soit finie.".into());
            }
        }
    }
    let ressources = app.path().resource_dir().map_err(|e| e.to_string())?;
    let ressources = PathBuf::from(ressources.to_string_lossy().trim_start_matches(r"\\?\").to_string());
    let script = ressources.join("assets").join("batizy").join("pdf.ps1");
    if !script.exists() {
        return Err(format!("Script PDF introuvable : {}", script.display()));
    }
    let (pdf, remplace) = match &reduire {
        // version allégée écrite à côté, puis elle remplace le PDF HD (créé par nous juste avant)
        Some(hd) => (PathBuf::from(hd).with_extension("leger.pdf").to_string_lossy().to_string(), Some(PathBuf::from(hd))),
        None => {
            let voulu = PathBuf::from(&indd).with_extension("pdf");
            if voulu.exists() {
                let _ = ranger_ancien(&voulu);
            }
            (batizy_nom_libre(voulu.to_string_lossy().to_string()), None)
        }
    };
    let leger = reduire.is_some();
    let pdf_script = pdf.clone();
    let sortie = tauri::async_runtime::spawn_blocking(move || {
        let mut c = commande_cachee("powershell");
        c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", &script.to_string_lossy(), "-Indd", &indd, "-Pdf", &pdf_script]);
        if leger {
            c.arg("-Leger");
        }
        c.output()
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("PowerShell indisponible : {}", e))?;
    let texte = String::from_utf8_lossy(&sortie.stdout).to_string();
    let ligne = texte.lines().rev().find(|l| l.starts_with("OK ") || l.starts_with("ERREUR ")).unwrap_or("").to_string();
    if ligne.starts_with("OK ") {
        let chemin = match remplace {
            Some(hd) => {
                fs::remove_file(&hd).map_err(|e| format!("PDF HD impossible à remplacer (ouvert ?) : {e}"))?;
                fs::rename(&pdf, &hd).map_err(|e| e.to_string())?;
                hd
            }
            None => PathBuf::from(&pdf),
        };
        let octets = fs::metadata(&chemin).map(|m| m.len()).unwrap_or(0);
        return Ok(PdfBat { chemin: chemin.to_string_lossy().to_string(), octets });
    }
    let detail = if ligne.is_empty() { format!("{}{}", texte, String::from_utf8_lossy(&sortie.stderr)) } else { ligne["ERREUR ".len()..].to_string() };
    Err(format!("PDF non généré : {}", detail.trim()))
}

/// Ouvre le BAT généré dans InDesign (application associée aux .indd)
#[tauri::command]
pub fn batizy_ouvrir(chemin: String) -> Result<(), String> {
    commande_cachee("cmd").args(["/C", "start", "", &chemin]).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn joindre_pieces() {
        let t = std::env::temp_dir().join("bz_joindre");
        let _ = fs::remove_dir_all(&t);
        let dossier = t.join("CLIENT X");
        fs::create_dir_all(dossier.join("MAQUETTE")).unwrap();
        fs::write(dossier.join("MAQUETTE").join("retour.pdf"), "a").unwrap();
        fs::create_dir_all(t.join("mail").join("sous")).unwrap();
        fs::write(t.join("mail").join("logo.ai"), "b").unwrap();
        fs::write(t.join("mail").join("sous").join("photo.jpg"), "c").unwrap();
        let ch = |p: PathBuf| p.to_string_lossy().to_string();
        let r = batizy_joindre(ch(dossier.clone()), 2, vec![
            ch(dossier.join("MAQUETTE").join("retour.pdf")), ch(t.join("mail").join("logo.ai")), ch(t.join("mail")),
        ]).unwrap();
        assert_eq!(r, vec!["MAQUETTE/retour.pdf", "RETOUR CLIENT V2/logo.ai", "RETOUR CLIENT V2/mail"]);
        assert!(dossier.join("RETOUR CLIENT V2").join("mail").join("sous").join("photo.jpg").exists());
        let r2 = batizy_joindre(ch(dossier.clone()), 2, vec![ch(t.join("mail").join("logo.ai"))]).unwrap();
        assert_eq!(r2, vec!["RETOUR CLIENT V2/logo_2.ai"]);
        let _ = fs::remove_dir_all(&t);
    }
    use base64::Engine;
    // essai manuel : cargo test apercu_psd -- --ignored --nocapture (fichiers du banc de test)
    #[test]
    #[ignore]
    fn apercu_psd() {
        for (d, r) in [
            ("Y:/JORDAN/TEST/BATIZY/MEILLEUR TAUX VICHY", "MAQUETTE/SIMULATION_MEILLEUR TAUX VICHY.psd"),
            ("Y:/JORDAN/TEST/BATIZY/GDS SARZEAU", "MAQUETTE/Simu_coté.psd"),
        ] {
            let t = std::time::Instant::now();
            let a = batizy_apercu_psd(d.into(), r.into(), 1200).expect("aperçu");
            let o = base64::engine::general_purpose::STANDARD.decode(&a.rvb).unwrap();
            let mut ppm = format!("P6\n{} {}\n255\n", a.largeur, a.hauteur).into_bytes();
            ppm.extend_from_slice(&o);
            let sortie = std::env::temp_dir().join(format!("apercu_{}.ppm", r.split('/').last().unwrap().replace(' ', "_")));
            fs::write(&sortie, ppm).unwrap();
            println!("{} : {}x{} en {:?} -> {}", r, a.largeur, a.hauteur, t.elapsed(), sortie.display());
        }
    }
}
