//! DossIzy — « Mon poste » (dernier lot du déploiement, Jordan 12/12/2026) : relevés EN LECTURE SEULE du poste du graphiste
//! (rien n'est modifié) : Claude Code, versions d'Adobe, lecteurs réseau, machine (VM possible ou non), RustDesk.
//! Les versions d'Adobe de RÉFÉRENCE sont celles du poste de Jordan, mises à jour automatiquement côté interface.
use serde_json::{json, Value};
use std::path::Path;
use std::time::Duration;

use crate::atelier_claude::{commande, exe_claude};

/// Relevés Windows en une seule passe PowerShell (versions Adobe, système, mémoire, processeurs, virtualisation, disque,
/// RustDesk, Bureau redirigé par OneDrive ou non)
const SCRIPT: &str = r#"
$ErrorActionPreference = 'SilentlyContinue'
function Version-Adobe($motif, $relatif) {
  $d = Get-ChildItem 'C:\Program Files\Adobe' -Directory -Filter $motif | Sort-Object Name -Descending | Select-Object -First 1
  if (-not $d) { return $null }
  $exe = Join-Path $d.FullName $relatif
  if (-not (Test-Path $exe)) { return $null }
  [ordered]@{ chemin = $exe; version = (Get-Item $exe).VersionInfo.ProductVersion; dossier = $d.Name }
}
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$cpu = @(Get-CimInstance Win32_Processor)
$disque = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
$rustdesk = @("$env:ProgramFiles\RustDesk\rustdesk.exe", "${env:ProgramFiles(x86)}\RustDesk\rustdesk.exe", "$env:LOCALAPPDATA\RustDesk\rustdesk.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
[ordered]@{
  illustrator = Version-Adobe 'Adobe Illustrator 20*' 'Support Files\Contents\Windows\Illustrator.exe'
  photoshop   = Version-Adobe 'Adobe Photoshop 20*' 'Photoshop.exe'
  indesign    = Version-Adobe 'Adobe InDesign 20*' 'InDesign.exe'
  systeme     = $os.Caption
  ram_go      = [math]::Round($cs.TotalPhysicalMemory / 1GB)
  logiques    = ($cpu | Measure-Object NumberOfLogicalProcessors -Sum).Sum
  coeurs      = ($cpu | Measure-Object NumberOfCores -Sum).Sum
  virtualisation_bios = [bool]($cpu | Where-Object { $_.VirtualizationFirmwareEnabled } | Select-Object -First 1)
  hyperviseur = [bool]$cs.HypervisorPresent
  libre_go    = [math]::Round($disque.FreeSpace / 1GB)
  rustdesk    = $rustdesk
  bureau      = [Environment]::GetFolderPath('Desktop')
} | ConvertTo-Json -Depth 4 -Compress
"#;

fn releves_windows() -> Value {
    let o = commande(Path::new("powershell.exe")).args(["-NoProfile", "-NonInteractive", "-Command", SCRIPT]).output();
    o.ok().and_then(|o| serde_json::from_slice::<Value>(&o.stdout).ok()).unwrap_or(Value::Null)
}

/// Un lecteur réseau est-il joignable (lecture seule) ? Limité à 5 s : un lecteur déconnecté peut bloquer longtemps
fn lecteur_joignable(lettre: &str) -> bool {
    let racine = format!("{lettre}:\\");
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || { let _ = tx.send(std::fs::read_dir(&racine).map(|mut r| r.next().is_some()).unwrap_or(false)); });
    rx.recv_timeout(Duration::from_secs(5)).unwrap_or(false)
}

/// Verdict VM (seuils « nécessaires », validés par Jordan le 12/12/2026) : Windows Pro (Hyper-V), virtualisation activée,
/// 32 Go de mémoire, 8 processeurs logiques, 150 Go libres
pub(crate) fn verdict_vm(r: &Value) -> Value {
    let systeme = r["systeme"].as_str().unwrap_or("").to_lowercase();
    let mut manques: Vec<String> = vec![];
    let pro = ["pro", "entreprise", "enterprise", "education", "éducation"].iter().any(|m| systeme.contains(m));
    if !pro { manques.push("Windows Famille : la VM a besoin de Windows Pro (Hyper-V) → passage à Windows Pro nécessaire".into()); }
    if r["virtualisation_bios"] != true && r["hyperviseur"] != true {
        manques.push("virtualisation désactivée dans le BIOS (à activer lors de l'installation)".into());
    }
    if r["ram_go"].as_u64().unwrap_or(0) < 32 { manques.push(format!("{} Go de mémoire (32 Go nécessaires)", r["ram_go"].as_u64().unwrap_or(0))); }
    if r["logiques"].as_u64().unwrap_or(0) < 8 { manques.push(format!("{} processeurs logiques (8 nécessaires)", r["logiques"].as_u64().unwrap_or(0))); }
    if r["libre_go"].as_u64().unwrap_or(0) < 150 { manques.push(format!("{} Go libres sur C: (150 Go nécessaires)", r["libre_go"].as_u64().unwrap_or(0))); }
    json!({ "possible": manques.is_empty(), "manques": manques })
}

#[tauri::command]
pub async fn atelier_poste_verifier() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let r = releves_windows();
        let version_claude = commande(&exe_claude()).arg("--version").output().ok().filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
        let lecteurs: Vec<Value> = ["X", "Y", "Z"].iter().map(|l| json!({ "lettre": l, "joignable": lecteur_joignable(l) })).collect();
        let vm = verdict_vm(&r);
        json!({
            "claude": { "present": version_claude.is_some(), "version": version_claude },
            "adobe": { "illustrator": r["illustrator"], "photoshop": r["photoshop"], "indesign": r["indesign"] },
            "lecteurs": lecteurs,
            "machine": { "systeme": r["systeme"], "ram_go": r["ram_go"], "logiques": r["logiques"], "coeurs": r["coeurs"],
                         "virtualisation": r["virtualisation_bios"] == true || r["hyperviseur"] == true, "libre_go": r["libre_go"] },
            "vm": vm,
            "vm_installee": crate::atelier::racine().map(|d| d.join("_vm").join("agent.json").exists()).unwrap_or(false),
            "rustdesk": r["rustdesk"],
            "dossier_travail": crate::atelier::racine().map(|d| d.to_string_lossy().to_string()).unwrap_or_default(),
        })
    }).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verdicts_vm() {
        let bon = json!({ "systeme": "Microsoft Windows 11 Professionnel", "ram_go": 64, "logiques": 16, "virtualisation_bios": true,
                          "hyperviseur": false, "libre_go": 400 });
        assert_eq!(verdict_vm(&bon)["possible"], true);
        let famille = json!({ "systeme": "Microsoft Windows 11 Famille", "ram_go": 16, "logiques": 8, "virtualisation_bios": false,
                              "hyperviseur": false, "libre_go": 100 });
        let v = verdict_vm(&famille);
        assert_eq!(v["possible"], false);
        assert_eq!(v["manques"].as_array().unwrap().len(), 4);
    }

    /// Relevé réel de CE poste (lecture seule)
    #[test]
    #[ignore]
    fn releve_reel() {
        let v = tauri::async_runtime::block_on(atelier_poste_verifier()).unwrap();
        println!("{}", serde_json::to_string_pretty(&v).unwrap());
    }
}
