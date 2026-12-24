import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import { htmlToStructuredText, parseNewsletter } from './src/lib/newsletterParser.ts';
import type { ParsedAnnouncement } from './src/lib/newsletterParser.ts';
import {
  buildFullEmailBody,
  CATEGORY_LABELS,
  clampInt,
  clampStr,
  computeAge,
  formatHeight,
  LIMITS,
  normalizeCategory,
  sanitizeProfile,
} from './src/shared/types.ts';
import type { ActorProfileData, CastingCategory, CastingLevel } from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const app = express();
app.use(
  express.json({
    limit: '4mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
    },
  }),
);
app.use(express.urlencoded({ extended: true, limit: '4mb' }));

// --- Shared Public Newsletter Storage (plain-text editions only, zero PII) ---
const INBOUND_DATA_DIR = path.join(__dirname, 'data');
const INBOUND_FILE = path.join(INBOUND_DATA_DIR, 'inbound-editions.json');
const MAX_INBOUND_EDITIONS = 30;
const SHARE_RATE_WINDOW_MS = 10 * 60 * 1000;
const SHARE_RATE_MAX = 10;
const shareHitsByIp = new Map<string, number[]>();

interface StoredInboundEdition {
  id: string;
  subject: string;
  mailDate: string;
  rawText: string;
  nbDetectees: number;
  origin?: 'adresse' | 'partage';
  createdAtMs: number;
  dedupeKey: string;
}

function isShareRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (shareHitsByIp.get(ip) || []).filter((ts) => now - ts < SHARE_RATE_WINDOW_MS);
  if (recent.length >= SHARE_RATE_MAX) {
    shareHitsByIp.set(ip, recent);
    return true;
  }
  recent.push(now);
  shareHitsByIp.set(ip, recent);
  return false;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function readInboundEditions(): Promise<StoredInboundEdition[]> {
  try {
    const raw = await fs.readFile(INBOUND_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredInboundEdition[]) : [];
  } catch {
    return [];
  }
}

async function writeInboundEditions(list: StoredInboundEdition[]): Promise<void> {
  await fs.mkdir(INBOUND_DATA_DIR, { recursive: true });
  const tmpPath = `${INBOUND_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(list.slice(0, MAX_INBOUND_EDITIONS)), 'utf8');
  await fs.rename(tmpPath, INBOUND_FILE);
}

function extractRfc822(raw: string): { subject: string; date: string; from: string; text: string; html: string } {
  const sepIdx = raw.search(/\r?\n\r?\n/);
  const headersBlock = sepIdx >= 0 ? raw.slice(0, sepIdx) : '';
  const bodyBlock = sepIdx >= 0 ? raw.slice(sepIdx).trim() : raw;
  const unfolded = headersBlock.replace(/\r?\n[ \t]+/g, ' ');
  const getHeader = (name: string): string => {
    const re = new RegExp(`^${name}:\\s*(.+)$`, 'im');
    const m = unfolded.match(re);
    return m ? m[1].trim() : '';
  };
  const looksHtml = /<\s*(html|body|div|table|p|br)\b/i.test(bodyBlock);
  return {
    subject: getHeader('Subject'),
    date: getHeader('Date'),
    from: getHeader('From'),
    text: looksHtml ? '' : bodyBlock,
    html: looksHtml ? bodyBlock : '',
  };
}

async function saveEditionRecord(input: {
  subject: string;
  mailDate: string;
  plainText: string;
  origin: 'adresse' | 'partage';
}): Promise<{ duplicate: boolean; entry?: StoredInboundEdition }> {
  const parsed = parseNewsletter(input.plainText, '');
  const dedupeKey = crypto
    .createHash('sha256')
    .update(`${input.subject}|${input.mailDate}|${input.plainText.slice(0, 600)}`)
    .digest('hex')
    .slice(0, 24);

  const existing = await readInboundEditions();
  if (existing.some((e) => e.dedupeKey === dedupeKey)) {
    return { duplicate: true };
  }

  const entry: StoredInboundEdition = {
    id: `${input.origin === 'adresse' ? 'inb' : 'shr'}_${Date.now().toString(36)}_${crypto
      .randomBytes(4)
      .toString('hex')}`,
    subject: input.subject,
    mailDate: input.mailDate,
    rawText: input.plainText,
    nbDetectees: clampInt(parsed.nbDetectees, 0, 1000, 0),
    origin: input.origin,
    createdAtMs: Date.now(),
    dedupeKey,
  };

  await writeInboundEditions([entry, ...existing]);
  return { duplicate: false, entry };
}

// --- Analysis Quota Store (prevents exceeding free-tier API limits) ---
const QUOTA_FILE = path.join(INBOUND_DATA_DIR, 'analyze-quota.json');
const MAX_DAILY_ANALYSES = Math.max(1, Number(process.env.MAX_DAILY_ANALYSES) || 15);
const MAX_USER_WEEKLY_ANALYSES = Math.max(1, Number(process.env.MAX_USER_WEEKLY_ANALYSES) || 5);
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const inFlightAnalyses = new Set<string>();

interface QuotaRecord {
  uid: string;
  editionKey: string;
  ts: number;
}

async function readQuotaRecords(): Promise<QuotaRecord[]> {
  try {
    const raw = await fs.readFile(QUOTA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QuotaRecord[]) : [];
  } catch {
    return [];
  }
}

async function writeQuotaRecords(list: QuotaRecord[]): Promise<void> {
  await fs.mkdir(INBOUND_DATA_DIR, { recursive: true });
  const cutoff = Date.now() - 45 * DAY_MS;
  const pruned = list.filter((r) => r.ts >= cutoff).slice(-2000);
  const tmpPath = `${QUOTA_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(pruned), 'utf8');
  await fs.rename(tmpPath, QUOTA_FILE);
}

