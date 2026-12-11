// ============================================================
// Courbe de tons « neutre » et son inverse (GLSL)
// ============================================================
// Courbe Khronos PBR Neutral, conçue pour respecter les couleurs de marque :
// tant qu'une couleur n'est pas plus claire que le seuil, elle ressort
// IDENTIQUE ; seules les très hautes lumières sont comprimées, en gardant
// leur teinte. Le seuil est relevé (0,92 au lieu de 0,76) pour que le blanc
// d'un logo reste blanc.
//
// L'inverse sert à la photo du client : on lui applique l'inverse avant le
// rendu, pour qu'elle ressorte EXACTEMENT telle qu'elle est entrée.
export const DEBUT_COMPRESSION = 0.92;

export const GLSL_TONS = /* glsl */ `
// reflet d'une matière mate vue de face, MESURÉ au calibrage (et non 0,04 forfaitaire)
uniform float uTonsReflet;
const float TONS_DEBUT = ${DEBUT_COMPRESSION.toFixed(3)};
// 0,15 dans la courbe d origine : abaisse pour qu une face lumineuse garde SA couleur (un rouge allume reste rouge)
const float TONS_DESAT = 0.06;

vec3 tonsNeutre(vec3 c) {
  float x = min(c.r, min(c.g, c.b));
  float s = max(uTonsReflet, 1e-4);
  // pied de courbe : exact dès qu'un canal dépasse le quart du reflet,
  // et raccordé en douceur à zéro en dessous (jamais de valeur négative)
  float decal = x < 1.25 * s ? x - 0.25 * s * pow(x / (1.25 * s), 5.0) : s;
  c -= decal;
  float pic = max(c.r, max(c.g, c.b));
  if (pic < TONS_DEBUT) return c;
  float d = 1.0 - TONS_DEBUT;
  float nouveau = 1.0 - d * d / (pic + d - TONS_DEBUT);
  c *= nouveau / pic;
  float g = 1.0 - 1.0 / (TONS_DESAT * (pic - nouveau) + 1.0);
  return mix(c, vec3(nouveau), g);
}

vec3 tonsNeutreInverse(vec3 c) {
  float nouveau = max(c.r, max(c.g, c.b));
  if (nouveau >= TONS_DEBUT) {
    float borne = min(nouveau, 0.9995);
    c *= borne / nouveau;
    nouveau = borne;
    float d = 1.0 - TONS_DEBUT;
    float pic = d * d / (1.0 - nouveau) - d + TONS_DEBUT;
    float g = 1.0 - 1.0 / (TONS_DESAT * (pic - nouveau) + 1.0);
    c = (c - vec3(nouveau) * g) / (1.0 - g);
    c *= pic / nouveau;
  }
  float y = min(c.r, min(c.g, c.b));
  float s = max(uTonsReflet, 1e-4);
  float decal = s;
  if (y < 0.25 * s) { float x = 1.25 * s * pow(max(y, 0.0) / (0.25 * s), 0.2); decal = x - y; }
  return c + decal;
}

vec3 versSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
`;
