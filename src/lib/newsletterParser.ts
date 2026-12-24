import type { CastingCategory, CineasteCategory } from '../shared/types.ts';

export interface ParsedAnnouncement {
  numero: number;
  titre: string;
  section: string;
  category: CastingCategory;
  texte: string;
  emails: string[];
  links: string[];
  raw: boolean;
}

export interface ParsedNewsletter {
  units: ParsedAnnouncement[];
  nbDetectees: number;
  mode: 'structure' | 'blocs';
  links: string[];
}

const EMAIL_RE = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g;
const NUM_LINE_RE = /^\s*(\d{1,3})\s*[.)]\s+(\S.*)$/;

const SECTION_DEFS: Array<{ re: RegExp; category: CineasteCategory; nom: string }> = [
  { re: /OFFRES\s+d['’]emplois?\s*[-–—]\s*COM[ÉE]DIENS/i, category: 'comediens', nom: "OFFRES d'emplois - COMEDIENS" },
  { re: /OFFRES\s+d['’]emplois?\s*[-–—]\s*TECHNICIENS/i, category: 'techniciens', nom: "OFFRES d'emplois - TECHNICIENS" },
  { re: /RECHERCHES?\s+pour\s+projets?[^\n]{0,80}?[-–—]\s*COM[ÉE]DIENS/i, category: 'comediens', nom: 'RECHERCHES pour projets bénévoles - COMEDIENS' },
  { re: /RECHERCHES?\s+pour\s+projets?[^\n]{0,80}?[-–—]\s*TECHNICIENS/i, category: 'techniciens', nom: 'RECHERCHES pour projets bénévoles - TECHNICIENS' },
  { re: /RECHERCHES?\s+d['’]emplois?\s*:/i, category: 'emplois', nom: "RECHERCHES d'emploi" },
  { re: /RECHERCHES?\s+de\s+financements?/i, category: 'financements', nom: 'RECHERCHE de financements' },
  { re: /RECHERCHES?\s+de\s+mat[ée]riel/i, category: 'materiel', nom: 'RECHERCHES de matériel' },
  { re: /LOCATION\s*:\s*mat[ée]riel/i, category: 'materiel', nom: 'LOCATION matériel' },
  { re: /STAGES?\s*(?:ET|&)\s*FORMATIONS?/i, category: 'stages', nom: 'STAGES et FORMATIONS' },
  { re: /LA\s+COMMUNAUT[ÉE]/i, category: 'communaute', nom: 'LA COMMUNAUTE' },
  { re: /LES\s+PUCES/i, category: 'communaute', nom: 'LES PUCES' },
  { re: /LES\s+[ÉE]V[ÉE]NEMENTS\s+DU\s+MOMENT/i, category: 'communaute', nom: 'LES EVENEMENTS DU MOMENT' },
];

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)));
}

export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url.slice(0, 40);
  }
}

export function htmlToStructuredText(html: string): { text: string; links: string[] } {
  const links: string[] = [];
  const addLink = (url: string): string => {
    const clean = url.trim().replace(/&amp;/g, '&');
    if (!/^https?:\/\//i.test(clean)) return '';
    if (/unsubscribe|desinscri|cineaste\.org\/?$/i.test(clean)) return '';
    let idx = links.indexOf(clean);
    if (idx < 0) {
      links.push(clean);
      idx = links.length - 1;
    }
    return ` [lien${idx + 1} ${extractDomain(clean)}] `;
  };

  let s = html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
      const marker = addLink(href);
      const inner = String(label).replace(/<[^>]+>/g, '').trim();
      return inner ? `${inner}${marker}` : marker;
    })
    .replace(/<\s*(br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  s = decodeHtmlEntities(s)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { text: s, links };
}

function findEmails(text: string): string[] {
  const matches = text.match(EMAIL_RE) || [];
  const unique: string[] = [];
  for (const email of matches) {
    const lower = email.toLowerCase();
    if (/cineaste\.org$/i.test(lower) && /^(contact|noreply|newsletter|info|cineaste)@/i.test(lower)) continue;
    if (!unique.some((e) => e.toLowerCase() === lower)) unique.push(email);
  }
  return unique;
}

function findLinks(text: string, pool: string[]): string[] {
  const out: string[] = [];
  const markerRe = /\[lien(\d+)[^\]]*\]/g;
  let m: RegExpExecArray | null;
  while ((m = markerRe.exec(text)) !== null) {
    const url = pool[parseInt(m[1], 10) - 1];
    if (url && !out.includes(url)) out.push(url);
  }
  const rawUrlRe = /https?:\/\/[^\s)>"'\]]+/gi;
  while ((m = rawUrlRe.exec(text)) !== null) {
    const url = m[0].replace(/[.,;]+$/, '');
    if (!out.includes(url) && !/unsubscribe|desinscri/i.test(url)) out.push(url);
  }
  return out;
}

