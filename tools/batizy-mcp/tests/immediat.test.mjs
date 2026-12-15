// « Envoyer immédiatement » : seuls les messages demandés passent, une seule fois, et jamais ceux que l'IA a déjà lus
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dossizy immediat é-"));
fs.mkdirSync(path.join(dir, "entrees"));
const ecrire = (f, o) => fs.writeFileSync(path.join(dir, f), JSON.stringify(o), "utf8");
const lancer = () => execFileSync(process.execPath, [path.resolve("immediat.mjs"), dir], { encoding: "utf8" });
ecrire("session.json", { traitees: ["e1"] });
ecrire("entrees/1_message.json", { id: "e1", type: "message", texte: "déjà lu" });
ecrire("entrees/2_message.json", { id: "e2", type: "message", texte: "peut attendre" });
ecrire("entrees/3_correction.json", { id: "e3", type: "correction", etape: "bat", texte: "orange à 52 %", photos: ["a.jpg"] });

test("rien de demandé : silence complet", () => assert.equal(lancer(), ""));
test("message demandé : transmis une seule fois, sans les autres", () => {
  ecrire("immediat.json", { ids: ["e1", "e3"] });
  const r = JSON.parse(lancer()).hookSpecificOutput;
  assert.equal(r.hookEventName, "PostToolUse");
  assert.match(r.additionalContext, /orange à 52 %/); assert.match(r.additionalContext, /étape bat · 1 photo/);
  assert.doesNotMatch(r.additionalContext, /déjà lu|peut attendre/);
  assert.equal(lancer(), "");
});
test("fichier abîmé ou dossier absent : jamais d'erreur pour l'IA", () => {
  fs.writeFileSync(path.join(dir, "immediat.json"), "{abc");
  assert.equal(lancer(), "");
  assert.equal(execFileSync(process.execPath, [path.resolve("immediat.mjs"), path.join(dir, "absent")], { encoding: "utf8" }), "");
});
