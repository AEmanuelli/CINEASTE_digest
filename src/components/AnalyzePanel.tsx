import { useState, type ChangeEvent } from 'react';
import { Check, ClipboardPaste, Copy, Inbox, Loader2, Mail, Upload } from 'lucide-react';
import { htmlToStructuredText, parseNewsletter } from '../lib/newsletterParser';
import { LIMITS, type ActorProfileData, type DigestSource, type SharedEditionRecord } from '../shared/types';

export interface NewsletterInput {
  subject: string;
  mailDate: string;
  source: DigestSource;
  rawText: string;
  rawHtml: string;
}

export interface InboundConfigInfo {
  address: string | null;
  configured: boolean;
  webhookPath: string;
}

interface AnalyzePanelProps {
  profile: ActorProfileData;
  sharedEditions: SharedEditionRecord[];
  analyzedEditions: Set<string>;
  inboundConfig: InboundConfigInfo | null;
  analyzing: boolean;
  onAnalyze: (input: NewsletterInput) => Promise<void>;
  onPublishEdition: (payload: {
    subject: string;
    mailDate: string;
    rawText: string;
    nbDetectees: number;
  }) => Promise<void>;
  onGoToProfile: () => void;
}

export function AnalyzePanel({
  profile,
  sharedEditions,
  analyzedEditions,
  inboundConfig,
  analyzing,
  onAnalyze,
  onPublishEdition,
  onGoToProfile,
}: AnalyzePanelProps) {
  const [tab, setTab] = useState<'editions' | 'add'>('editions');
  const [subject, setSubject] = useState('');
  const [rawText, setRawText] = useState('');
  const [shareWithAll, setShareWithAll] = useState(true);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);

  const profileIncomplete = !profile.nom.trim();

  const handleCopyAddress = async () => {
    if (!inboundConfig?.address) return;
    try {
      await navigator.clipboard.writeText(inboundConfig.address);
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSelectEdition = async (ed: SharedEditionRecord) => {
    if (profileIncomplete) {
      onGoToProfile();
      return;
    }
    await onAnalyze({
      subject: ed.subject,
      mailDate: ed.mailDate,
      source: ed.origin === 'adresse' ? 'adresse' : 'partage',
      rawText: ed.rawText,
      rawHtml: '',
    });
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setRawText(content);
      if (!subject) setSubject(file.name.replace(/\.(eml|txt|html)$/i, ''));
      setPasteError(null);
    };
    reader.readAsText(file);
  };

  const handleAnalyzePaste = async () => {
    if (profileIncomplete) {
      onGoToProfile();
      return;
    }
    if (!rawText.trim()) {
      setPasteError('Colle le texte d’une newsletter ou importe un fichier avant de lancer le tri.');
      return;
    }
    setPasteError(null);

    const looksHtml = /<\s*(html|body|div|p|br|table)\b/i.test(rawText);
    const plainText = (looksHtml ? htmlToStructuredText(rawText).text : rawText)
      .replace(/\r\n?/g, '\n')
      .trim()
      .slice(0, LIMITS.rawText);

    if (!plainText) {
      setPasteError('Impossible d’extraire du texte lisible de ce contenu.');
      return;
    }

    const finalSubject = subject.trim() || `Newsletter du ${new Date().toLocaleDateString('fr-FR')}`;
    const finalDate = new Date().toISOString().slice(0, 10);

    if (shareWithAll) {
      try {
        const parsed = parseNewsletter(plainText, '');
        await onPublishEdition({
          subject: finalSubject,
          mailDate: finalDate,
          rawText: plainText,
          nbDetectees: parsed.nbDetectees,
        });
      } catch {
        // Continue analyzing locally even if sharing fails
      }
    }

    await onAnalyze({
      subject: finalSubject,
      mailDate: finalDate,
      source: shareWithAll ? 'partage' : 'manuel',
      rawText: plainText,
      rawHtml: '',
    });

    setRawText('');
    setSubject('');
    setTab('editions');
  };

  return (
    <div className="bg-white rounded-2xl border border-[#e8d6da] overflow-hidden shadow-xs">
      <div className="px-6 py-4 bg-[#fbf3f4] border-b border-[#e8d6da] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-sans text-lg font-bold text-[#1a0d10] m-0">Éditions cineaste.org</h2>
          <p className="text-xs text-[#5d4a4e] m-0">
            Reçues une fois pour tous · tri privé selon ton profil · aucun accès à tes mails.
          </p>
        </div>

        <div className="inline-flex rounded-full bg-white p-1 border border-[#e8d6da]">
          <button
            type="button"
            onClick={() => setTab('editions')}
            className={`px-4 py-1.5 rounded-full text-sm font-semibold transition cursor-pointer inline-flex items-center gap-1.5 ${
              tab === 'editions' ? 'bg-[#b3122e] text-white' : 'text-[#5d4a4e] hover:text-[#1a0d10]'
            }`}
          >
            <Inbox className="w-4 h-4" /> Disponibles
            {sharedEditions.length > 0 && (
              <span className="tabular-nums opacity-85">({sharedEditions.length})</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('add')}
            className={`px-4 py-1.5 rounded-full text-sm font-semibold transition cursor-pointer inline-flex items-center gap-1.5 ${
              tab === 'add' ? 'bg-[#b3122e] text-white' : 'text-[#5d4a4e] hover:text-[#1a0d10]'
            }`}
          >
            <ClipboardPaste className="w-4 h-4" /> Ajouter
          </button>
        </div>
      </div>

      <div className="p-6 space-y-4">
        {profileIncomplete && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#fff8dc] border border-[#ffd23f] rounded-xl px-4 py-3 text-sm text-[#1a0d10]">
            <span>Indique ton prénom et ton nom pour lancer le tri sur ton profil.</span>
            <button
              type="button"
              onClick={onGoToProfile}
              className="px-4 py-1.5 rounded-full bg-[#b3122e] text-white font-semibold text-xs cursor-pointer"
            >
              Compléter mon profil
            </button>
          </div>
        )}

        {inboundConfig?.address && (
          <div className="rounded-xl border border-[#e8d6da] bg-[#fbf3f4] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-2.5 min-w-0">
              <Mail className="w-4 h-4 text-[#b3122e] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs text-[#5d4a4e]">Adresse dédiée aux newsletters</div>
                <div className="font-semibold text-[#1a0d10] truncate">{inboundConfig.address}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyAddress}
              className="px-3.5 py-1.5 rounded-full bg-white border border-[#e8d6da] text-xs font-semibold text-[#1a0d10] inline-flex items-center gap-1.5 hover:bg-[#fde8ec] transition cursor-pointer shrink-0"
            >
              {copiedAddr ? <Check className="w-3.5 h-3.5 text-[#1d7a45]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedAddr ? 'Copiée' : 'Copier l’adresse'}
            </button>
          </div>
        )}

        {tab === 'editions' ? (
          sharedEditions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#e8d6da] bg-[#fbf3f4]/60 px-5 py-6 text-center space-y-2.5">
              <p className="text-sm font-semibold text-[#1a0d10] m-0">
                Aucune édition disponible pour le moment.
              </p>
              <p className="text-xs text-[#5d4a4e] m-0 max-w-md mx-auto leading-relaxed">
                {inboundConfig?.address
                  ? `Transfère la prochaine newsletter cineaste.org à ${inboundConfig.address} ou ajoute-la maintenant manuellement.`
                  : 'Colle le texte d’une newsletter ou importe un fichier .eml : elle pourra servir à tout le monde sans toucher aux boîtes mail.'}
              </p>
              <button
                type="button"
                onClick={() => setTab('add')}
                className="min-h-10 px-5 rounded-full bg-[#b3122e] text-white font-semibold text-sm hover:bg-[#9c1028] transition cursor-pointer"
              >
                Ajouter une édition
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#e8d6da] border border-[#e8d6da] rounded-xl overflow-hidden">
              {sharedEditions.map((ed) => {
                const alreadyDone = analyzedEditions.has(`${ed.subject.trim().toLowerCase()}|${ed.mailDate.trim()}`);
                return (
                  <div
                    key={ed.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white hover:bg-[#fbf3f4]/60 transition"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-semibold text-sm text-[#1a0d10] truncate">{ed.subject}</div>
                      <div className="text-xs text-[#5d4a4e]">
                        {ed.mailDate}
                        {ed.nbDetectees > 0 ? ` · ${ed.nbDetectees} annonces` : ''}
                        {' · '}
                        {ed.origin === 'adresse' ? 'Reçue sur l’adresse dédiée' : 'Partagée'}
                      </div>
                    </div>

                    {alreadyDone ? (
                      <span className="shrink-0 min-h-10 px-4 rounded-full bg-[#e9f7ee] text-[#1d7a45] font-semibold text-xs inline-flex items-center justify-center gap-1.5">
                        <Check className="w-4 h-4" /> Déjà triée
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={analyzing}
                        onClick={() => handleSelectEdition(ed)}
                        className="shrink-0 min-h-10 px-4 rounded-full bg-[#b3122e] text-white font-semibold text-sm hover:bg-[#9c1028] transition cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
                      >
                        {analyzing && <Loader2 className="w-4 h-4 animate-spin" />}
                        Trier pour mon profil
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Titre (ex. Newsletter du 23 décembre)"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none text-sm"
              />
              <label className="min-h-11 px-4 rounded-xl border border-dashed border-[#b3122e]/50 bg-[#fbf3f4] text-sm font-medium text-[#b3122e] inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-[#fde8ec] transition">
                <Upload className="w-4 h-4" />
                <span>Importer un fichier .eml ou .txt</span>
                <input
                  type="file"
                  accept=".eml,.txt,.html,text/plain,text/html,message/rfc822"
                  className="sr-only"
                  onChange={handleFileUpload}
                />
              </label>
            </div>

            <textarea
              rows={6}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setPasteError(null);
              }}
              placeholder="Colle ici le contenu de la newsletter cineaste.org (texte ou HTML)…"
              className="w-full p-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none text-sm resize-y"
            />

            <label className="flex items-start gap-2.5 text-xs text-[#5d4a4e] cursor-pointer">
              <input
                type="checkbox"
                checked={shareWithAll}
                onChange={(e) => setShareWithAll(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#b3122e] shrink-0"
              />
              <span>
                Partager cette édition pour tout le monde (seul le texte brut de la newsletter est commun, jamais ton
                profil ni tes messages).
              </span>
            </label>

            {pasteError && <p className="text-sm text-[#9c1028] m-0">{pasteError}</p>}

            <button
              type="button"
              disabled={analyzing}
              onClick={handleAnalyzePaste}
              className="min-h-11 px-6 rounded-full bg-[#b3122e] text-white font-semibold text-sm inline-flex items-center gap-2 hover:bg-[#9c1028] transition cursor-pointer disabled:opacity-60"
            >
              {analyzing && <Loader2 className="w-4 h-4 animate-spin" />}
              {analyzing ? 'Analyse en cours…' : 'Trier pour mon profil'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
