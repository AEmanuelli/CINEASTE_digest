import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  clampInt,
  clampStr,
  createSafeId,
  DEFAULT_PROFILE,
  LIMITS,
  sanitizeProfile,
  type ActorProfileData,
  type CastingCategory,
  type CastingDigestRecord,
  type CastingItemRecord,
  type CastingLevel,
  type CastingStatus,
  type DigestSource,
  type SharedEditionRecord,
  normalizeCategory,
} from '../shared/types';

export async function ensureUserAccount(uid: string): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchActorProfile(uid: string): Promise<ActorProfileData> {
  const path = `users/${uid}/private/profile`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'profile'));
    if (!snap.exists()) return { ...DEFAULT_PROFILE };
    return sanitizeProfile(snap.data() as Partial<ActorProfileData>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveActorProfile(uid: string, input: ActorProfileData): Promise<ActorProfileData> {
  const path = `users/${uid}/private/profile`;
  const clean = sanitizeProfile(input);
  await ensureUserAccount(uid);
  const ref = doc(db, 'users', uid, 'private', 'profile');
  let op: OperationType = OperationType.WRITE;
  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      op = OperationType.CREATE;
      await setDoc(ref, {
        ownerId: uid,
        ...clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      op = OperationType.UPDATE;
      await updateDoc(ref, {
        ...clean,
        updatedAt: serverTimestamp(),
      });
    }
    return clean;
  } catch (error) {
    const shape = Object.fromEntries(
      Object.entries(clean).map(([k, v]) => [
        k,
        Array.isArray(v)
          ? `array(${v.length}:${v.join(',')})`
          : typeof v === 'string'
          ? `string(${v.length})`
          : `${typeof v}:${String(v)}`,
      ]),
    );
    console.error('Profile write shape:', JSON.stringify({ op, path, shape }));
    handleFirestoreError(error, op, path);
  }
}

export async function fetchDigests(uid: string): Promise<CastingDigestRecord[]> {
  const path = `users/${uid}/digests`;
  try {
    const q = query(
      collection(db, 'users', uid, 'digests'),
      where('ownerId', '==', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<CastingDigestRecord, 'id'>),
    }));
    list.sort((a, b) => {
      const ta = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      const tb = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      return tb - ta;
    });
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchCastings(uid: string): Promise<CastingItemRecord[]> {
  const path = `users/${uid}/castings`;
  try {
    const q = query(
      collection(db, 'users', uid, 'castings'),
      where('ownerId', '==', uid),
      limit(150),
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<CastingItemRecord, 'id'>),
    }));
    const order: Record<CastingLevel, number> = { haute: 0, normale: 1, basse: 2 };
    list.sort((a, b) => {
      const ta = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      const tb = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      if (b.digestId !== a.digestId) return tb - ta;
      return order[a.niveau] - order[b.niveau] || b.score - a.score;
    });
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface SaveDigestPayload {
  subject: string;
  mailDate: string;
  source: DigestSource;
  gmailMessageId: string;
  nbDetectees: number;
  nbAnalysees: number;
  items: Array<{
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
  }>;
}

