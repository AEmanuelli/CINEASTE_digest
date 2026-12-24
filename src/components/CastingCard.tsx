import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Mail,
  Trash2,
} from 'lucide-react';
import {
  CATEGORY_LABELS,
  LIMITS,
  type CastingItemRecord,
  type CastingLevel,
  type CastingStatus,
} from '../shared/types';

const LEVEL_META: Record<CastingLevel, { label: string; border: string; badge: string }> = {
  haute: {
    label: 'Rémunéré',
    border: 'border-l-[#2e9e5b]',
    badge: 'text-[#1d7a45] bg-[#e9f7ee]',
  },
  normale: {
    label: 'Frais couverts',
    border: 'border-l-[#e0a21a]',
    badge: 'text-[#8a5d00] bg-[#fff5db]',
  },
  basse: {
    label: 'Bénévole',
    border: 'border-l-[#8a8fa0]',
    badge: 'text-[#4d5260] bg-[#f1f2f5]',
  },
};

const STATUS_OPTIONS: Array<{ value: CastingStatus; label: string }> = [
  { value: 'nouveau', label: 'À traiter' },
  { value: 'brouillon', label: 'Brouillon prêt' },
  { value: 'envoye', label: 'Envoyée' },
  { value: 'refuse', label: 'Écartée' },
  { value: 'archive', label: 'Archivée' },
];

interface CastingCardProps {
  item: CastingItemRecord;
  onSaveDraft: (id: string, mailObjet: string, mailCorps: string, notes: string) => Promise<void>;
  onChangeStatus: (id: string, statut: CastingStatus) => Promise<void>;
  onRequestDelete: (item: CastingItemRecord) => void;
}

