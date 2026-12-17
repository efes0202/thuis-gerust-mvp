// Trefwoord-categorisatie als terugvaloptie zonder AI-sleutel.
// Zelfde lijst als js/rules.js in de frontend (hou ze gelijk; tests/unit/categorize.test.mjs controleert dat).
export const CATEGORIES = ["IT", "kapper", "klusjes", "vervoer", "poetsen", "maaltijd", "administratie", "anders"] as const;
export type Category = typeof CATEGORIES[number];

const RULES: [Category, RegExp][] = [
  ["klusjes", /(kraan|lek|lamp|klus|ophangen|kast|deur|slot|verf|schilder|herstel|stopcontact|gordijn|boor)/],
  ["IT", /(printer|computer|laptop|wifi|internet|gsm|smartphone|telefoon|tablet|televisie|\btv\b|scherm|wachtwoord|e-?mail|\bapp\b|itsme|bankapp|digitaal)/],
  ["kapper", /(kapper|haar|knippen|kapsel|permanent|föhn)/],
  ["poetsen", /(poets|kuis|schoonmaak|ramen|stofzuig|strijk)/],
  ["maaltijd", /(maaltijd|eten|soep|lunch|middagmaal|boodschappen|winkel)/],
  ["administratie", /(brief|factuur|papieren|belasting|formulier|administratie|pensioen|mutualiteit|ziekenfonds)/],
  ["vervoer", /(vervoer|taxi|rijden|brengen|ophalen|dokter|ziekenhuis|apotheek|naar de)/],
];
const URGENT = /(gevallen|val |pijn in de borst|borstpijn|ademnood|kan niet ademen|bloed|onwel|flauw)/;

export function categorize(text: string) {
  const t = " " + String(text || "").toLowerCase() + " ";
  let category: Category = "anders";
  for (const [c, re] of RULES) { if (re.test(t)) { category = c; break; } }
  return {
    category, method: "trefwoorden", confidence: category === "anders" ? 0.2 : 0.6,
    urgent: URGENT.test(t), summary: String(text || "").trim().slice(0, 120),
  };
}
