// Controleert dat de trefwoordregels in de frontend en in de Edge Function hetzelfde doen.
import { categorize as front } from '../../js/rules.js';
import { categorize as edge } from '../../supabase/functions/_shared/categorize.ts';
const cases = [
  ['Mijn printer drukt niet meer af', 'IT'], ['De kraan in de keuken lekt', 'klusjes'], ['Kan de kapper komen knippen?', 'kapper'],
  ['Ik moet naar de dokter dinsdag', 'vervoer'], ['Hulp bij het poetsen van de ramen', 'poetsen'], ['Warme maaltijd graag', 'maaltijd'],
  ['Brief van het ziekenfonds begrijp ik niet', 'administratie'], ['Gewoon een babbeltje', 'anders'], ['Mijn wifi werkt niet', 'IT']
];
let fail = 0;
for (const [t, want] of cases) {
  const a = front(t), b = edge(t);
  const okk = a.category === want && b.category === want;
  if (!okk) fail++;
  console.log((okk ? '  ✓ ' : '  ✗ ') + t + ' → ' + a.category + ' / ' + b.category);
}
const u = front('Ik ben gevallen en heb pijn');
console.log((u.urgent && edge('Ik ben gevallen en heb pijn').urgent ? '  ✓ ' : (fail++, '  ✗ ')) + 'val wordt als mogelijk dringend gemarkeerd');
console.log(fail ? fail + ' mislukt' : 'alles geslaagd');
process.exit(fail ? 1 : 0);