export function CastingCard({
  item,
  onSaveDraft,
  onChangeStatus,
  onRequestDelete,
}: CastingCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [objet, setObjet] = useState(item.mailObjet);
  const [corps, setCorps] = useState(item.mailCorps);
  const [notes, setNotes] = useState(item.notes);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  const meta = LEVEL_META[item.niveau] || LEVEL_META.basse;
  const catLabel = CATEGORY_LABELS[item.categorie || 'autre'] || 'Autre';
  const isLocked = item.statut === 'envoye';
  const mailtoHref = item.contactEmail
    ? `mailto:${item.contactEmail}?subject=${encodeURIComponent(objet)}&body=${encodeURIComponent(corps)}`
    : '';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`Objet : ${objet}\n\n${corps}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveDraft(item.id, objet, corps, notes);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <article
      className={`bg-white rounded-2xl border border-[#e8d6da] border-l-[6px] ${meta.border} p-5 shadow-xs space-y-3`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className={`px-2.5 py-0.5 rounded-full ${meta.badge}`}>
              {meta.label} · {item.score}/100
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#fbf3f4] text-[#9c1028] border border-[#e8d6da]">
              {catLabel}
            </span>
            {item.numero > 0 && item.numero < 9000 && (
              <span className="text-[#5d4a4e]">#{item.numero}</span>
            )}
          </div>
          <h3 className="text-lg font-bold text-[#1a0d10] leading-snug">{item.titre}</h3>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label="Statut de la candidature"
            value={item.statut}
            onChange={(e) => onChangeStatus(item.id, e.target.value as CastingStatus)}
            className="min-h-9 px-3 rounded-full border border-[#e8d6da] bg-[#fbf3f4] text-xs font-semibold text-[#1a0d10] cursor-pointer"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onRequestDelete(item)}
            aria-label="Supprimer cette annonce"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#5d4a4e] hover:text-[#b3122e] hover:bg-[#fbf3f4] transition cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {item.raison && (
        <p className="text-sm text-[#1a0d10] m-0">
          <strong className="font-semibold">Pourquoi toi :</strong> {item.raison}
        </p>
      )}
      {item.details && (
        <p className="text-sm text-[#5d4a4e] m-0">
          <strong className="font-semibold text-[#1a0d10]">Détails :</strong> {item.details}
        </p>
      )}
      {item.description && (
        <p className="text-sm text-[#5d4a4e] m-0 leading-relaxed">{item.description}</p>
      )}

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        {mailtoHref && (
          <a
            href={mailtoHref}
            className="min-h-10 px-4 rounded-full bg-[#b3122e] text-white font-semibold text-sm inline-flex items-center gap-2 hover:bg-[#9c1028] transition"
          >
            <Mail className="w-4 h-4" /> Ouvrir ma messagerie
          </a>
        )}

        <button
          type="button"
          onClick={handleCopy}
          className="min-h-10 px-4 rounded-full border-2 border-[#b3122e] text-[#b3122e] font-semibold text-sm inline-flex items-center gap-2 hover:bg-[#fbf3f4] transition cursor-pointer"
        >
          {copied ? <Check className="w-4 h-4 text-[#1d7a45]" /> : <Copy className="w-4 h-4" />}
          {copied ? 'Copié' : 'Copier le mail'}
        </button>

        {item.lien && (
          <a
            href={item.lien}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-10 px-4 rounded-full bg-[#ffd23f] text-[#1a0d10] font-semibold text-sm inline-flex items-center gap-2 hover:brightness-105 transition"
          >
            <ExternalLink className="w-4 h-4" /> Candidater en ligne
          </a>
        )}

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="min-h-10 px-3.5 rounded-full text-sm font-semibold text-[#5d4a4e] hover:bg-[#fbf3f4] hover:text-[#1a0d10] inline-flex items-center gap-1 transition cursor-pointer ml-auto"
        >
          <span>{expanded ? 'Masquer le mail' : 'Relire / modifier le mail'}</span>
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
      </div>

      {item.contactEmail && (
        <div className="text-xs text-[#5d4a4e]">
          Contact : {item.contactNom ? `${item.contactNom} — ` : ''}
          <span className="font-medium text-[#1a0d10]">{item.contactEmail}</span>
        </div>
      )}

      {expanded && (
        <div className="pt-3 mt-2 border-t border-[#e8d6da] space-y-3">
          {isLocked && (
            <p className="text-xs text-[#1d7a45] bg-[#e9f7ee] rounded-lg px-3 py-2 font-medium">
              Candidature marquée comme envoyée : le texte est verrouillé pour garder ton historique intact. Tu peux
              toujours modifier tes notes privées.
            </p>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-[#5d4a4e]">Objet</span>
            <input
              type="text"
              disabled={isLocked}
              maxLength={LIMITS.mailObjet}
              value={objet}
              onChange={(e) => {
                setObjet(e.target.value);
                setSaved(false);
              }}
              className="min-h-10 px-3 rounded-xl border border-[#e8d6da] bg-white text-sm disabled:bg-[#fbf3f4]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-[#5d4a4e]">Message</span>
            <textarea
              rows={7}
              disabled={isLocked}
              maxLength={LIMITS.mailCorps}
              value={corps}
              onChange={(e) => {
                setCorps(e.target.value);
                setSaved(false);
              }}
              className="p-3 rounded-xl border border-[#e8d6da] bg-white text-sm leading-relaxed disabled:bg-[#fbf3f4]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-[#5d4a4e]">Notes privées</span>
            <textarea
              rows={2}
              maxLength={LIMITS.notes}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                setSaved(false);
              }}
              placeholder="Ex. rappel prévu le 5 janvier, contact sympa…"
              className="p-3 rounded-xl border border-[#e8d6da] bg-white text-sm"
            />
          </label>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className={`min-h-10 px-4 rounded-full text-sm font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60 ${
                saved ? 'bg-[#1d7a45] text-white' : 'bg-[#1a0d10] text-white hover:opacity-90'
              }`}
            >
              {saved ? <Check className="w-4 h-4" /> : null}
              {saved ? 'Sauvegardé' : saving ? 'Sauvegarde…' : 'Sauvegarder'}
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-10 px-4 rounded-full border border-[#e8d6da] text-sm font-semibold text-[#1a0d10] inline-flex items-center gap-1.5 hover:bg-[#fbf3f4] transition cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-[#1d7a45]" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copié' : 'Copier le mail'}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