export async function saveDigestWithCastings(
  uid: string,
  payload: SaveDigestPayload,
): Promise<{ digest: CastingDigestRecord; castings: CastingItemRecord[] }> {
  const digestId = createSafeId('dig');
  const path = `users/${uid}/digests/${digestId}`;
  try {
    await ensureUserAccount(uid);
    const digestRef = doc(db, 'users', uid, 'digests', digestId);
    const digestData = {
      ownerId: uid,
      subject: clampStr(payload.subject || 'Newsletter cineaste.org', LIMITS.subject),
      mailDate: clampStr(payload.mailDate || new Date().toISOString().slice(0, 10), LIMITS.mailDate),
      source: payload.source,
      gmailMessageId: clampStr(payload.gmailMessageId, LIMITS.gmailMessageId),
      nbDetectees: clampInt(payload.nbDetectees, 0, 1000, 0),
      nbAnalysees: clampInt(payload.nbAnalysees, 0, 1000, 0),
      nbRetenues: clampInt(payload.items.length, 0, 1000, 0),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(digestRef, digestData);

    const castings: CastingItemRecord[] = [];
    if (payload.items.length > 0) {
      const batch = writeBatch(db);
      for (const item of payload.items) {
        const castingId = createSafeId('cas');
        const castingRef = doc(db, 'users', uid, 'castings', castingId);
        const docPayload = {
          ownerId: uid,
          digestId,
          numero: clampInt(item.numero, 0, 99999, 0),
          titre: clampStr(item.titre || 'Annonce', LIMITS.titre),
          categorie: normalizeCategory(item.categorie),
          niveau: item.niveau,
          score: clampInt(item.score, 0, 100, 50),
          raison: clampStr(item.raison, LIMITS.raison),
          details: clampStr(item.details, LIMITS.details),
          description: clampStr(item.description, LIMITS.description),
          contactNom: clampStr(item.contactNom, LIMITS.contactNom),
          contactEmail: clampStr(item.contactEmail, LIMITS.contactEmail),
          lien: clampStr(item.lien, LIMITS.lien),
          mailObjet: clampStr(item.mailObjet, LIMITS.mailObjet),
          mailCorps: clampStr(item.mailCorps, LIMITS.mailCorps),
          statut: 'nouveau' as CastingStatus,
          notes: '',
          gmailDraftId: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        batch.set(castingRef, docPayload);
        castings.push({
          id: castingId,
          ...docPayload,
          createdAt: { toMillis: () => Date.now() },
          updatedAt: { toMillis: () => Date.now() },
        });
      }
      await batch.commit();
    }

    return {
      digest: {
        id: digestId,
        ...digestData,
        createdAt: { toMillis: () => Date.now() },
        updatedAt: { toMillis: () => Date.now() },
      },
      castings,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCastingDraft(
  uid: string,
  castingId: string,
  updates: {
    mailObjet: string;
    mailCorps: string;
    statut?: CastingStatus;
    notes?: string;
    gmailDraftId?: string;
  },
): Promise<void> {
  const path = `users/${uid}/castings/${castingId}`;
  try {
    const payload: Record<string, unknown> = {
      mailObjet: clampStr(updates.mailObjet, LIMITS.mailObjet),
      mailCorps: clampStr(updates.mailCorps, LIMITS.mailCorps),
      updatedAt: serverTimestamp(),
    };
    if (updates.statut !== undefined) payload.statut = updates.statut;
    if (updates.notes !== undefined) payload.notes = clampStr(updates.notes, LIMITS.notes);
    if (updates.gmailDraftId !== undefined) payload.gmailDraftId = clampStr(updates.gmailDraftId, LIMITS.gmailDraftId);
    await updateDoc(doc(db, 'users', uid, 'castings', castingId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCastingStatus(
  uid: string,
  castingId: string,
  statut: CastingStatus,
  notes?: string,
): Promise<void> {
  const path = `users/${uid}/castings/${castingId}`;
  try {
    const payload: Record<string, unknown> = {
      statut,
      updatedAt: serverTimestamp(),
    };
    if (notes !== undefined) payload.notes = clampStr(notes, LIMITS.notes);
    await updateDoc(doc(db, 'users', uid, 'castings', castingId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCastingItem(uid: string, castingId: string): Promise<void> {
  const path = `users/${uid}/castings/${castingId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'castings', castingId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteDigestAndCastings(
  uid: string,
  digestId: string,
  castingIds: string[],
): Promise<void> {
  const path = `users/${uid}/digests/${digestId}`;
  try {
    const batch = writeBatch(db);
    for (const cid of castingIds) {
      batch.delete(doc(db, 'users', uid, 'castings', cid));
    }
    batch.delete(doc(db, 'users', uid, 'digests', digestId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchSharedEditions(): Promise<SharedEditionRecord[]> {
  const path = 'shared_editions';
  try {
    const q = query(
      collection(db, 'shared_editions'),
      where('isPublic', '==', true),
      limit(20),
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SharedEditionRecord, 'id'>),
      origin: 'partage' as const,
    }));
    list.sort((a, b) => {
      const ta = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      const tb = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      return tb - ta;
    });
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function publishSharedEdition(
  uid: string,
  payload: {
    subject: string;
    mailDate: string;
    rawText: string;
    nbDetectees: number;
  },
): Promise<SharedEditionRecord> {
  const editionId = createSafeId('edn');
  const path = `shared_editions/${editionId}`;
  try {
    const data = {
      uploadedBy: uid,
      isPublic: true,
      subject: clampStr(payload.subject || 'Newsletter cineaste.org', LIMITS.subject),
      mailDate: clampStr(payload.mailDate || new Date().toISOString().slice(0, 10), LIMITS.mailDate),
      rawText: clampStr(payload.rawText, LIMITS.rawText),
      nbDetectees: clampInt(payload.nbDetectees, 0, 1000, 0),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'shared_editions', editionId), data);
    return {
      id: editionId,
      ...data,
      origin: 'partage',
      createdAt: { toMillis: () => Date.now() },
      updatedAt: { toMillis: () => Date.now() },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSharedEdition(editionId: string): Promise<void> {
  const path = `shared_editions/${editionId}`;
  try {
    await deleteDoc(doc(db, 'shared_editions', editionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
