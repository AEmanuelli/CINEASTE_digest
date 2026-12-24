import { useState } from 'react';
import { Check, ChevronRight, Mail, X } from 'lucide-react';

type PersonaId = 'comedienne' | 'chefop' | 'prod';

interface DemoAnnouncement {
  id: string;
  numero: number;
  rubrique: string;
  titre: string;
  decisions: Record<
    PersonaId,
    | {
        kept: true;
        statut: string;
        raison: string;
        to: string;
        objet: string;
        corps: string;
        notes: string[];
      }
    | {
        kept: false;
        raison: string;
      }
  >;
}

const PERSONAS: Array<{
  id: PersonaId;
  label: string;
  resume: string;
}> = [
  {
    id: 'comedienne',
    label: 'Comédienne',
    resume: '29 ans · Lyon · Sans figuration',
  },
  {
    id: 'chefop',
    label: 'Chef opérateur',
    resume: 'Paris · Kit Sony FX6 · Juillet',
  },
  {
    id: 'prod',
    label: 'Prod / Réal',
    resume: 'Bordeaux · Court métrage en écriture',
  },
];

const DEMO_ITEMS: DemoAnnouncement[] = [
  {
    id: 'a1',
    numero: 1,
    rubrique: 'Comédiens',
    titre: 'Long-métrage « Ligne 7 » — Rôle Sarah',
    decisions: {
      comedienne: {
        kept: true,
        statut: 'Rémunéré',
        raison: 'Âge dans ta marge et tournage à Lyon',
        to: 'casting@ligne7-films.example',
        objet: 'Candidature – rôle de Sarah (« Ligne 7 »)',
        corps: `Bonjour,

L’ancrage lyonnais de « Ligne 7 » et le profil de Sarah m’ont tout de suite donné envie de vous écrire. Comédienne de 29 ans basée à Lyon, je suis disponible en septembre et habituée aux tournages en extérieur.

Mon CV et ma bande démo : [lien de ton profil].

Seriez-vous disponibles pour un premier échange ou un essai vidéo ?

Bien cordialement,
Camille`,
        notes: ['Adresse extraite de l’annonce', 'Aucun crédit inventé'],
      },
      chefop: { kept: false, raison: 'Hors de tes rubriques' },
      prod: { kept: false, raison: 'Hors de tes rubriques' },
    },
  },
  {
    id: 'a2',
    numero: 2,
    rubrique: 'Techniciens',
    titre: 'Chef opérateur + caméra pour clip',
    decisions: {
      comedienne: { kept: false, raison: 'Hors de tes rubriques' },
      chefop: {
        kept: true,
        statut: 'Rémunéré',
        raison: 'Kit Sony FX6 déclaré dans ton profil',
        to: 'prod@atelier-nocturne.example',
        objet: 'Chef opérateur avec Sony FX6 – clip mi-juillet',
        corps: `Bonjour,

Je tourne régulièrement avec ma Sony FX6 à Paris et je suis libre mi-juillet sur les deux journées prévues. Je peux venir équipé caméra et optiques.

Mon showreel : [lien de ton profil].

Avez-vous déjà une référence visuelle ou un lieu arrêté ?

Bien à vous,
Yanis`,
        notes: ['Matériel du profil repris', 'Dispo juillet vérifiée'],
      },
      prod: { kept: false, raison: 'Hors de tes rubriques' },
    },
  },
  {
    id: 'a3',
    numero: 3,
    rubrique: 'Comédiens',
    titre: 'Figuration café — Court étudiant',
    decisions: {
      comedienne: { kept: false, raison: 'Figuration et bénévole hors zone' },
      chefop: { kept: false, raison: 'Hors de tes rubriques' },
      prod: { kept: false, raison: 'Hors de tes rubriques' },
    },
  },
  {
    id: 'a4',
    numero: 4,
    rubrique: 'Financements',
    titre: 'Résidence d’écriture court métrage',
    decisions: {
      comedienne: { kept: false, raison: 'Hors de tes rubriques' },
      chefop: { kept: false, raison: 'Hors de tes rubriques' },
      prod: {
        kept: true,
        statut: 'Opportunité',
        raison: 'Court métrage en écriture · échéance 15 août',
        to: 'residence@pole-image.example',
        objet: 'Renseignement – résidence court métrage',
        corps: `Bonjour,

Je développe actuellement un court métrage depuis Bordeaux et votre résidence m’intéresse avant l’échéance du 15 août.

Faut-il déjà un coproducteur attaché pour déposer un dossier en développement ?

Merci par avance,
Inès`,
        notes: ['Date limite exacte reprise', 'Ton adapté à une demande d’info'],
      },
    },
  },
  {
    id: 'a5',
    numero: 5,
    rubrique: 'Matériel',
    titre: 'Location optiques Zeiss CP.3 (série 5)',
    decisions: {
      comedienne: { kept: false, raison: 'Hors de tes rubriques' },
      chefop: {
        kept: true,
        statut: 'À vérifier',
        raison: 'Complémentaire à ta Sony FX6',
        to: 'loc@optiques-ouest.example',
        objet: 'Disponibilité série Zeiss CP.3 – week-end',
        corps: `Bonjour,

Votre série Zeiss CP.3 au tarif associatif m’intéresse pour compléter ma Sony FX6.

Est-elle disponible en monture E ou PL, et sous quel délai faut-il réserver ?

Merci d’avance,
Yanis`,
        notes: ['Question technique ciblée', 'Aucun accès à ta boîte mail'],
      },
      prod: {
        kept: true,
        statut: 'À vérifier',
        raison: 'Envoi possible vers Bordeaux',
        to: 'loc@optiques-ouest.example',
        objet: 'Location Zeiss CP.3 (envoi Bordeaux)',
        corps: `Bonjour,

En préparation d’un court métrage à Bordeaux, votre mention d’envoi possible avec tarif associatif a retenu mon attention.

Quelles sont les conditions d’assurance et les frais d’expédition pour un week-end ?

Bien cordialement,
Inès`,
        notes: ['Relève l’envoi hors Paris', 'Modifiable avant envoi'],
      },
    },
  },
  {
    id: 'a6',
    numero: 6,
    rubrique: 'Stages',
    titre: 'Atelier montage DaVinci Resolve',
    decisions: {
      comedienne: { kept: false, raison: 'Hors de tes rubriques' },
      chefop: { kept: false, raison: 'Date d’inscription passée' },
      prod: { kept: false, raison: 'Date d’inscription passée' },
    },
  },
];

