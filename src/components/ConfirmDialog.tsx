interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirmer',
  cancelLabel = 'Annuler',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
    >
      <div className="bg-white rounded-2xl border border-[#e8d6da] max-w-md w-full p-6 shadow-2xl space-y-4">
        <h3 id="confirm-title" className="text-xl font-bold text-[#1a0d10]">
          {title}
        </h3>
        <p className="text-sm text-[#5d4a4e] leading-relaxed">{description}</p>
        <div className="flex flex-wrap gap-3 justify-end pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-5 py-2.5 rounded-full border-2 border-[#e8d6da] text-[#1a0d10] font-semibold text-sm hover:bg-[#fbf3f4] transition cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`px-5 py-2.5 rounded-full text-white font-semibold text-sm transition cursor-pointer disabled:opacity-60 ${
              danger ? 'bg-[#b3122e] hover:bg-[#9c1028]' : 'bg-[#1d7a45] hover:brightness-110'
            }`}
          >
            {busy ? 'En cours…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
