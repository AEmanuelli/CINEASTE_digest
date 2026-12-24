import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BookmarkCheck,
  Inbox,
  Loader2,
  LogOut,
  MailCheck,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import {
  logout,
  reloadCurrentUser,
  resendVerificationEmail,
  resetPassword,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
  subscribeAuth,
} from './lib/firebase';
import {
  deleteCastingItem,
  deleteDigestAndCastings,
  fetchActorProfile,
  fetchCastings,
  fetchDigests,
  fetchSharedEditions,
  saveActorProfile,
  saveDigestWithCastings,
  updateCastingDraft,
  updateCastingStatus,
} from './lib/firestoreService';
import {
  CATEGORY_LABELS,
  CINEASTE_CATEGORIES,
  DEFAULT_PROFILE,
  type ActorProfileData,
  type CastingCategory,
  type CastingDigestRecord,
  type CastingItemRecord,
  type CastingLevel,
  type CastingStatus,
  type SharedEditionRecord,
} from './shared/types';
import { SignedOutLanding } from './components/SignedOutLanding';
import { ProfileForm } from './components/ProfileForm';
import {
  AnalyzePanel,
  type InboundConfigInfo,
  type NewsletterInput,
} from './components/AnalyzePanel';
import { CastingCard } from './components/CastingCard';
import { ConfirmDialog } from './components/ConfirmDialog';
import { InfoDrawer } from './components/InfoDrawer';

type Tab = 'castings' | 'profil' | 'candidatures';

function editionTimestamp(ed: SharedEditionRecord): number {
  const fromFirestore = (ed.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.();
  if (typeof fromFirestore === 'number') return fromFirestore;
  const fromInbound = (ed as { createdAtMs?: number }).createdAtMs;
  return typeof fromInbound === 'number' ? fromInbound : 0;
}

function mapAuthError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code || '';
  if (code === 'auth/popup-blocked') {
    return 'Fenêtre bloquée. Autorise les pop-ups pour ce site puis réessaie.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Connexion annulée.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Ce domaine n’est pas encore autorisé pour la connexion.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'E-mail ou mot de passe incorrect.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Un compte existe déjà avec cet e-mail. Choisis « Connexion ».';
  }
  if (code === 'auth/weak-password') {
    return 'Le mot de passe doit contenir au moins 6 caractères.';
  }
  if (code === 'auth/invalid-email') {
    return 'Adresse e-mail invalide.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Trop de tentatives. Réessaie dans quelques instants.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'La connexion par e-mail n’est pas encore activée sur le projet Firebase (Authentication → Sign-in method → Email/Password).';
  }
  return 'Connexion refusée ou impossible pour le moment. Réessaie dans un instant.';
}

