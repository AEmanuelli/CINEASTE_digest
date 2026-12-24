import { useEffect, useState } from 'react';
import { ArrowDown, Check, Lock, Mail, SlidersHorizontal, X } from 'lucide-react';

interface InfoDrawerProps {
  open: boolean;
  onClose: () => void;
  initialSection?: DrawerTab;
}

export type DrawerTab = 'comment' | 'questions' | 'donnees';

export function InfoDrawer({ open, onClose, initialSection = 'comment' }: InfoDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>(initialSection);

  useEffect(() => {
    if (open) setTab(initialSection);
  }, [open, initialSection]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="À propos"
    >
      <button
        type="button"
        aria-label="Fermer le panneau"
        onClick={onClose}
        className="fixed inset-0 bg-[#1a0d10]/40 backdrop-blur-[1px] cursor-pointer"
      />

      <aside className="relative z-10 w-full max-w-md bg-white h-full shadow-2xl flex flex-col border-l border-[#e8d6da]">
        <div className="px-6 py-4 border-b border-[#e8d6da] flex items-center justify-between gap-4">
          <h2 className="font-display text-2xl text-[#1a0d10] m-0">À propos</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="w-10 h-10 rounded-full hover:bg-[#fbf3f4] text-[#5d4a4e] flex items-center justify-center cursor-pointer transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-3 border-b border-[#e8d6da] flex gap-5 text-sm font-semibold">
          {(
            [
              ['comment', 'Schéma'],
              ['questions', 'Réponses'],
              ['donnees', 'Données'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`pb-3 border-b-2 transition cursor-pointer whitespace-nowrap ${
                tab === id
                  ? 'border-[#b3122e] text-[#b3122e]'
                  : 'border-transparent text-[#5d4a4e] hover:text-[#1a0d10]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6 text-sm text-[#5d4a4e]">
          {tab === 'comment' && (
            <div className="flex flex-col items-center">
              {/* Step 1 */}
              <div className="w-full rounded-2xl border border-[#e8d6da] bg-[#fbf3f4] p-4 flex items-center gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-white border border-[#e8d6da] text-[#b3122e] flex items-center justify-center shrink-0">
                  <Mail className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-[#1a0d10]">1 seule édition reçue pour tous</div>
                  <div className="text-xs text-[#5d4a4e]">Adresse dédiée du site · texte collé · fichier .eml</div>
                </div>
              </div>

              <ArrowDown className="w-4 h-4 text-[#b3122e] my-2" aria-hidden="true" />

              {/* Step 2 */}
              <div className="w-full rounded-2xl border border-[#e8d6da] bg-white p-4 space-y-1">
                <div className="font-bold text-[#1a0d10]">Découpage par rubrique</div>
                <div className="text-xs text-[#5d4a4e] leading-relaxed">
                  Comédiens · Techniciens · Matériel · Financements · Stages · Emplois · Communauté
                </div>
              </div>

              <ArrowDown className="w-4 h-4 text-[#b3122e] my-2" aria-hidden="true" />

              {/* Step 3 + side branch */}
              <div className="w-full grid grid-cols-12 gap-2.5 items-stretch">
                <div className="col-span-8 rounded-2xl border border-[#e8d6da] bg-white p-4 flex items-start gap-2.5">
                  <SlidersHorizontal className="w-4 h-4 text-[#b3122e] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-bold text-[#1a0d10]">Passe privée sur ton profil</div>
                    <div className="text-xs text-[#5d4a4e]">Rubriques, lieu, métiers, matériel, critères</div>
                  </div>
                </div>
                <div className="col-span-4 rounded-2xl border border-dashed border-[#e8d6da] bg-[#fbf3f4] p-3 flex flex-col justify-center text-center">
                  <div className="text-xs font-semibold text-[#5d4a4e]">Écartées</div>
                  <div className="text-[11px] text-[#5d4a4e] leading-snug mt-0.5">
                    Dates passées · refus
                  </div>
                </div>
              </div>

              <ArrowDown className="w-4 h-4 text-[#b3122e] my-2" aria-hidden="true" />

              {/* Step 4 */}
              <div className="w-full rounded-2xl border border-[#1d7a45]/30 bg-[#e9f7ee]/60 p-4 flex items-center gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-white border border-[#1d7a45]/25 text-[#1d7a45] flex items-center justify-center shrink-0">
                  <Check className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-[#1a0d10]">Messages prêts à envoyer</div>
                  <div className="text-xs text-[#5d4a4e]">
                    Ouvrir dans ta messagerie ou copier en 1 clic
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'questions' && (
            <ul className="list-none p-0 m-0 divide-y divide-[#e8d6da]">
              <li className="pb-3.5 text-[#1a0d10]">
                Aucun accès à ta boîte mail n&apos;est demandé : le site ne lit jamais tes e-mails.
              </li>
              <li className="py-3.5 text-[#1a0d10]">
                La newsletter cineaste.org étant identique pour tout le monde, une seule édition suffit ; seule une
                passe privée est exécutée pour ton profil.
              </li>
              <li className="py-3.5 text-[#1a0d10]">
                Aucun message ne part automatiquement : tu ouvres ta messagerie ou tu copies le texte en un clic.
              </li>
              <li className="py-3.5 text-[#1a0d10]">
                Une information absente (âge, tarif, lieu) n&apos;élimine jamais une annonce.
              </li>
              <li className="py-3.5 text-[#1a0d10]">
                Les adresses de contact sont extraites de l&apos;annonce d&apos;origine, jamais inventées.
              </li>
              <li className="py-3.5 text-[#1a0d10]">
                Les critères physiques ne s&apos;appliquent qu&apos;à la rubrique comédiens.
              </li>
              <li className="pt-3.5 text-[#1a0d10]">
                1 analyse par édition reçue et par profil (avec un plafond quotidien global pour rester gratuit).
              </li>
            </ul>
          )}

          {tab === 'donnees' && (
            <div className="space-y-5">
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-[#b3122e] shrink-0 mt-0.5" />
                <p className="m-0 text-[#1a0d10] leading-relaxed">
                  Ton profil, tes analyses et tes messages sont sauvegardés dans ton compte privé et accessibles sur
                  tous tes appareils. Personne d&apos;autre ne peut les consulter.
                </p>
              </div>
              <p className="pt-4 border-t border-[#e8d6da] m-0 leading-relaxed">
                Aucun accès à ta boîte mail. Seul le texte brut des éditions reçues sur l&apos;adresse dédiée ou
                partagées manuellement est commun à tous.
              </p>
              <p className="pt-4 border-t border-[#e8d6da] text-xs text-[#5d4a4e] m-0">
                Projet indépendant, sans lien avec cineaste.org.
              </p>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