async function verifyAuthenticatedUser(req: Request): Promise<string | null> {
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      },
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || !user.emailVerified) return null;
    return user.localId;
  } catch {
    return null;
  }
}

function computeEditionKey(subject: string, mailDate: string, rawText: string, rawHtml: string): string {
  const sample = (rawText || rawHtml).replace(/\s+/g, ' ').trim().slice(0, 600);
  return crypto
    .createHash('sha256')
    .update(`${subject.trim().toLowerCase()}|${mailDate.trim()}|${sample}`)
    .digest('hex')
    .slice(0, 24);
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('La clé GEMINI_API_KEY est manquante côté serveur.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function buildCriteriaText(profile: ActorProfileData): string {
  const wantsComediens = profile.categories.includes('comediens');
  const wantsTech = profile.categories.includes('techniciens');
  const age = computeAge(profile);
  const rules: string[] = [];

  rules.push(
    `Annonce hors des rubriques suivies par l'utilisateur (${profile.categories.map((c) => CATEGORY_LABELS[c]).join(', ')}).`,
  );

  if (wantsComediens) {
    const roleLabel =
      profile.rolesGenre ||
      (profile.genre === 'femme'
        ? 'rôle féminin (ou sans genre précisé)'
        : profile.genre === 'homme'
        ? 'rôle masculin (ou sans genre précisé)'
        : 'rôle compatible');
    rules.push(
      `Pour une annonce comédien uniquement : aucun ${roleLabel}${
        age ? ` jouable entre ${Math.max(1, age - profile.margeAge)} et ${age + profile.margeAge} ans` : ''
      }, ou physique/taille explicitement incompatible${
        profile.tailleCm
          ? ` (hors ${formatHeight(profile.tailleCm - profile.margeTailleCm)} – ${formatHeight(
              profile.tailleCm + profile.margeTailleCm,
            )})`
          : ''
      }. Une information absente n'écarte jamais.`,
    );
    if (!profile.figuration) {
      rules.push('Pour une annonce comédien uniquement : simple figuration ou silhouette sans texte.');
    }
  }

  if (wantsTech && profile.metiers) {
    rules.push(
      `Pour une annonce technicien/équipe : poste sans rapport avec les métiers / compétences indiqués (${profile.metiers}).`,
    );
  }

  if (!profile.benevole) {
    rules.push('Projet bénévole sans rémunération ni défraiement (sauf stages, matériel, financements ou événements).');
  } else if (!profile.benevoleHorsZone && profile.zone) {
    rules.push(`Projet bénévole situé clairement hors de ${profile.zone} (ni rémunération ni défraiement).`);
  }

  rules.push('Date limite de candidature ou date de tournage / événement déjà passée.');

  if (profile.exclusions) {
    rules.push(`Contenu explicitement refusé par le profil : ${profile.exclusions}.`);
  }

  return rules.map((r, i) => `${i + 1}. ${r}`).join('\n');
}

function buildProfileSummary(profile: ActorProfileData): string {
  const age = computeAge(profile);
  const categoriesTxt = profile.categories.map((c) => CATEGORY_LABELS[c]).join(', ');
  return [
    `- Nom : ${profile.nom}`,
    `- Rubriques suivies sur cineaste.org : ${categoriesTxt}`,
    profile.metiers ? `- Métiers / postes / activités : ${profile.metiers}` : '',
    profile.materiel ? `- Matériel possédé, proposé ou recherché : ${profile.materiel}` : '',
    profile.disponibilites ? `- Disponibilités : ${profile.disponibilites}` : '',
    profile.categories.includes('comediens')
      ? `- Profil jeu / casting : ${[
          profile.genre === 'femme' ? 'Femme' : profile.genre === 'homme' ? 'Homme' : '',
          profile.rolesGenre,
          age ? `${age} ans` : '',
          profile.origine,
          profile.tailleCm ? formatHeight(profile.tailleCm) : '',
          profile.physique,
          profile.corpulence,
        ]
          .filter(Boolean)
          .join(', ') || 'non précisé'}`
      : '',
    profile.ville ? `- Lieu : ${profile.ville}${profile.precisionVille ? ` (${profile.precisionVille})` : ''}` : '',
    profile.zone ? `- Zone privilégiée : ${profile.zone}` : '',
    profile.formation ? `- Formation : ${profile.formation}` : '',
    profile.experience ? `- Expérience réelle (seuls crédits autorisés) : ${profile.experience}` : '',
    profile.pratiques ? `- Compétences / talents / logiciels : ${profile.pratiques}` : '',
    profile.langues ? `- Langues : ${profile.langues}` : '',
    profile.etudes ? `- Études : ${profile.etudes}` : '',
    profile.benevole
      ? `- Conditions acceptées : rémunéré, frais couverts et bénévole${profile.benevoleHorsZone || !profile.zone ? '' : ` (bénévole surtout en ${profile.zone})`}.`
      : '- Conditions acceptées : rémunéré et frais couverts en priorité (bénévole écarté).',
    profile.bonus ? `- Bonus recherchés : ${profile.bonus}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

const ANGLES = [
  'un détail précis du projet ou de l’annonce qui donne envie',
  'ce que le profil apporte concrètement, en une phrase directe',
  'une question courte et pertinente sur le projet ou l’organisation',
  'une touche chaleureuse liée à l’univers du projet',
  'le lien direct avec une compétence, un matériel ou une expérience du profil',
  'la disponibilité et la motivation pour échanger rapidement',
];

interface DraftedResult {
  numero: number;
  titre: string;
  categorie: CastingCategory;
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
}

function normalizeLevel(value: unknown): CastingLevel {
  const s = String(value || '').toLowerCase();
  if (s === 'haute' || s === 'remunere' || s === 'rémunéré') return 'haute';
  if (s === 'normale' || s === 'frais' || s === 'defraiement') return 'normale';
  return 'basse';
}

function verifiedEmail(candidate: unknown, unit: ParsedAnnouncement): string {
  const s = String(candidate || '').trim().toLowerCase();
  if (s && unit.emails.some((e) => e.toLowerCase() === s)) {
    return unit.emails.find((e) => e.toLowerCase() === s) || '';
  }
  return unit.emails.length === 1 ? unit.emails[0] : '';
}

function verifiedLink(candidate: unknown, unit: ParsedAnnouncement): string {
  const s = String(candidate || '').trim();
  if (s && unit.links.some((l) => l === s)) return s;
  const m = s.match(/lien\s*(\d+)/i);
  if (m && unit.links[parseInt(m[1], 10) - 1]) return unit.links[parseInt(m[1], 10) - 1];
  return unit.links[0] || '';
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.get('/api/inbound-config', (_req: Request, res: Response) => {
  const address = String(process.env.INBOUND_EMAIL_ADDRESS || '').trim();
  const hasSecret = Boolean(String(process.env.INBOUND_WEBHOOK_SECRET || '').trim());
  res.json({
    address: address || null,
    configured: Boolean(address && hasSecret),
    webhookPath: '/api/inbound-email',
  });
});

app.get('/api/inbound-editions', async (_req: Request, res: Response) => {
  const list = await readInboundEditions();
  res.json({
    editions: list.map((ed) => ({
      id: ed.id,
      uploadedBy: ed.origin === 'adresse' ? 'inbound' : 'public',
      isPublic: true,
      subject: ed.subject,
      mailDate: ed.mailDate,
      rawText: ed.rawText,
      nbDetectees: ed.nbDetectees,
      origin: ed.origin || 'adresse',
      createdAtMs: ed.createdAtMs,
    })),
  });
});

app.post('/api/shared-editions', async (req: Request, res: Response) => {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown')
    .split(',')[0]
    .trim();
  if (isShareRateLimited(ip)) {
    res.status(429).json({ error: 'Trop d’ajouts récents. Réessaie dans quelques minutes.' });
    return;
  }
  try {
    const payload = (req.body || {}) as {
      subject?: unknown;
      mailDate?: unknown;
      rawText?: unknown;
    };
    const rawIn = String(payload.rawText || '');
    const looksHtml = /<\s*(html|body|div|p|br|table)\b/i.test(rawIn);
    const plainText = (looksHtml ? htmlToStructuredText(rawIn).text : rawIn)
      .replace(/\r\n?/g, '\n')
      .trim()
      .slice(0, LIMITS.rawText);

    if (plainText.length < 40) {
      res.status(400).json({ error: 'Contenu trop court pour une newsletter.' });
      return;
    }

    const subject = clampStr(
      payload.subject || `Newsletter du ${new Date().toLocaleDateString('fr-FR')}`,
      LIMITS.subject,
    );
    const mailDate = clampStr(
      payload.mailDate || new Date().toISOString().slice(0, 10),
      LIMITS.mailDate,
    );

    const result = await saveEditionRecord({ subject, mailDate, plainText, origin: 'partage' });
    if (result.duplicate || !result.entry) {
      res.status(200).json({ ok: true, duplicate: true });
      return;
    }
    res.status(201).json({
      ok: true,
      edition: {
        id: result.entry.id,
        uploadedBy: 'public',
        isPublic: true,
        subject: result.entry.subject,
        mailDate: result.entry.mailDate,
        rawText: result.entry.rawText,
        nbDetectees: result.entry.nbDetectees,
        origin: 'partage' as const,
        createdAtMs: result.entry.createdAtMs,
      },
    });
  } catch (err) {
    console.error('Shared edition error:', err);
    res.status(500).json({ error: 'Impossible de partager cette édition.' });
  }
});

function verifySvixSignature(
  rawBody: string,
  headers: Request['headers'],
  webhookSecret: string,
): boolean {
  const svixId = String(headers['svix-id'] || '').trim();
  const svixTimestamp = String(headers['svix-timestamp'] || '').trim();
  const svixSignature = String(headers['svix-signature'] || '').trim();
  if (!svixId || !svixTimestamp || !svixSignature) return false;
  if (!webhookSecret.startsWith('whsec_')) return false;

  const tsNum = parseInt(svixTimestamp, 10);
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    return false;
  }
  const secretPart = webhookSecret.slice('whsec_'.length);
  const secretBytes = Buffer.from(secretPart, 'base64');
  const signedContent = `${svixId}.${svixTimestamp}.${rawBody}`;
  const expectedB64 = crypto
    .createHmac('sha256', secretBytes)
    .update(signedContent)
    .digest('base64');
  const expectedBuf = Buffer.from(expectedB64, 'utf8');

  return svixSignature.split(' ').some((entry) => {
    const [version, sigVal] = entry.split(',');
    if (version !== 'v1' || !sigVal) return false;
    const receivedBuf = Buffer.from(sigVal, 'utf8');
    if (receivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, receivedBuf);
  });
}

app.post('/api/inbound-email', async (req: Request, res: Response) => {
  const expectedSecret = String(process.env.INBOUND_WEBHOOK_SECRET || '').trim();
  if (!expectedSecret) {
    res.status(503).json({ error: 'Réception par adresse dédiée non configurée.' });
    return;
  }

  const rawBody = (req as Request & { rawBody?: string }).rawBody || '';
  const hasSvixHeaders = Boolean(req.headers['svix-id'] && req.headers['svix-signature']);
  if (hasSvixHeaders) {
    if (!verifySvixSignature(rawBody, req.headers, expectedSecret)) {
      res.status(401).json({ error: 'Signature Resend/Svix invalide.' });
      return;
    }
  } else {
    const headerSecret = String(req.headers['x-webhook-secret'] || '').trim();
    const authHeader = String(req.headers.authorization || '').trim();
    const bearerSecret = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const providedSecret = headerSecret || bearerSecret;
    if (!providedSecret || !timingSafeEqualStr(providedSecret, expectedSecret)) {
      res.status(401).json({ error: 'Signature webhook invalide.' });
      return;
    }
  }

  try {
    const payload = (req.body || {}) as Record<string, unknown>;
    let sender = '';
    let rawTextIn = '';
    let rawHtmlIn = '';
    let subjectIn = '';
    let mailDateIn = '';

    // Native Resend Inbound webhook: event.type === 'email.received'
    if (payload.type === 'email.received' && payload.data && typeof payload.data === 'object') {
      const data = payload.data as Record<string, unknown>;
      const emailId = String(data.email_id || '').trim();
      const resendKey = String(process.env.RESEND_API_KEY || '').trim();
      if (!emailId || !resendKey) {
        res.status(503).json({
          error: 'RESEND_API_KEY manquante pour récupérer le contenu de l’e-mail reçu.',
        });
        return;
      }
      sender = String(data.from || '').trim().toLowerCase();
      subjectIn = String(data.subject || '');
      mailDateIn = String(data.created_at || '');

      const emailResp = await fetch(
        `https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`,
        {
          headers: { Authorization: `Bearer ${resendKey}` },
        },
      );
      if (!emailResp.ok) {
        res.status(502).json({ error: 'Impossible de lire le mail reçu depuis Resend.' });
        return;
      }
      const received = (await emailResp.json()) as {
        from?: string;
        subject?: string;
        created_at?: string;
        text?: string | null;
        html?: string | null;
      };
      sender = String(received.from || sender).trim().toLowerCase();
      subjectIn = String(received.subject || subjectIn);
      mailDateIn = String(received.created_at || mailDateIn);
      rawTextIn = String(received.text || '');
      rawHtmlIn = String(received.html || '');
    } else if (payload.type && typeof payload.type === 'string') {
      // Acknowledge other Resend webhook event types cleanly
      res.status(200).json({ ok: true, ignored: payload.type });
      return;
    } else {
      const rawMime = typeof payload.raw === 'string' ? payload.raw : '';
      const fromMime = rawMime ? extractRfc822(rawMime) : null;
      sender = String(payload.from || payload.sender || fromMime?.from || '').trim().toLowerCase();
      rawTextIn = String(payload.text || payload['body-plain'] || payload.TextBody || fromMime?.text || '');
      rawHtmlIn = String(payload.html || payload['body-html'] || payload.HtmlBody || fromMime?.html || '');
      subjectIn = String(payload.subject || payload.Subject || fromMime?.subject || '');
      mailDateIn = String(payload.date || payload.Date || fromMime?.date || '');
    }

    const allowedSender = String(process.env.INBOUND_ALLOWED_SENDER || '').trim().toLowerCase();
    if (allowedSender && !sender.includes(allowedSender)) {
      res.status(403).json({ error: 'Expéditeur non autorisé.' });
      return;
    }

    const htmlConverted = rawHtmlIn ? htmlToStructuredText(rawHtmlIn).text : '';
    const plainText = (rawTextIn.trim().length >= htmlConverted.length * 0.5 ? rawTextIn : htmlConverted)
      .replace(/\r\n?/g, '\n')
      .trim()
      .slice(0, LIMITS.rawText);

    if (!plainText) {
      res.status(400).json({ error: 'Contenu vide.' });
      return;
    }

    const subject = clampStr(
      subjectIn || `Newsletter du ${new Date().toLocaleDateString('fr-FR')}`,
      LIMITS.subject,
    );
    const mailDate = clampStr(
      mailDateIn.trim() || new Date().toISOString().slice(0, 10),
      LIMITS.mailDate,
    );

    const result = await saveEditionRecord({ subject, mailDate, plainText, origin: 'adresse' });
    if (result.duplicate || !result.entry) {
      res.status(200).json({ ok: true, duplicate: true });
      return;
    }
    res.status(201).json({ ok: true, id: result.entry.id, nbDetectees: result.entry.nbDetectees });
  } catch (err) {
    console.error('Inbound email error:', err);
    res.status(500).json({ error: 'Impossible d’enregistrer cette édition.' });
  }
});

app.post('/api/analyze', async (req: Request, res: Response) => {
  let lockKey: string | null = null;
  try {
    const uid = await verifyAuthenticatedUser(req);
    if (!uid) {
      res.status(401).json({ error: 'Connecte-toi avec une adresse confirmée pour lancer le tri.' });
      return;
    }

    const body = req.body as {
      profile?: Partial<ActorProfileData>;
      rawText?: string;
      rawHtml?: string;
      subject?: string;
      mailDate?: string;
    };

    const rawText = String(body.rawText || '');
    const rawHtml = String(body.rawHtml || '');
    if (!rawText.trim() && !rawHtml.trim()) {
      res.status(400).json({ error: 'Aucun contenu de newsletter à analyser.' });
      return;
    }

    const profile = sanitizeProfile(body.profile || {});
    if (!profile.nom) {
      res.status(400).json({ error: 'Renseigne ton prénom et ton nom dans Mon profil avant de lancer le tri.' });
      return;
    }

    const subject = clampStr(body.subject || 'Newsletter cineaste.org', LIMITS.subject);
    const mailDate = clampStr(body.mailDate || new Date().toISOString().slice(0, 10), LIMITS.mailDate);
    const editionKey = computeEditionKey(subject, mailDate, rawText, rawHtml);
    lockKey = `${uid}:${editionKey}`;

    if (inFlightAnalyses.has(lockKey)) {
      res.status(409).json({ error: 'Une analyse de cette édition est déjà en cours pour ton profil.' });
      return;
    }

    const now = Date.now();
    const records = await readQuotaRecords();
    if (records.some((r) => r.uid === uid && r.editionKey === editionKey)) {
      res.status(409).json({
        error: 'Tu as déjà analysé cette édition pour ton profil. La prochaine newsletter débloquera une nouvelle analyse.',
      });
      return;
    }
    const userWeeklyCount = records.filter((r) => r.uid === uid && now - r.ts < WEEK_MS).length;
    if (userWeeklyCount >= MAX_USER_WEEKLY_ANALYSES) {
      res.status(429).json({
        error: `Limite atteinte (${MAX_USER_WEEKLY_ANALYSES} analyses sur 7 jours pour ce compte).`,
      });
      return;
    }
    const globalDailyCount = records.filter((r) => now - r.ts < DAY_MS).length;
    if (globalDailyCount >= MAX_DAILY_ANALYSES) {
      res.status(429).json({
        error: 'Le plafond gratuit du jour est atteint pour tout le site. Réessaie demain.',
      });
      return;
    }

    const parsed = parseNewsletter(rawText, rawHtml, profile.categories);
    if (parsed.units.length === 0) {
      res.json({
        nbDetectees: parsed.nbDetectees,
        nbAnalysees: 0,
        nbRetenues: 0,
        mode: parsed.mode,
        items: [],
      });
      return;
    }

    inFlightAnalyses.add(lockKey);

    const ai = getGeminiClient();
    const today = body.mailDate ? String(body.mailDate).slice(0, 32) : new Date().toISOString().slice(0, 10);
    const profileSummary = buildProfileSummary(profile);
    const criteriaText = buildCriteriaText(profile);

    // --- Pass 1: triage scoring across all chosen cineaste.org categories ---
    let selectedUnits: Array<{ unit: ParsedAnnouncement; score: number }> = [];

    if (parsed.mode === 'structure') {
      const triageInput = parsed.units
        .map((u) => `### ${u.numero} (${u.category} — ${u.section || 'annonce'})\n${u.texte.slice(0, 2000)}`)
        .join('\n\n');

      const triageInteraction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction: [
          'Tu tries toutes les annonces pertinentes de la newsletter cineaste.org pour cet utilisateur du milieu cinéma / audiovisuel.',
          'Tu ne rédiges rien : tu attribues un score de 0 à 100 à chaque annonce.',
          '',
          'PROFIL',
          profileSummary,
          '',
          "SCORE 0 dès qu'UN de ces motifs d'exclusion est clairement vrai :",
          criteriaText,
          '',
          'SCORE 1 à 100 pour les autres : adéquation au profil, intérêt de l’opportunité, rémunéré > frais couverts > bénévole / info.',
          'Si un critère est absent ou flou, n’écarte pas : donne un score modéré.',
          `Date de référence : ${today}.`,
        ].join('\n'),
        input: triageInput,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              scores: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    numero: { type: 'integer' },
                    score: { type: 'integer' },
                  },
                  required: ['numero', 'score'],
                },
              },
            },
            required: ['scores'],
          },
        },
      });

      const triageRaw = JSON.parse(triageInteraction.output_text?.trim() || '{"scores":[]}') as {
        scores?: Array<{ numero: number; score: number }>;
      };
      const scoreMap = new Map<number, number>();
      for (const entry of triageRaw.scores || []) {
        scoreMap.set(Number(entry.numero), clampInt(entry.score, 0, 100, 0));
      }
      selectedUnits = parsed.units
        .map((unit) => ({ unit, score: scoreMap.get(unit.numero) ?? 0 }))
        .filter((x) => x.score >= profile.seuilScore)
        .sort((a, b) => b.score - a.score)
        .slice(0, 22);
    } else {
      selectedUnits = parsed.units.map((unit) => ({ unit, score: 60 }));
    }

    if (selectedUnits.length === 0) {
      res.json({
        nbDetectees: parsed.nbDetectees,
        nbAnalysees: parsed.units.length,
        nbRetenues: 0,
        mode: parsed.mode,
        items: [],
      });
      return;
    }

    // --- Pass 2: tailored outreach email for each matched announcement ---
    const isBloc = parsed.mode === 'blocs';
    const draftInput = selectedUnits
      .map(
        ({ unit, score }, i) =>
          `### ${isBloc ? `BLOC ${unit.numero}` : unit.numero} (catégorie : ${unit.category}) — angle : ${ANGLES[i % ANGLES.length]}${
            isBloc ? '' : ` (score tri : ${score}/100)`
          }\n${unit.texte.slice(0, 3400)}\nEmails détectés : ${unit.emails.join(', ') || 'aucun'}\nLiens détectés : ${unit.links.join(', ') || 'aucun'}`,
      )
      .join('\n\n');

    const draftInteraction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction: [
        `Tu es l'assistant personnel de ${profile.nom} pour ses opportunités sur cineaste.org.`,
        isBloc
          ? "Tu reçois des extraits de newsletter cineaste.org : repère les annonces utiles pour ce profil (comédien, technicien, matériel, financement, stage, recrutement ou événement) et prépare une fiche + un mail adapté pour chacune."
          : 'Tu reçois des annonces présélectionnées de cineaste.org : vérifie leur pertinence puis prépare une fiche + un mail adapté et unique pour chacune.',
        '',
        'PROFIL',
        profileSummary,
        '',
        "CRITÈRES D'EXCLUSION",
        criteriaText,
        '',
        'CATÉGORIE ("categorie")',
        'Choisis exactement une valeur parmi : comediens, techniciens, materiel, financements, stages, emplois, communaute, autre.',
        '',
        'NIVEAU ("niveau")',
        '- "haute" = rémunéré (cachet, salaire, rémunération, prestation payée)',
        '- "normale" = frais couverts (défraiement, transport, repas, hébergement)',
        '- "basse" = bénévole, entraide, information, stage ou non précisé',
        '',
        'RÈGLES POUR CHAQUE MAIL (objet + corps)',
        '- Adapte le mail au type d’annonce : candidature comédien, proposition technicien, demande/offre de matériel, prise de contact financement/coproduction, inscription stage/événement ou prise de contact avec un candidat.',
        '- Chaque mail est unique : varie l’accroche selon l’angle indiqué.',
        "- INTERDIT : « Je me permets de vous contacter », « Suite à votre annonce ».",
        `- Ton : ${profile.styleMails}.`,
        '- Longueur : 70 à 140 mots. Appuie-toi sur des détails précis de l’annonce.',
        '- N’invente JAMAIS de crédits, de rôles, de matériel ou de diplômes.',
        profile.portfolio ? '- Insère le marqueur [PORTFOLIO] à l’endroit naturel pour le lien portfolio / bande démo / site.' : '',
        '- Termine par la formule de politesse, SANS signature (le code ajoute nom, téléphone et email automatiquement).',
        '- Utilise exactement l’email de contact présent dans "Emails détectés" si disponible.',
        `Date de référence : ${today}.`,
      ]
        .filter(Boolean)
        .join('\n'),
      input: draftInput,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            annonces: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  numero: { type: 'integer' },
                  titre: { type: 'string' },
                  categorie: {
                    type: 'string',
                    enum: ['comediens', 'techniciens', 'materiel', 'financements', 'stages', 'emplois', 'communaute', 'autre'],
                  },
                  niveau: { type: 'string', enum: ['haute', 'normale', 'basse'] },
                  score: { type: 'integer' },
                  raison: { type: 'string' },
                  details: { type: 'string' },
                  description: { type: 'string' },
                  contactNom: { type: 'string' },
                  contactEmail: { type: 'string' },
                  lien: { type: 'string' },
                  mailObjet: { type: 'string' },
                  mailCorps: { type: 'string' },
                },
                required: [
                  'numero',
                  'titre',
                  'categorie',
                  'niveau',
                  'score',
                  'raison',
                  'details',
                  'description',
                  'contactEmail',
                  'mailObjet',
                  'mailCorps',
                ],
              },
            },
          },
          required: ['annonces'],
        },
      },
    });

    const draftParsed = JSON.parse(draftInteraction.output_text?.trim() || '{"annonces":[]}') as {
      annonces?: Array<Record<string, unknown>>;
    };

    const unitByNum = new Map<number, ParsedAnnouncement>();
    for (const { unit } of selectedUnits) unitByNum.set(unit.numero, unit);
    const fallbackUnit = selectedUnits[0].unit;

    const allSourceUnit: ParsedAnnouncement = {
      numero: 0,
      titre: '',
      section: '',
      category: 'autre',
      texte: parsed.units.map((u) => u.texte).join('\n'),
      emails: [...new Set(parsed.units.flatMap((u) => u.emails))],
      links: [...new Set(parsed.units.flatMap((u) => u.links))],
      raw: true,
    };

    const items: DraftedResult[] = (draftParsed.annonces || [])
      .map((raw, idx) => {
        const numero = clampInt(raw.numero, 0, 99999, idx + 1);
        const unit = isBloc ? allSourceUnit : (unitByNum.get(numero) || fallbackUnit);
        const score = clampInt(raw.score, 1, 100, 50);
        if (score < profile.seuilScore && !isBloc) return null;
        const categorie = isBloc
          ? normalizeCategory(raw.categorie)
          : (unit.category !== 'autre' ? unit.category : normalizeCategory(raw.categorie));
        return {
          numero,
          titre: clampStr(raw.titre || unit.titre || `Annonce ${numero}`, LIMITS.titre),
          categorie,
          niveau: normalizeLevel(raw.niveau),
          score,
          raison: clampStr(raw.raison, LIMITS.raison),
          details: clampStr(raw.details, LIMITS.details),
          description: clampStr(raw.description, LIMITS.description),
          contactNom: clampStr(raw.contactNom, LIMITS.contactNom),
          contactEmail: clampStr(verifiedEmail(raw.contactEmail, unit), LIMITS.contactEmail),
          lien: clampStr(verifiedLink(raw.lien, unit), LIMITS.lien),
          mailObjet: clampStr(raw.mailObjet || `Contact – ${raw.titre || unit.titre}`, LIMITS.mailObjet),
          mailCorps: buildFullEmailBody(profile, String(raw.mailCorps || '')),
        };
      })
      .filter((x): x is DraftedResult => x !== null)
      .sort((a, b) => {
        const order: Record<CastingLevel, number> = { haute: 0, normale: 1, basse: 2 };
        return order[a.niveau] - order[b.niveau] || b.score - a.score;
      });

    const latestRecords = await readQuotaRecords();
    latestRecords.push({ uid, editionKey, ts: Date.now() });
    await writeQuotaRecords(latestRecords);

    res.json({
      nbDetectees: parsed.nbDetectees,
      nbAnalysees: parsed.units.length,
      nbRetenues: items.length,
      mode: parsed.mode,
      items,
    });
  } catch (err) {
    console.error('Analyze error:', err);
    const message = err instanceof Error ? err.message : 'Erreur lors de l’analyse de la newsletter.';
    res.status(500).json({ error: message });
  } finally {
    if (lockKey) inFlightAnalyses.delete(lockKey);
  }
});

// Serve legacy Apps Script files for anyone who wants them
app.get(['/CINEASTE.gs', '/Profil.gs'], (req: Request, res: Response) => {
  const filename = path.basename(req.path);
  res.type('text/plain; charset=utf-8');
  res.sendFile(path.join(__dirname, filename));
});

async function start(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    // Vite 8 injects /@vite/client even with hmr/ws disabled, which still attempts a WebSocket connection.
    // Serve a WebSocket-free client shim so CSS injection works without console errors in iframe previews.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const [pathname, hash] = url.split('#');
  const [p, search] = pathname.split('?');
  return p + '?' + queryToInject + (search ? '&' + search : '') + (hash ? '#' + hash : '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Cinéaste Digest running at http://${HOST}:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
