// Artenkatalog mit eigenen Kurztexten – reine Daten und Funktionen.
// size = ungefähre Endgröße in cm (Gesamtlänge).
// min  = Mindestbecken in Litern, angelehnt an die österreichische 2. Tierhaltungsverordnung,
//        Anlage 5 (Stand 2017), nach Familie und Größe. Nur für Fische.
// care = 1 einfach, 2 mittel, 3 anspruchsvoll.  only = Gruppe, von der nur ein Tier ins Becken soll.
// nips = geht eventuell an Korallen oder andere Wirbellose.
import { EN } from './en.js';
import { lang, t, tr } from './i18n.js';
const fish = (de, la, size, min, care, text, more = {}) => ({ de, la, group: 'fish', size, min, care, text, ...more });
const coral = (de, la, kind, light, flow, care, text) => ({ de, la, group: 'coral', kind, light, flow, care, text });
const other = (de, la, care, text, more = {}) => ({ de, la, group: 'other', care, text, ...more });

const LIST = [
  fish('Falscher Clownfisch', 'Amphiprion ocellaris', 11, 300, 1, 'Als Paar halten. Frisst alles, nimmt oft auch Korallen als Ersatz für eine Anemone.'),
  fish('Echter Clownfisch', 'Amphiprion percula', 11, 300, 1, 'Als Paar halten. Nachzuchten sind robuster als Wildfänge.'),
  fish('Weißbinden-Glühkohlen-Anemonenfisch', 'Amphiprion frenatus', 14, 300, 1, 'Als Paar halten. Wird im Alter sehr revierbildend.'),
  fish('Samtanemonenfisch', 'Premnas biaculeatus', 17, 300, 2, 'Als Paar halten. Das Weibchen verteidigt sein Revier heftig, nicht mit anderen Clownfischen.'),
  fish('Gelber Segelflossendoktor', 'Zebrasoma flavescens', 20, 1000, 2, 'Braucht viel Schwimmraum und täglich Algen, etwa Nori. Streitet mit ähnlichen Doktorfischen.', { only: 'Segelflossendoktoren' }),
  fish('Brauner Segelflossendoktor', 'Zebrasoma scopas', 40, 5000, 2, 'Algenfresser mit viel Schwimmbedarf. Streitet mit ähnlichen Doktorfischen.', { only: 'Segelflossendoktoren' }),
  fish('Gelbschwanz-Segelflossendoktor', 'Zebrasoma xanthurum', 40, 5000, 2, 'Durchsetzungsstark, zuletzt einsetzen. Täglich Algen anbieten.', { only: 'Segelflossendoktoren' }),
  fish('Paletten-Doktorfisch', 'Paracanthurus hepatus', 31, 5000, 2, 'Sehr schwimmfreudig und anfällig für Pünktchenkrankheit. Jungtiere werden oft unterschätzt.'),
  fish('Goldring-Borstenzahndoktor', 'Ctenochaetus strigosus', 18, 1000, 2, 'Weidet Beläge ab und braucht ein eingefahrenes Becken.', { only: 'Borstenzahndoktoren' }),
  fish('Tomini-Borstenzahndoktor', 'Ctenochaetus tominiensis', 16, 1000, 2, 'Friedlicher Aufwuchsfresser für eingefahrene Becken.', { only: 'Borstenzahndoktoren' }),
  fish('Weißkehl-Doktorfisch', 'Acanthurus leucosternon', 54, 10000, 3, 'Sehr empfindlich gegenüber Pünktchenkrankheit und unverträglich. Nichts für übliche Heimbecken.'),
  fish('Fuchsgesicht', 'Siganus vulpinus', 25, 1000, 2, 'Guter Algenfresser. Rückenstacheln sind giftig, Vorsicht beim Hantieren.', { nips: true }),
  fish('Flammen-Zwergkaiserfisch', 'Centropyge loricula', 15, 500, 2, 'Braucht viele Verstecke und Aufwuchs.', { only: 'Zwergkaiserfische', nips: true }),
  fish('Streifen-Zwergkaiserfisch', 'Centropyge bispinosa', 10, 500, 2, 'Einer der robusteren Zwergkaiser. Braucht viele Verstecke.', { only: 'Zwergkaiserfische', nips: true }),
  fish('Blaugelber Zwergkaiserfisch', 'Centropyge bicolor', 15, 500, 3, 'Frisst anfangs oft schlecht und geht häufiger an Korallen.', { only: 'Zwergkaiserfische', nips: true }),
  fish('Afrikanischer Zwergkaiserfisch', 'Centropyge acanthops', 8, 500, 2, 'Kleiner, lebhafter Zwergkaiser.', { only: 'Zwergkaiserfische', nips: true }),
  fish('Imperator-Kaiserfisch', 'Pomacanthus imperator', 40, 10000, 3, 'Wird sehr groß und frisst Korallen und Schwämme. Nicht fürs Riffbecken.', { nips: true }),
  fish('Juwelen-Fahnenbarsch', 'Pseudanthias squamipinnis', 15, 1000, 2, 'Im Harem halten und mehrmals täglich füttern.'),
  fish('Banggai-Kardinalbarsch', 'Pterapogon kauderni', 8, 500, 1, 'Als Paar halten, Gruppen dezimieren sich oft. Nachzuchten bevorzugen.'),
  fish('Pyjama-Kardinalbarsch', 'Sphaeramia nematoptera', 8, 500, 1, 'Ruhiger Gruppenfisch, abends aktiv.'),
  fish('Gelbschwanz-Demoiselle', 'Chrysiptera parasema', 7, 300, 1, 'Eine der friedlicheren Demoisellen, verteidigt aber ihr Versteck.'),
  fish('Grünes Schwalbenschwänzchen', 'Chromis viridis', 10, 300, 1, 'In der Gruppe halten und oft füttern. Gruppen werden mit der Zeit häufig kleiner.'),
  fish('Königs-Feenbarsch', 'Gramma loreto', 8, 500, 1, 'Höhlenbewohner. Einzeln oder als Paar.', { only: 'Feenbarsche' }),
  fish('Fridmans Zwergbarsch', 'Pseudochromis fridmani', 7, 500, 1, 'Friedlicher als andere Zwergbarsche, frisst kleine Borstenwürmer.'),
  fish('Mandarinfisch', 'Synchiropus splendidus', 8, 300, 3, 'Frisst fast nur lebende Kleinkrebse. Erst in ein altes Becken mit viel Lebendgestein, sonst verhungert er.'),
  fish('LSD-Mandarinfisch', 'Synchiropus picturatus', 7, 300, 3, 'Frisst fast nur lebende Kleinkrebse. Erst in ein altes Becken mit viel Lebendgestein.'),
  fish('Maulwurfsgrundel', 'Valenciennea puellaris', 20, 1000, 2, 'Siebt ständig Sand und kann Korallen einsanden. Braucht feinen Bodengrund und viel Futter, als Paar halten.'),
  fish('Weißbauch-Wächtergrundel', 'Amblyeleotris randalli', 12, 300, 1, 'Lebt mit Knallkrebsen zusammen, braucht Sandboden.'),
  fish('Antennen-Wächtergrundel', 'Stonogobiops nematodes', 6, 300, 1, 'Als Paar mit einem Knallkrebs besonders interessant. Becken abdecken.'),
  fish('Gelbe Korallengrundel', 'Gobiodon okinawae', 4, 300, 1, 'Sitzt gern in Acropora und kann dort Gewebe abzupfen.'),
  fish('Feuer-Schwertgrundel', 'Nemateleotris magnifica', 9, 300, 2, 'Als Paar halten. Springt, das Becken unbedingt abdecken.'),
  fish('Juwelen-Felshüpfer', 'Salarias fasciatus', 14, 300, 2, 'Weidet Algen ab und magert in sauberen Becken ab. Manche zupfen an Korallen.', { nips: true }),
  fish('Zweifarben-Schleimfisch', 'Ecsenius bicolor', 11, 300, 1, 'Lebhafter Aufwuchsfresser, der in Röhren wohnt.'),
  fish('Kanarien-Junker', 'Halichoeres chrysus', 12, 1000, 1, 'Frisst Strudelwürmer und kleine Schnecken. Schläft im Sand, Becken abdecken.'),
  fish('Sechsstreifen-Zwerglippfisch', 'Pseudocheilinus hexataenia', 10, 500, 1, 'Frisst Parasiten an Korallen. Wird gegen später eingesetzte Fische oft ruppig, zuletzt einsetzen.'),
  fish('Putzerlippfisch', 'Labroides dimidiatus', 14, 1000, 3, 'Braucht viele Fische zum Putzen und häufiges Füttern. Wildfänge nehmen Ersatzfutter oft nicht an.'),
  fish('Kupferstreifen-Pinzettfisch', 'Chelmon rostratus', 20, 1000, 3, 'Oft gegen Glasrosen eingesetzt, frisst aber häufig schlecht und geht an Röhrenwürmer.', { nips: true }),
  fish('Tangfeilenfisch', 'Acreichthys tomentosus', 12, 1000, 2, 'Frisst Glasrosen, manchmal auch LPS. Einzeln halten.', { only: 'Feilenfische', nips: true }),
  fish('Feuer-Korallenwächter', 'Neocirrhites armatus', 9, 300, 2, 'Sitzt in Korallen und frisst kleine Garnelen.', { only: 'Korallenwächter', nips: true }),
  fish('Goldstirn-Brunnenbauer', 'Opistognathus aurifrons', 10, 200, 2, 'Braucht hohen, gemischten Bodengrund für seine Röhre. Springt.'),

  coral('Tausendpunkt-Steinkoralle', 'Acropora millepora', 'SPS', 'viel', 'stark', 3, 'Reagiert schnell auf Schwankungen der KH. Hoher Bedarf an KH und Calcium.'),
  coral('Geweihkoralle', 'Acropora tenuis', 'SPS', 'viel', 'stark', 3, 'Braucht stabile Werte und niedrige, aber messbare Nährstoffe.'),
  coral('Blättrige Mikroporenkoralle', 'Montipora foliosa', 'SPS', 'mittel bis viel', 'mittel bis stark', 2, 'Wächst schnell in Tellern und beschattet Nachbarn. Auf fressende Nacktschnecken achten.'),
  coral('Finger-Montipora', 'Montipora digitata', 'SPS', 'mittel bis viel', 'mittel bis stark', 1, 'Guter Einstieg in kleinpolypige Steinkorallen.'),
  coral('Buschkoralle', 'Seriatopora hystrix', 'SPS', 'viel', 'mittel bis stark', 2, 'Feine Äste, bricht leicht. Braucht gleichmäßige Werte.'),
  coral('Griffelkoralle', 'Stylophora pistillata', 'SPS', 'mittel bis viel', 'mittel bis stark', 2, 'Etwas robuster als Acropora.'),
  coral('Himbeerkoralle', 'Pocillopora damicornis', 'SPS', 'mittel bis viel', 'mittel bis stark', 1, 'Robust, kann sich im Becken selbst vermehren.'),
  coral('Hammerkoralle', 'Fimbriaphyllia ancora', 'LPS', 'mittel', 'mittel', 2, 'Nesselt stark, Abstand zu Nachbarn halten. Mag keine direkte Strömung.'),
  coral('Froschlaichkoralle', 'Fimbriaphyllia divisa', 'LPS', 'mittel', 'mittel', 2, 'Nesselt andere Korallen, verträgt sich meist mit der Hammerkoralle.'),
  coral('Blasenkoralle', 'Plerogyra sinuosa', 'LPS', 'wenig bis mittel', 'schwach', 2, 'Empfindliches Gewebe, nachts lange Kampftentakel.'),
  coral('Wulstkoralle', 'Trachyphyllia geoffroyi', 'LPS', 'wenig bis mittel', 'schwach', 2, 'Auf den Sandboden legen. Dankbar für gezieltes Füttern.'),
  coral('Duncan-Koralle', 'Duncanopsammia axifuga', 'LPS', 'mittel', 'schwach bis mittel', 1, 'Robust und wächst gut, wenn sie gefüttert wird.'),
  coral('Margeritenkoralle', 'Goniopora stokesi', 'LPS', 'mittel', 'mittel', 3, 'Langfristig schwierig, braucht Futter und Spurenelemente.'),
  coral('Pilzlederkoralle', 'Sarcophyton glaucum', 'Weichkoralle', 'mittel', 'mittel', 1, 'Häutet sich zeitweise und bleibt dann geschlossen. Gibt Stoffe ab, die Steinkorallen hemmen können.'),
  coral('Bäumchenweichkoralle', 'Sinularia flexibilis', 'Weichkoralle', 'mittel', 'mittel', 1, 'Wächst schnell. Gibt Stoffe ab, die Steinkorallen hemmen können.'),
  coral('Pumpende Straußenkoralle', 'Xenia umbellata', 'Weichkoralle', 'mittel', 'mittel', 1, 'Kann das ganze Becken überwuchern, besser auf einen einzelnen Stein setzen.'),
  coral('Grüne Röhrenkoralle', 'Briareum violaceum', 'Weichkoralle', 'mittel', 'mittel', 1, 'Überzieht Gestein und Nachbarn, getrennt halten.'),
  coral('Krustenanemone', 'Zoanthus sp.', 'Krustenanemone', 'mittel', 'mittel', 1, 'Kann Palytoxin enthalten, ein starkes Gift. Handschuhe und Schutzbrille tragen, nie abkochen.'),
  coral('Scheibenanemone', 'Discosoma sp.', 'Scheibenanemone', 'wenig bis mittel', 'schwach', 1, 'Sehr anspruchslos, breitet sich aus.'),

  other('Kupferanemone', 'Entacmaea quadricolor', 2, 'Wirt für viele Clownfische. Wandert und kann Korallen verbrennen, Pumpen sichern.'),
  other('Weißband-Putzergarnele', 'Lysmata amboinensis', 1, 'In der Gruppe halten. Langsam eingewöhnen, Kupfer ist tödlich.'),
  other('Kardinalsgarnele', 'Lysmata debelius', 1, 'Scheu und nachtaktiv. Kupfer ist tödlich.'),
  other('Gebänderte Scherengarnele', 'Stenopus hispidus', 1, 'Nur einzeln oder als echtes Paar. Greift kleine Garnelen an.', { only: 'Scherengarnelen' }),
  other('Glasrosengarnele', 'Lysmata wurdemanni', 1, 'Frisst kleine Glasrosen, geht manchmal an LPS.', { nips: true }),
  other('Harlekingarnele', 'Hymenocera picta', 3, 'Frisst ausschließlich lebende Seesterne.'),
  other('Turboschnecke', 'Turbo fluctuosa', 1, 'Kräftiger Algenfresser, wirft lose Ableger um.'),
  other('Kegelschnecke', 'Tectus sp.', 1, 'Frisst Aufwuchs an Scheiben und Gestein.'),
  other('Blaubein-Einsiedler', 'Clibanarius tricolor', 1, 'Restevertilger. Leere Gehäuse anbieten, sonst müssen Schnecken dran glauben.'),
  other('Diadem-Seeigel', 'Diadema setosum', 2, 'Starker Algenfresser mit langen, spitzen Stacheln. Raspelt auch Kalkalgen.'),
  other('Kugelseeigel', 'Mespilia globulus', 1, 'Handlicher Algenfresser, trägt gern lose Ableger herum.'),
  other('Schlangenstern', 'Ophioderma sp.', 1, 'Nachtaktiver Restevertilger. Grüne Schlangensterne (Ophiarachna incrassata) können Fische fangen.'),
  other('Blauer Seestern', 'Linckia laevigata', 3, 'Verhungert in den meisten Becken nach einigen Monaten. Sehr langsam eingewöhnen.'),
  other('Kleine Riesenmuschel', 'Tridacna maxima', 3, 'Braucht sehr viel Licht und Calcium.'),
  other('Schuppige Riesenmuschel', 'Tridacna squamosa', 2, 'Etwas genügsamer als Tridacna maxima, wird deutlich größer.'),
];
// de ist die Kennung für die Übersetzung, name der angezeigte Name
export const SPECIES = LIST.map((s) => ({ ...s, name: tr(s.de), text: tr(s.text), ...(s.kind && { kind: tr(s.kind), light: tr(s.light), flow: tr(s.flow) }), id: s.la.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '') }));
const byId = new Map(SPECIES.map((s) => [s.id, s]));
export const speciesById = (id) => byId.get(id) ?? null;