export function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [isAuthBusy, setIsAuthBusy] = useState(false);
  const [authNotice, setAuthNotice] = useState<{ type: 'error' | 'ok'; text: string } | null>(null);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<Tab>('castings');
  const [loadingData, setLoadingData] = useState(false);
  const [profile, setProfile] = useState<ActorProfileData>({ ...DEFAULT_PROFILE });
  const [digests, setDigests] = useState<CastingDigestRecord[]>([]);
  const [castings, setCastings] = useState<CastingItemRecord[]>([]);
  const [sharedEditions, setSharedEditions] = useState<SharedEditionRecord[]>([]);
  const [inboundConfig, setInboundConfig] = useState<InboundConfigInfo | null>(null);

  const [selectedDigestId, setSelectedDigestId] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | CastingCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | CastingStatus>('all');

  const [analyzing, setAnalyzing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [pendingDeleteCasting, setPendingDeleteCasting] = useState<CastingItemRecord | null>(null);
  const [pendingDeleteDigest, setPendingDeleteDigest] = useState<CastingDigestRecord | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeAuth((signedInUser) => {
      setUser(signedInUser);
      setIsEmailVerified(Boolean(signedInUser?.emailVerified));
      setIsCheckingAuth(false);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!user || !isEmailVerified) {
      setProfile({ ...DEFAULT_PROFILE });
      setDigests([]);
      setCastings([]);
      setSharedEditions([]);
      return;
    }
    let cancelled = false;
    setLoadingData(true);

    const loadPublicEditions = async () => {
      let config: InboundConfigInfo | null = null;
      let inboundList: SharedEditionRecord[] = [];
      try {
        const [cfgResp, edResp] = await Promise.all([
          fetch('/api/inbound-config').catch(() => null),
          fetch('/api/inbound-editions').catch(() => null),
        ]);
        if (cfgResp?.ok) {
          config = (await cfgResp.json()) as InboundConfigInfo;
        }
        if (edResp?.ok) {
          const data = (await edResp.json()) as { editions?: SharedEditionRecord[] };
          if (Array.isArray(data.editions)) inboundList = data.editions;
        }
      } catch {
        // Optional endpoint
      }
      return { config, inboundList };
    };

    Promise.all([
      fetchActorProfile(user.uid),
      fetchDigests(user.uid),
      fetchCastings(user.uid),
      fetchSharedEditions().catch(() => [] as SharedEditionRecord[]),
      loadPublicEditions(),
    ])
      .then(([p, d, c, firestoreShared, publicEd]) => {
        if (cancelled) return;
        setProfile(p);
        setDigests(d);
        setCastings(c);
        setInboundConfig(publicEd.config);
        const merged = [...publicEd.inboundList, ...firestoreShared].sort(
          (a, b) => editionTimestamp(b) - editionTimestamp(a),
        );
        setSharedEditions(merged);
        if (!p.nom && d.length === 0) {
          setActiveTab('profil');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setBanner({
          type: 'error',
          text: err instanceof Error ? err.message : 'Erreur de chargement de ton espace privé.',
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingData(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, isEmailVerified]);

  const handleGoogleSignIn = async () => {
    setIsAuthBusy(true);
    setAuthNotice(null);
    try {
      const signedIn = await signInWithGoogle();
      setUser(signedIn);
      setIsEmailVerified(signedIn.emailVerified);
    } catch (err) {
      setAuthNotice({ type: 'error', text: mapAuthError(err) });
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setIsAuthBusy(true);
    setAuthNotice(null);
    try {
      const signedIn = await signInWithEmail(email, password);
      setUser(signedIn);
      setIsEmailVerified(signedIn.emailVerified);
    } catch (err) {
      setAuthNotice({ type: 'error', text: mapAuthError(err) });
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleEmailSignUp = async (email: string, password: string) => {
    setIsAuthBusy(true);
    setAuthNotice(null);
    try {
      const signedIn = await signUpWithEmail(email, password);
      setUser(signedIn);
      setIsEmailVerified(signedIn.emailVerified);
    } catch (err) {
      setAuthNotice({ type: 'error', text: mapAuthError(err) });
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleResetPassword = async (email: string) => {
    setIsAuthBusy(true);
    setAuthNotice(null);
    try {
      await resetPassword(email);
      setAuthNotice({
        type: 'ok',
        text: 'Un lien de réinitialisation a été envoyé à cette adresse.',
      });
    } catch (err) {
      setAuthNotice({ type: 'error', text: mapAuthError(err) });
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleCheckVerification = async () => {
    setVerifyNotice(null);
    try {
      const refreshed = await reloadCurrentUser();
      if (refreshed?.emailVerified) {
        setIsEmailVerified(true);
      } else {
        setVerifyNotice('Adresse pas encore confirmée. Clique sur le lien reçu dans ta boîte mail puis réessaie.');
      }
    } catch {
      setVerifyNotice('Impossible de vérifier pour le moment. Réessaie dans un instant.');
    }
  };

  const handleResendVerification = async () => {
    setVerifyNotice(null);
    try {
      await resendVerificationEmail();
      setVerifyNotice('Nouveau lien de confirmation envoyé.');
    } catch {
      setVerifyNotice('Attends un instant avant de renvoyer un lien.');
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setIsEmailVerified(false);
    setVerifyNotice(null);
    setActiveTab('castings');
    setBanner(null);
  };

  const handleSaveProfile = async (nextProfile: ActorProfileData) => {
    if (!user) return;
    const saved = await saveActorProfile(user.uid, nextProfile);
    setProfile(saved);
    setBanner({ type: 'ok', text: 'Ton profil privé est bien sauvegardé dans ton compte.' });
  };

  const handlePublishEdition = async (payload: {
    subject: string;
    mailDate: string;
    rawText: string;
    nbDetectees: number;
  }) => {
    const resp = await fetch('/api/shared-editions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: payload.subject,
        mailDate: payload.mailDate,
        rawText: payload.rawText,
      }),
    });
    if (!resp.ok) return;
    const data = (await resp.json()) as { edition?: SharedEditionRecord };
    if (data.edition) {
      setSharedEditions((prev) => [data.edition!, ...prev]);
    }
  };

  const handleAnalyze = async (input: NewsletterInput) => {
    if (!user) return;
    setAnalyzing(true);
    setBanner(null);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          profile,
          subject: input.subject,
          mailDate: input.mailDate,
          rawText: input.rawText,
          rawHtml: input.rawHtml,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        nbDetectees?: number;
        nbAnalysees?: number;
        items?: Array<{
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
      };
      if (!res.ok) {
        throw new Error(data.error || 'Analyse impossible pour le moment.');
      }

      const items = data.items || [];
      const saved = await saveDigestWithCastings(user.uid, {
        subject: input.subject,
        mailDate: input.mailDate,
        source: input.source,
        gmailMessageId: '',
        nbDetectees: data.nbDetectees ?? items.length,
        nbAnalysees: data.nbAnalysees ?? items.length,
        items,
      });

      setDigests((prev) => [saved.digest, ...prev]);
      setCastings((prev) => [...saved.castings, ...prev]);
      setSelectedDigestId(saved.digest.id);
      setCategoryFilter('all');
      setBanner({
        type: 'ok',
        text:
          items.length > 0
            ? `${items.length} annonce(s) retenue(s) et enregistrée(s) dans ton compte privé.`
            : 'Analyse terminée : aucune annonce ne correspond à ton profil dans cette édition.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur pendant l’analyse.',
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSaveDraft = async (
    id: string,
    mailObjet: string,
    mailCorps: string,
    notes: string,
  ) => {
    if (!user) return;
    const item = castings.find((c) => c.id === id);
    if (!item) return;
    if (item.statut === 'envoye') {
      await updateCastingStatus(user.uid, id, item.statut, notes);
      setCastings((prev) => prev.map((c) => (c.id === id ? { ...c, notes } : c)));
      return;
    }
    await updateCastingDraft(user.uid, id, { mailObjet, mailCorps, notes });
    setCastings((prev) =>
      prev.map((c) => (c.id === id ? { ...c, mailObjet, mailCorps, notes } : c)),
    );
  };

  const handleChangeStatus = async (id: string, statut: CastingStatus) => {
    if (!user) return;
    await updateCastingStatus(user.uid, id, statut);
    setCastings((prev) => prev.map((c) => (c.id === id ? { ...c, statut } : c)));
  };

  const handleConfirmDeleteCasting = async () => {
    if (!user || !pendingDeleteCasting) return;
    setDeleteBusy(true);
    try {
      await deleteCastingItem(user.uid, pendingDeleteCasting.id);
      setCastings((prev) => prev.filter((c) => c.id !== pendingDeleteCasting.id));
      setBanner({ type: 'ok', text: 'Annonce supprimée de ton compte.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Suppression impossible.',
      });
    } finally {
      setDeleteBusy(false);
      setPendingDeleteCasting(null);
    }
  };

  const handleConfirmDeleteDigest = async () => {
    if (!user || !pendingDeleteDigest) return;
    setDeleteBusy(true);
    try {
      const childIds = castings
        .filter((c) => c.digestId === pendingDeleteDigest.id)
        .map((c) => c.id);
      await deleteDigestAndCastings(user.uid, pendingDeleteDigest.id, childIds);
      setDigests((prev) => prev.filter((d) => d.id !== pendingDeleteDigest.id));
      setCastings((prev) => prev.filter((c) => c.digestId !== pendingDeleteDigest.id));
      if (selectedDigestId === pendingDeleteDigest.id) setSelectedDigestId('all');
      setBanner({ type: 'ok', text: 'Analyse et annonces associées supprimées.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Suppression impossible.',
      });
    } finally {
      setDeleteBusy(false);
      setPendingDeleteDigest(null);
    }
  };

  const activeDigestCastings = useMemo(() => {
    const base =
      selectedDigestId === 'all'
        ? castings
        : castings.filter((c) => c.digestId === selectedDigestId);
    return base.filter((c) => c.statut !== 'archive');
  }, [castings, selectedDigestId]);

  const visibleCastings = useMemo(() => {
    if (categoryFilter === 'all') return activeDigestCastings;
    return activeDigestCastings.filter((c) => (c.categorie || 'autre') === categoryFilter);
  }, [activeDigestCastings, categoryFilter]);

  const availableCategories = useMemo(() => {
    const set = new Set<CastingCategory>();
    for (const c of activeDigestCastings) {
      set.add(c.categorie || 'autre');
    }
    return CINEASTE_CATEGORIES.filter((cat) => set.has(cat.id));
  }, [activeDigestCastings]);

  const trackedApplications = useMemo(() => {
    const list = castings.filter((c) => c.statut !== 'nouveau');
    if (statusFilter === 'all') return list;
    return list.filter((c) => c.statut === statusFilter);
  }, [castings, statusFilter]);

  const analyzedEditions = useMemo(() => {
    const set = new Set<string>();
    for (const d of digests) {
      set.add(`${d.subject.trim().toLowerCase()}|${d.mailDate.trim()}`);
    }
    return set;
  }, [digests]);

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#fbf3f4] text-[#b3122e]">
        <Loader2 className="w-8 h-8 animate-spin" aria-label="Chargement" />
      </div>
    );
  }

  if (!user) {
    return (
      <SignedOutLanding
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onResetPassword={handleResetPassword}
        isBusy={isAuthBusy}
        notice={authNotice}
      />
    );
  }

  if (!isEmailVerified) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#fbf3f4] px-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-[#e8d6da] p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#fbf3f4] text-[#b3122e] mx-auto flex items-center justify-center">
            <MailCheck className="w-6 h-6" />
          </div>
          <h1 className="font-display text-3xl text-[#1a0d10] m-0">Confirme ton adresse</h1>
          <p className="text-sm text-[#5d4a4e] m-0 leading-relaxed">
            Un lien de vérification a été envoyé à <strong className="text-[#1a0d10]">{user.email}</strong> pour
            protéger ton profil privé.
          </p>
          {verifyNotice && (
            <p className="text-xs text-[#9c1028] bg-[#fbf3f4] border border-[#e8d6da] rounded-xl px-3 py-2 m-0">
              {verifyNotice}
            </p>
          )}
          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleCheckVerification}
              className="w-full min-h-11 rounded-full bg-[#b3122e] text-white font-semibold text-sm hover:bg-[#9c1028] transition cursor-pointer"
            >
              J&apos;ai confirmé mon adresse
            </button>
            <button
              type="button"
              onClick={handleResendVerification}
              className="w-full min-h-10 rounded-full border border-[#e8d6da] text-[#1a0d10] font-semibold text-xs hover:bg-[#fbf3f4] transition cursor-pointer"
            >
              Renvoyer le lien
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="text-xs font-medium text-[#5d4a4e] underline cursor-pointer pt-1"
            >
              Utiliser une autre adresse
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#fbf3f4] text-[#1a0d10]">
      <nav className="sticky top-0 z-20 bg-[#b3122e] text-white px-[max(4vw,16px)] shadow-sm">
        <div className="max-w-[1180px] mx-auto flex items-center gap-4 min-h-16">
          <button
            type="button"
            onClick={() => setActiveTab('castings')}
            className="font-display text-2xl tracking-wide text-white mr-auto whitespace-nowrap cursor-pointer"
          >
            Cinéaste Digest
          </button>

          <div className="hidden sm:flex items-center gap-1">
            {(
              [
                ['castings', 'Mes annonces', Inbox],
                ['candidatures', 'Mon suivi', BookmarkCheck],
                ['profil', 'Mon profil', UserIcon],
              ] as const
            ).map(([tabId, label, Icon]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`px-4 py-2 rounded-full text-sm font-semibold inline-flex items-center gap-2 transition cursor-pointer ${
                  activeTab === tabId
                    ? 'bg-[#ffd23f] text-[#1a0d10]'
                    : 'text-white hover:bg-white/15'
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleLogout}
            title={`Déconnecter ${user.email || ''}`}
            className="min-h-10 px-3 rounded-full border border-white/40 text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-white/15 transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden md:inline">Sortir</span>
          </button>
        </div>

        <div className="sm:hidden flex gap-1 pb-2.5 overflow-x-auto">
          {(
            [
              ['castings', 'Annonces'],
              ['candidatures', 'Suivi'],
              ['profil', 'Profil'],
            ] as const
          ).map(([tabId, label]) => (
            <button
              key={tabId}
              type="button"
              onClick={() => setActiveTab(tabId)}
              className={`px-4 py-1.5 rounded-full text-sm font-semibold whitespace-nowrap cursor-pointer ${
                activeTab === tabId ? 'bg-[#ffd23f] text-[#1a0d10]' : 'text-white bg-white/15'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </nav>

      <main className="flex-1 max-w-[1180px] w-full mx-auto px-[max(4vw,16px)] py-8 space-y-6">
        {banner && (
          <div
            role="status"
            className={`rounded-xl px-4 py-3 text-sm font-medium flex items-center justify-between gap-3 ${
              banner.type === 'ok'
                ? 'bg-[#e9f7ee] text-[#1d7a45] border border-[#b9e5c9]'
                : 'bg-white text-[#9c1028] border border-[#e8d6da]'
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-xs font-bold underline cursor-pointer shrink-0"
            >
              Fermer
            </button>
          </div>
        )}

        {loadingData ? (
          <div className="py-20 flex flex-col items-center gap-3 text-[#5d4a4e]">
            <Loader2 className="w-7 h-7 animate-spin text-[#b3122e]" />
            <span className="text-sm font-medium">Ouverture de ton espace privé…</span>
          </div>
        ) : activeTab === 'profil' ? (
          <div className="space-y-4">
            <div>
              <h1 className="font-display text-4xl text-[#1a0d10] m-0">Mon profil</h1>
              <p className="text-sm text-[#5d4a4e] mt-1">
                Tout reste strictement privé dans ton compte et accessible sur tous tes appareils.
              </p>
            </div>
            <ProfileForm initialProfile={profile} onSave={handleSaveProfile} />
          </div>
        ) : activeTab === 'candidatures' ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-4xl text-[#1a0d10] m-0">Mon suivi</h1>
                <p className="text-sm text-[#5d4a4e] mt-1">
                  Suis les messages préparés, les envois effectués et tes notes privées.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'Toutes'],
                    ['brouillon', 'Brouillons'],
                    ['envoye', 'Envoyées'],
                    ['refuse', 'Écartées'],
                    ['archive', 'Archivées'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setStatusFilter(val)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                      statusFilter === val
                        ? 'bg-[#b3122e] text-white border-[#b3122e]'
                        : 'bg-white text-[#5d4a4e] border-[#e8d6da] hover:bg-[#fde8ec]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {trackedApplications.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#e8d6da] p-10 text-center space-y-2">
                <p className="font-semibold text-[#1a0d10] m-0">Aucune annonce suivie ici pour l&apos;instant.</p>
                <p className="text-sm text-[#5d4a4e] m-0">
                  Change le statut d&apos;une annonce pour la retrouver dans ton suivi.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {trackedApplications.map((item) => (
                  <CastingCard
                    key={item.id}
                    item={item}
                    onSaveDraft={handleSaveDraft}
                    onChangeStatus={handleChangeStatus}
                    onRequestDelete={setPendingDeleteCasting}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-4xl text-[#1a0d10] m-0">Mes annonces</h1>
              <p className="text-sm text-[#5d4a4e] mt-1">
                {profile.nom
                  ? `Espace privé de ${profile.nom} · ${profile.categories.map((c) => CATEGORY_LABELS[c]).join(', ')}.`
                  : 'Choisis ou ajoute une édition cineaste.org pour commencer.'}
              </p>
            </div>

            <AnalyzePanel
              profile={profile}
              sharedEditions={sharedEditions}
              analyzedEditions={analyzedEditions}
              inboundConfig={inboundConfig}
              analyzing={analyzing}
              onAnalyze={handleAnalyze}
              onPublishEdition={handlePublishEdition}
              onGoToProfile={() => setActiveTab('profil')}
            />

            {(digests.length > 0 || availableCategories.length > 1) && (
              <div className="space-y-2.5">
                {digests.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDigestId('all');
                        setCategoryFilter('all');
                      }}
                      className={`px-4 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                        selectedDigestId === 'all'
                          ? 'bg-[#1a0d10] text-white border-[#1a0d10]'
                          : 'bg-white text-[#5d4a4e] border-[#e8d6da] hover:bg-white'
                      }`}
                    >
                      Toutes mes analyses ({castings.filter((c) => c.statut !== 'archive').length})
                    </button>
                    {digests.map((d) => (
                      <div
                        key={d.id}
                        className={`inline-flex items-center rounded-full border text-xs font-semibold overflow-hidden ${
                          selectedDigestId === d.id
                            ? 'bg-[#1a0d10] text-white border-[#1a0d10]'
                            : 'bg-white text-[#5d4a4e] border-[#e8d6da]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDigestId(d.id);
                            setCategoryFilter('all');
                          }}
                          className="pl-3.5 pr-2 py-1.5 cursor-pointer max-w-[210px] truncate"
                        >
                          {d.subject} ({d.nbRetenues})
                        </button>
                        <button
                          type="button"
                          aria-label={`Supprimer ${d.subject}`}
                          onClick={() => setPendingDeleteDigest(d)}
                          className="pr-2.5 pl-1 py-1.5 opacity-60 hover:opacity-100 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {availableCategories.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCategoryFilter('all')}
                      className={`px-3 py-1 rounded-full text-xs font-semibold border transition cursor-pointer ${
                        categoryFilter === 'all'
                          ? 'bg-[#b3122e] text-white border-[#b3122e]'
                          : 'bg-white text-[#5d4a4e] border-[#e8d6da] hover:bg-[#fde8ec]'
                      }`}
                    >
                      Toutes rubriques
                    </button>
                    {availableCategories.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setCategoryFilter(cat.id)}
                        className={`px-3 py-1 rounded-full text-xs font-semibold border transition cursor-pointer ${
                          categoryFilter === cat.id
                            ? 'bg-[#b3122e] text-white border-[#b3122e]'
                            : 'bg-white text-[#5d4a4e] border-[#e8d6da] hover:bg-[#fde8ec]'
                        }`}
                      >
                        {cat.shortLabel}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {visibleCastings.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#e8d6da] p-8 sm:p-10 space-y-6">
                <div className="text-center space-y-1.5">
                  <p className="font-semibold text-base text-[#1a0d10] m-0">
                    {digests.length === 0
                      ? 'Aucune édition triée pour le moment.'
                      : 'Aucune annonce retenue dans cette sélection.'}
                  </p>
                  <p className="text-sm text-[#5d4a4e] m-0">
                    {digests.length === 0
                      ? 'Trois étapes simples, sans jamais connecter ta boîte mail :'
                      : 'Essaie une autre rubrique ou sélectionne toutes tes analyses.'}
                  </p>
                </div>
                {digests.length === 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-[#e8d6da] text-sm">
                    <div className="space-y-1">
                      <div className="font-display text-2xl text-[#b3122e] leading-none tabular-nums">1.</div>
                      <p className="font-semibold text-[#1a0d10] m-0">Règle ton profil</p>
                      <p className="text-[#5d4a4e] m-0">
                        Coche les rubriques utiles dans{' '}
                        <button
                          type="button"
                          onClick={() => setActiveTab('profil')}
                          className="text-[#b3122e] font-semibold underline cursor-pointer"
                        >
                          Mon profil
                        </button>
                        .
                      </p>
                    </div>
                    <div className="space-y-1">
                      <div className="font-display text-2xl text-[#b3122e] leading-none tabular-nums">2.</div>
                      <p className="font-semibold text-[#1a0d10] m-0">Choisis une édition</p>
                      <p className="text-[#5d4a4e] m-0">
                        Clique sur une édition partagée (reçue une seule fois pour tous) ou ajoute la tienne.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <div className="font-display text-2xl text-[#b3122e] leading-none tabular-nums">3.</div>
                      <p className="font-semibold text-[#1a0d10] m-0">Envoie depuis ta messagerie</p>
                      <p className="text-[#5d4a4e] m-0">
                        Chaque annonce retenue arrive avec son mail prêt à ouvrir ou copier en un clic.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {visibleCastings.map((item) => (
                  <CastingCard
                    key={item.id}
                    item={item}
                    onSaveDraft={handleSaveDraft}
                    onChangeStatus={handleChangeStatus}
                    onRequestDelete={setPendingDeleteCasting}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <footer className="py-5 px-[max(4vw,16px)] text-xs text-[#5d4a4e] border-t border-[#e8d6da] bg-white">
        <div className="max-w-[1180px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>Cinéaste Digest · espace privé pour {user.email}</span>
          <div className="flex items-center gap-4">
            <span>Aucun accès à ta boîte mail.</span>
            <button
              type="button"
              onClick={() => setInfoOpen(true)}
              className="font-semibold text-[#b3122e] hover:underline cursor-pointer"
            >
              Aide &amp; détails
            </button>
          </div>
        </div>
      </footer>

      <InfoDrawer open={infoOpen} onClose={() => setInfoOpen(false)} />

      <ConfirmDialog
        open={Boolean(pendingDeleteCasting)}
        title="Supprimer cette annonce ?"
        description={
          pendingDeleteCasting
            ? `« ${pendingDeleteCasting.titre} » et son message préparé seront définitivement retirés de ton espace privé.`
            : ''
        }
        confirmLabel="Supprimer"
        danger
        busy={deleteBusy}
        onConfirm={handleConfirmDeleteCasting}
        onCancel={() => setPendingDeleteCasting(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteDigest)}
        title="Supprimer cette analyse ?"
        description={
          pendingDeleteDigest
            ? `« ${pendingDeleteDigest.subject} » ainsi que toutes les annonces qui y sont rattachées seront retirées de ton espace privé.`
            : ''
        }
        confirmLabel="Supprimer"
        danger
        busy={deleteBusy}
        onConfirm={handleConfirmDeleteDigest}
        onCancel={() => setPendingDeleteDigest(null)}
      />
    </div>
  );
}
