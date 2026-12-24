export const LIMITS = {
  id: 128,
  nom: 120,
  telephone: 40,
  email: 160,
  rolesGenre: 160,
  naissance: 10,
  origine: 160,
  physique: 300,
  corpulence: 120,
  ville: 120,
  precisionVille: 120,
  zone: 160,
  formation: 500,
  experience: 2000,
  pratiques: 400,
  langues: 300,
  etudes: 300,
  portfolio: 500,
  photoUrl: 500,
  cvUrl: 500,
  exclusions: 500,
  bonus: 500,
  styleMails: 300,
  expediteurNewsletter: 160,
  metiers: 400,
  materiel: 600,
  disponibilites: 300,
  subject: 240,
  mailDate: 64,
  gmailMessageId: 128,
  titre: 240,
  raison: 600,
  details: 600,
  description: 1000,
  contactNom: 160,
  contactEmail: 160,
  lien: 600,
  mailObjet: 240,
  mailCorps: 5000,
  notes: 2000,
  gmailDraftId: 128,
  rawText: 60000,
} as const;

export type CineasteCategory =
  | 'comediens'
  | 'techniciens'
  | 'materiel'
  | 'financements'
  | 'stages'
  | 'emplois'
  | 'communaute';

export type CastingCategory = CineasteCategory | 'autre';

export const CINEASTE_CATEGORIES: ReadonlyArray<{
  id: CineasteCategory;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'comediens',
    label: 'Comédiens & Castings',
    shortLabel: 'Comédiens',
    description: 'Rôles rémunérés ou bénévoles, voix, silhouettes, théâtre, pub, fiction.',
  },
  {
    id: 'techniciens',
    label: 'Techniciens & Équipe',
    shortLabel: 'Techniciens',
    description: 'Image, son, montage, réalisation, écriture, régie, prod, déco, costume, HMC, VFX.',
  },
  {
    id: 'materiel',
    label: 'Matériel & Location',
    shortLabel: 'Matériel',
    description: 'Recherches et locations de caméras, optiques, lumière, son, accessoires.',
  },
  {
    id: 'financements',
    label: 'Financements & Prod',
    shortLabel: 'Financements',
    description: 'Appels à projets, coproductions, bourses, résidences et financements.',
  },
  {
    id: 'stages',
    label: 'Stages & Formations',
    shortLabel: 'Stages',
    description: 'Ateliers, masterclass, stages pratiques, écoles et formations cinéma.',
  },
  {
    id: 'emplois',
    label: 'Profils disponibles',
    shortLabel: 'Profils',
    description: 'Comédiens et techniciens qui proposent leurs services (utile si tu recrutes).',
  },
  {
    id: 'communaute',
    label: 'Événements & Puces',
    shortLabel: 'Communauté',
    description: 'Projections, festivals, rencontres, entraide et petites annonces.',
  },
];

export const VALID_CATEGORIES = new Set<string>(CINEASTE_CATEGORIES.map((c) => c.id));

export const CATEGORY_LABELS: Record<CastingCategory, string> = {
  comediens: 'Comédiens',
  techniciens: 'Techniciens',
  materiel: 'Matériel',
  financements: 'Financements',
  stages: 'Stages',
  emplois: 'Profils',
  communaute: 'Communauté',
  autre: 'Autre',
};

export type CastingLevel = 'haute' | 'normale' | 'basse';
export type CastingStatus = 'nouveau' | 'brouillon' | 'envoye' | 'refuse' | 'archive';
export type DigestSource = 'adresse' | 'partage' | 'manuel' | 'gmail';

export interface ActorProfileData {
  nom: string;
  telephone: string;
  email: string;
  genre: '' | 'femme' | 'homme';
  rolesGenre: string;
  naissance: string;
  age: number;
  margeAge: number;
  tailleCm: number;
  margeTailleCm: number;
  origine: string;
  physique: string;
  corpulence: string;
  ville: string;
  precisionVille: string;
  zone: string;
  formation: string;
  experience: string;
  pratiques: string;
  langues: string;
  etudes: string;
  portfolio: string;
  photoUrl: string;
  cvUrl: string;
  benevole: boolean;
  benevoleHorsZone: boolean;
  figuration: boolean;
  exclusions: string;
  bonus: string;
  styleMails: string;
  expediteurNewsletter: string;
  seuilScore: number;
  categories: CineasteCategory[];
  metiers: string;
  materiel: string;
  disponibilites: string;
}