export function LiveDemoSection() {
  const [personaId, setPersonaId] = useState<PersonaId | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string>('a1');

  const handleTogglePersona = (next: PersonaId) => {
    if (personaId === next) {
      setPersonaId(null);
      return;
    }
    setPersonaId(next);
    const firstKept = DEMO_ITEMS.find((item) => item.decisions[next].kept);
    if (firstKept) setSelectedItemId(firstKept.id);
  };

  const activePersona = personaId ? PERSONAS.find((p) => p.id === personaId) || null : null;
  const keptItems = personaId ? DEMO_ITEMS.filter((item) => item.decisions[personaId].kept) : [];
  const droppedCount = personaId ? DEMO_ITEMS.length - keptItems.length : 0;
  const resolvedItem =
    personaId ? keptItems.find((item) => item.id === selectedItemId) || keptItems[0] : null;
  const resolvedDecision =
    personaId && resolvedItem ? resolvedItem.decisions[personaId] : null;

  return (
    <div className="w-full space-y-4">
      {/* Minimal examples bar */}
      <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-[#e8d6da] bg-white px-4 py-2.5">
        <span className="text-xs font-semibold text-[#5d4a4e] mr-1 whitespace-nowrap">
          Exemples
        </span>
        {PERSONAS.map((persona) => {
          const active = persona.id === personaId;
          return (
            <button
              key={persona.id}
              type="button"
              aria-pressed={active}
              onClick={() => handleTogglePersona(persona.id)}
              className={`px-3.5 py-1.5 rounded-full text-sm font-semibold transition cursor-pointer whitespace-nowrap min-h-9 ${
                active
                  ? 'bg-[#b3122e] text-white'
                  : 'bg-[#fbf3f4] text-[#1a0d10] hover:bg-[#fde8ec]'
              }`}
            >
              {persona.label}
            </button>
          );
        })}
        {personaId && (
          <button
            type="button"
            onClick={() => setPersonaId(null)}
            aria-label="Fermer l'exemple"
            className="ml-1 w-8 h-8 rounded-full text-[#5d4a4e] hover:bg-[#fbf3f4] flex items-center justify-center cursor-pointer transition"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Expandable clean preview */}
      {personaId && activePersona && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#5d4a4e]">
            <span>{activePersona.resume}</span>
            <span className="tabular-nums">
              {keptItems.length} retenue{keptItems.length > 1 ? 's' : ''} · {droppedCount} écartée{droppedCount > 1 ? 's' : ''} · exemple illustratif
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-6 bg-white rounded-2xl border border-[#e8d6da] overflow-hidden divide-y divide-[#e8d6da]">
              {DEMO_ITEMS.map((item) => {
                const dec = item.decisions[personaId];
                const isSelected = dec.kept && resolvedItem?.id === item.id;

                if (dec.kept) {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedItemId(item.id)}
                      className={`w-full text-left px-4 py-3 transition cursor-pointer flex items-center justify-between gap-3 ${
                        isSelected ? 'bg-[#fbf3f4]' : 'bg-white hover:bg-[#fbf3f4]/60'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="font-semibold text-[#1d7a45] inline-flex items-center gap-1">
                            <Check className="w-3.5 h-3.5 shrink-0" /> Retenue
                          </span>
                          <span aria-hidden="true" className="text-[#c4b0b4]">·</span>
                          <span className="text-[#5d4a4e]">{dec.statut}</span>
                        </div>
                        <div className="text-sm font-semibold text-[#1a0d10] truncate">
                          {item.titre}
                        </div>
                        <p className="text-xs text-[#5d4a4e] m-0">{dec.raison}</p>
                      </div>
                      <ChevronRight
                        className={`w-4 h-4 shrink-0 ${
                          isSelected ? 'text-[#b3122e]' : 'text-[#c4b0b4]'
                        }`}
                      />
                    </button>
                  );
                }

                return (
                  <div key={item.id} className="px-4 py-2.5 opacity-55">
                    <div className="text-xs text-[#5d4a4e] flex items-center gap-1">
                      <X className="w-3 h-3 shrink-0" /> Écartée · {dec.raison}
                    </div>
                    <div className="text-sm text-[#5d4a4e] line-through decoration-[#c4b0b4] truncate">
                      {item.titre}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="lg:col-span-6 bg-white rounded-2xl border border-[#e8d6da] overflow-hidden flex flex-col">
              {resolvedItem && resolvedDecision && resolvedDecision.kept && (
                <>
                  <div className="px-4 py-3 border-b border-[#e8d6da] flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#1a0d10] inline-flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-[#b3122e]" /> Brouillon préparé
                    </span>
                    <span className="text-[#5d4a4e]">Modifiable</span>
                  </div>
                  <div className="px-4 py-2.5 border-b border-[#e8d6da] text-xs space-y-1">
                    <div className="flex gap-2">
                      <span className="text-[#5d4a4e] w-10 shrink-0">À</span>
                      <span className="text-[#1a0d10] break-all">{resolvedDecision.to}</span>
                    </div>
                    <div className="flex gap-2">
                      <span className="text-[#5d4a4e] w-10 shrink-0">Objet</span>
                      <span className="font-semibold text-[#1a0d10]">{resolvedDecision.objet}</span>
                    </div>
                  </div>
                  <pre className="flex-1 px-4 py-4 whitespace-pre-wrap font-sans text-sm leading-relaxed text-[#1a0d10] m-0">
                    {resolvedDecision.corps}
                  </pre>
                  <div className="px-4 py-2.5 border-t border-[#e8d6da] bg-[#fbf3f4] text-xs text-[#5d4a4e]">
                    {resolvedDecision.notes.join(' · ')}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