function chunkText(text: string, maxChars: number): string[] {
  const chunks: string[] = [];
  let cur = '';
  for (const line of text.split('\n')) {
    if (line.length > maxChars) {
      if (cur) {
        chunks.push(cur.trim());
        cur = '';
      }
      for (let i = 0; i < line.length; i += maxChars) {
        chunks.push(line.slice(i, i + maxChars).trim());
      }
      continue;
    }
    if (cur.length + line.length + 1 > maxChars) {
      chunks.push(cur.trim());
      cur = '';
    }
    cur += (cur ? '\n' : '') + line;
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

function cleanTitle(raw: string): string {
  return raw
    .replace(/\[lien\d+[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\s*\d{1,3}\s*[.)]\s*/, '')
    .trim()
    .slice(0, 140);
}

export function parseNewsletter(
  rawText: string,
  rawHtml = '',
  selectedCategories?: CineasteCategory[],
): ParsedNewsletter {
  const htmlParsed = rawHtml ? htmlToStructuredText(rawHtml) : { text: '', links: [] };
  const text = (rawText && rawText.trim().length >= htmlParsed.text.length * 0.5)
    ? rawText.replace(/\r\n?/g, '\n').trim()
    : htmlParsed.text;
  const links = htmlParsed.links;

  if (!text) {
    return { units: [], nbDetectees: 0, mode: 'blocs', links };
  }

  const keepAll = !selectedCategories || selectedCategories.length === 0;
  const allowedSet = new Set<string>(selectedCategories || []);

  // Skip sommaire if "Les Annonces" marker exists
  const annoncesIdx = text.search(/Les\s+Annonces/i);
  const bodyStart = annoncesIdx >= 0 ? annoncesIdx : 0;
  const bodyText = text.slice(bodyStart);

  // Locate ALL section headers inside bodyText
  const bodyHeads: Array<{ pos: number; category: CineasteCategory; nom: string }> = [];
  for (const def of SECTION_DEFS) {
    const globalRe = new RegExp(def.re.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = globalRe.exec(bodyText)) !== null) {
      bodyHeads.push({ pos: m.index, category: def.category, nom: def.nom });
    }
  }
  bodyHeads.sort((a, b) => a.pos - b.pos);

  // Split by numbered lines inside bodyText
  const markers: Array<{ pos: number; numero: number; titre: string }> = [];
  let offset = 0;
  for (const line of bodyText.split('\n')) {
    const m = line.match(NUM_LINE_RE);
    if (m) {
      const numero = parseInt(m[1], 10);
      const titre = cleanTitle(m[2]);
      if (numero >= 1 && numero <= 350 && titre.length >= 6) {
        markers.push({ pos: offset, numero, titre });
      }
    }
    offset += line.length + 1;
  }

  const byNum = new Map<number, { pos: number; numero: number; titre: string }>();
  for (const mk of markers) {
    byNum.set(mk.numero, mk);
  }
  const uniqueMarkers = [...byNum.values()].sort((a, b) => a.pos - b.pos);

  if (uniqueMarkers.length >= 2) {
    const allUnits: ParsedAnnouncement[] = [];
    for (let i = 0; i < uniqueMarkers.length; i++) {
      const cur = uniqueMarkers[i];
      let end = i + 1 < uniqueMarkers.length ? uniqueMarkers[i + 1].pos : bodyText.length;
      for (const h of bodyHeads) {
        if (h.pos > cur.pos && h.pos < end) {
          end = h.pos;
          break;
        }
      }
      let section: { category: CineasteCategory; nom: string } | null = null;
      for (const h of bodyHeads) {
        if (h.pos < cur.pos) section = h;
        else break;
      }
      const chunk = bodyText.slice(cur.pos, end).trim();
      if (chunk.length < 30) continue;
      const category: CastingCategory = section ? section.category : 'autre';
      allUnits.push({
        numero: cur.numero,
        titre: cur.titre || `Annonce ${cur.numero}`,
        section: section ? section.nom : '',
        category,
        texte: chunk.slice(0, 3800),
        emails: findEmails(chunk),
        links: findLinks(chunk, links),
        raw: false,
      });
    }

    const kept = keepAll
      ? allUnits
      : allUnits.filter((u) => u.category === 'autre' || allowedSet.has(u.category));

    if (kept.length > 0) {
      return {
        units: kept.slice(0, 100),
        nbDetectees: allUnits.length,
        mode: 'structure',
        links,
      };
    }
    return {
      units: [],
      nbDetectees: allUnits.length,
      mode: 'structure',
      links,
    };
  }

  // Fallback: chunked block mode (handles pasted announcements of any format)
  const chunks = chunkText(bodyText.slice(0, 48000), 4500).slice(0, 10);
  const units: ParsedAnnouncement[] = chunks.map((chunk, i) => ({
    numero: 9001 + i,
    titre: `Bloc ${i + 1}`,
    section: '',
    category: 'autre',
    texte: chunk,
    emails: findEmails(chunk),
    links: findLinks(chunk, links),
    raw: true,
  }));

  return {
    units,
    nbDetectees: units.length,
    mode: 'blocs',
    links,
  };
}