const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
export function searchSpecies(query, group = '') {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return SPECIES.filter((s) => (!group || s.group === group) && words.every((w) => plain(`${s.name} ${s.la} ${s.kind ?? ''}`).includes(w)))
    .sort((a, b) => a.name.localeCompare(b.name, lang));
}
/** Findet die Art zu einem frei eingegebenen Namen (deutsch, lateinisch oder englisch, exakt). */
export const matchSpecies = (name) => SPECIES.find((s) => [s.de, s.la, EN[s.de]].some((n) => plain(n) === plain(name.trim()))) ?? null;

/**
 * Hinweise für dieses Becken. animals = lebende Tiere [{id, value, data:{art, group}}];
 * self = id des Eintrags, der gerade betrachtet wird, count = Anzahl davon.
 */
export function speciesWarnings(sp, { volume, animals, self = null, count = 1 }) {
  const out = [];
  const others = animals.filter((a) => a.id !== self);
  if (sp.min > volume) out.push(t`Dein Becken hat ${volume} Liter, der Richtwert für diese Art sind ${sp.min} Liter.`);
  if (sp.only) {
    const rivals = others.filter((a) => speciesById(a.data.art)?.only === sp.only);
    if (rivals.length || count > 1) out.push(t`Mehrere ${tr(sp.only)} in einem Becken streiten meist heftig.`);
  }
  if (sp.nips && others.some((a) => a.data.group === 'coral')) out.push(t`Geht eventuell an Korallen oder andere Wirbellose. Beobachten.`);
  if (sp.care === 3) out.push(t`Anspruchsvoll, nur mit Erfahrung.`);
  return out;
}
