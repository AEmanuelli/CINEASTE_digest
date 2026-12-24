import { useState, type FormEvent } from 'react';
import { LiveDemoSection } from './LiveDemoSection';
import { InfoDrawer, type DrawerTab } from './InfoDrawer';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SignedOutLandingProps {
  onGoogleSignIn: () => void;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (email: string, password: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  isBusy: boolean;
  notice: { type: 'error' | 'ok'; text: string } | null;
}

export function SignedOutLanding({
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onResetPassword,
  isBusy,
  notice,
}: SignedOutLandingProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('comment');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const openDrawer = (tab: DrawerTab) => {
    setDrawerTab(tab);
    setDrawerOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || password.length < 6) return;
    if (mode === 'signin') {
      await onEmailSignIn(email, password);
    } else {
      await onEmailSignUp(email, password);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#fbf3f4] text-[#1a0d10]">
      <header className="px-[max(4vw,16px)]">
        <div className="max-w-[1040px] mx-auto flex items-center justify-between gap-6 h-16">
          <span className="font-display text-2xl tracking-wide text-[#b3122e] whitespace-nowrap shrink-0">
            Cinéaste Digest
          </span>

          <div className="flex items-center gap-5 shrink-0 text-sm font-semibold text-[#5d4a4e]">
            <button
              type="button"
              onClick={() => openDrawer('comment')}
              className="hover:text-[#1a0d10] transition cursor-pointer whitespace-nowrap"
            >
              Schéma
            </button>
            <button
              type="button"
              onClick={() => openDrawer('questions')}
              className="hover:text-[#1a0d10] transition cursor-pointer whitespace-nowrap"
            >
              Réponses
            </button>
            <button
              type="button"
              onClick={() => openDrawer('donnees')}
              className="hidden sm:inline hover:text-[#1a0d10] transition cursor-pointer whitespace-nowrap"
            >
              Données
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col justify-center max-w-[1040px] w-full mx-auto px-[max(4vw,16px)] py-8 space-y-8">
        <div className="text-center max-w-[660px] mx-auto space-y-3">
          <h1 className="font-display text-[clamp(38px,5.8vw,62px)] leading-[1.03] text-[#1a0d10] m-0 text-balance">
            40 annonces reçues. Les 3 qui te concernent.
          </h1>
          <p className="text-[16px] text-[#5d4a4e] leading-relaxed m-0">
            Une édition partagée, triée sur ton profil privé — sans jamais accéder à tes mails.
          </p>
        </div>

        <div className="w-full max-w-[400px] mx-auto bg-white rounded-2xl border border-[#e8d6da] p-5 space-y-4">
          <div className="grid grid-cols-2 rounded-full bg-[#fbf3f4] p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setMode('signin')}
              className={`py-2 rounded-full transition cursor-pointer ${
                mode === 'signin' ? 'bg-white text-[#1a0d10] shadow-xs' : 'text-[#5d4a4e]'
              }`}
            >
              Connexion
            </button>
            <button
              type="button"
              onClick={() => setMode('signup')}
              className={`py-2 rounded-full transition cursor-pointer ${
                mode === 'signup' ? 'bg-white text-[#1a0d10] shadow-xs' : 'text-[#5d4a4e]'
              }`}
            >
              Créer un compte
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ton@email.fr"
              className="w-full min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none text-sm"
            />
            <input
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signin' ? 'Mot de passe' : 'Mot de passe (6 caractères min.)'}
              className="w-full min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none text-sm"
            />

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-11 rounded-full bg-[#b3122e] text-white font-semibold text-sm hover:bg-[#9c1028] transition cursor-pointer disabled:opacity-60"
            >
              {mode === 'signin' ? 'Entrer dans mon espace' : 'Créer mon espace privé'}
            </button>
          </form>

          {mode === 'signin' && (
            <div className="text-center">
              <button
                type="button"
                disabled={isBusy || !email.trim()}
                onClick={() => void onResetPassword(email)}
                className="text-xs font-medium text-[#5d4a4e] hover:text-[#b3122e] underline cursor-pointer disabled:opacity-50"
              >
                Mot de passe oublié ?
              </button>
            </div>
          )}

          {notice && (
            <p
              role={notice.type === 'error' ? 'alert' : 'status'}
              className={`text-xs rounded-xl px-3.5 py-2.5 m-0 border ${
                notice.type === 'ok'
                  ? 'bg-[#e9f7ee] text-[#1d7a45] border-[#b9e5c9]'
                  : 'bg-[#fbf3f4] text-[#9c1028] border-[#e8d6da]'
              }`}
            >
              {notice.text}
            </p>
          )}

          <div className="pt-2 border-t border-[#e8d6da] flex flex-col items-center gap-2">
            <span className="text-[11px] text-[#5d4a4e]">ou avec Google</span>
            <GoogleSignInButton onClick={onGoogleSignIn} disabled={isBusy} />
          </div>
        </div>

        <LiveDemoSection />
      </main>

      <InfoDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        initialSection={drawerTab}
      />
    </div>
  );
}