export const DEFAULT_PROFILE: ActorProfileData = {
  nom: '',
  telephone: '',
  email: '',
  genre: '',
  rolesGenre: '',
  naissance: '',
  age: 0,
  margeAge: 3,
  tailleCm: 0,
  margeTailleCm: 5,
  origine: '',
  physique: '',
  corpulence: '',
  ville: '',
  precisionVille: '',
  zone: 'Paris / Île-de-France',
  formation: '',
  experience: '',
  pratiques: '',
  langues: '',
  etudes: '',
  portfolio: '',
  photoUrl: '',
  cvUrl: '',
  benevole: true,
  benevoleHorsZone: false,
  figuration: false,
  exclusions: '',
  bonus: '',
  styleMails: 'chaleureux, direct et professionnel',
  expediteurNewsletter: 'cineaste@cineaste.org',
  seuilScore: 35,
  categories: ['comediens', 'techniciens'],
  metiers: '',
  materiel: '',
  disponibilites: '',
};

export interface CastingDigestRecord {
  id: string;
  ownerId: string;
  subject: string;
  mailDate: string;
  source: DigestSource;
  gmailMessageId: string;
  nbDetectees: number;
  nbAnalysees: number;
  nbRetenues: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SharedEditionRecord {
  id: string;
  uploadedBy: string;
  isPublic: boolean;
  subject: string;
  mailDate: string;
  rawText: string;
  nbDetectees: number;
  origin?: 'adresse' | 'partage';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CastingItemRecord {
  id: string;
  ownerId: string;
  digestId: string;
  numero: number;
  titre: string;
  categorie?: CastingCategory;
  niveau: CastingLevel;
  score: number;
  raison: string;
  details: string;
  description: string;
  contactNom: string;
  contactEmail: string;
  lien: string;
  mailObjet: string;
  mailCorps: string;
  statut: CastingStatus;
  notes: string;
  gmailDraftId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function clampStr(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? Math.round(value) : parseInt(String(value ?? ''), 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeCategories(input: unknown): CineasteCategory[] {
  if (!Array.isArray(input)) return ['comediens', 'techniciens'];
  const unique: CineasteCategory[] = [];
  for (const item of input) {
    const val = String(item);
    if (VALID_CATEGORIES.has(val) && !unique.includes(val as CineasteCategory)) {
      unique.push(val as CineasteCategory);
    }
  }
  return unique.length > 0 ? unique.slice(0, 10) : ['comediens', 'techniciens'];
}

export function normalizeCategory(value: unknown): CastingCategory {
  const s = String(value || '').toLowerCase();
  if (VALID_CATEGORIES.has(s)) return s as CineasteCategory;
  if (s.includes('comedi') || s.includes('act')) return 'comediens';
  if (s.includes('tech') || s.includes('equipe') || s.includes('équip')) return 'techniciens';
  if (s.includes('mat') || s.includes('loc')) return 'materiel';
  if (s.includes('finan') || s.includes('prod')) return 'financements';
  if (s.includes('stage') || s.includes('form')) return 'stages';
  if (s.includes('emploi') || s.includes('profil')) return 'emplois';
  if (s.includes('comm') || s.includes('even') || s.includes('évèn') || s.includes('puce')) return 'communaute';
  return 'autre';
}

export function sanitizeProfile(input: Partial<ActorProfileData>): ActorProfileData {
  const genre = input.genre === 'femme' || input.genre === 'homme' ? input.genre : '';
  return {
    nom: clampStr(input.nom, LIMITS.nom),
    telephone: clampStr(input.telephone, LIMITS.telephone),
    email: clampStr(input.email, LIMITS.email),
    genre,
    rolesGenre: clampStr(input.rolesGenre, LIMITS.rolesGenre),
    naissance: clampStr(input.naissance, LIMITS.naissance),
    age: clampInt(input.age, 0, 120, 0),
    margeAge: clampInt(input.margeAge, 0, 30, 3),
    tailleCm: clampInt(input.tailleCm, 0, 260, 0),
    margeTailleCm: clampInt(input.margeTailleCm, 0, 40, 5),
    origine: clampStr(input.origine, LIMITS.origine),
    physique: clampStr(input.physique, LIMITS.physique),
    corpulence: clampStr(input.corpulence, LIMITS.corpulence),
    ville: clampStr(input.ville, LIMITS.ville),
    precisionVille: clampStr(input.precisionVille, LIMITS.precisionVille),
    zone: clampStr(input.zone, LIMITS.zone),
    formation: clampStr(input.formation, LIMITS.formation),
    experience: clampStr(input.experience, LIMITS.experience),
    pratiques: clampStr(input.pratiques, LIMITS.pratiques),
    langues: clampStr(input.langues, LIMITS.langues),
    etudes: clampStr(input.etudes, LIMITS.etudes),
    portfolio: clampStr(input.portfolio, LIMITS.portfolio),
    photoUrl: clampStr(input.photoUrl, LIMITS.photoUrl),
    cvUrl: clampStr(input.cvUrl, LIMITS.cvUrl),
    benevole: input.benevole !== false,
    benevoleHorsZone: Boolean(input.benevoleHorsZone),
    figuration: Boolean(input.figuration),
    exclusions: clampStr(input.exclusions, LIMITS.exclusions),
    bonus: clampStr(input.bonus, LIMITS.bonus),
    styleMails: clampStr(input.styleMails, LIMITS.styleMails) || DEFAULT_PROFILE.styleMails,
    expediteurNewsletter: clampStr(input.expediteurNewsletter, LIMITS.expediteurNewsletter) || 'cineaste@cineaste.org',
    seuilScore: clampInt(input.seuilScore, 1, 100, 35),
    categories: sanitizeCategories(input.categories),
    metiers: clampStr(input.metiers, LIMITS.metiers),
    materiel: clampStr(input.materiel, LIMITS.materiel),
    disponibilites: clampStr(input.disponibilites, LIMITS.disponibilites),
  };
}

export function computeAge(profile: Pick<ActorProfileData, 'naissance' | 'age'>): number {
  const match = String(profile.naissance || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return profile.age || 0;
  const now = new Date();
  let age = now.getFullYear() - parseInt(match[1], 10);
  const monthDiff = now.getMonth() + 1 - parseInt(match[2], 10);
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < parseInt(match[3], 10))) age--;
  return age > 0 && age < 120 ? age : profile.age || 0;
}

export function formatHeight(cm: number): string {
  if (!cm || cm <= 0) return '';
  return `${Math.floor(cm / 100)}m${String(cm % 100).padStart(2, '0')}`;
}

export function buildSignature(profile: ActorProfileData): string {
  return [profile.nom, profile.telephone, profile.email].filter(Boolean).join('\n');
}

export function buildFullEmailBody(profile: ActorProfileData, rawBody: string): string {
  let body = String(rawBody || '').replace(/\\n/g, '\n').trim();
  if (profile.portfolio) {
    if (/\[PORTFOLIO\]/i.test(body)) {
      body = body.replace(/\[PORTFOLIO\]/gi, profile.portfolio);
    } else if (!body.includes(profile.portfolio)) {
      body += `\n\nPortfolio / bande démo : ${profile.portfolio}`;
    }
  } else {
    body = body.replace(/[ \t]*\[PORTFOLIO\]/gi, '');
  }
  const links: string[] = [];
  if (profile.photoUrl && !body.includes(profile.photoUrl)) links.push(`Photo : ${profile.photoUrl}`);
  if (profile.cvUrl && !body.includes(profile.cvUrl)) links.push(`CV : ${profile.cvUrl}`);
  if (links.length > 0) {
    body += `\n\n${links.join('\n')}`;
  }
  const sig = buildSignature(profile);
  if (sig && !body.includes(profile.nom || '\u0000')) {
    body += `\n\n${sig}`;
  }
  return body.slice(0, LIMITS.mailCorps);
}

export function profileMissingFields(profile: ActorProfileData): string[] {
  const missing: string[] = [];
  if (!profile.nom.trim()) missing.push('Prénom et nom');
  if (!profile.categories || profile.categories.length === 0) missing.push('Au moins une rubrique cineaste.org');
  if (!profile.metiers.trim() && !profile.materiel.trim() && !profile.genre && !profile.rolesGenre.trim()) {
    missing.push('Ton métier, ton profil de jeu ou ton matériel');
  }
  return missing;
}

export function createSafeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}
