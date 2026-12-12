import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';

interface AccessGateProps {
  onUnlocked: (token: string) => void;
}

interface AccessStatus {
  configured: boolean;
  claimed: boolean;
  platform?: string;
}

export function AccessGate({ onUnlocked }: AccessGateProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [status, setStatus] = useState<AccessStatus>({ configured: true, claimed: true });
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [showConfirmPasscode, setShowConfirmPasscode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const loadStatus = async () => {
      try {
        const res = await fetch('/api/access/status', { cache: 'no-store' });
        if (!res.ok) throw new Error('Impossible de vérifier le statut d’accès.');
        const data = (await res.json()) as AccessStatus;
        if (!cancelled) {
          setStatus(data);
        }
      } catch {
        if (!cancelled) {
          setStatus({ configured: true, claimed: true });
        }
      } finally {
        if (!cancelled) setStatusLoading(false);
      }
    };
    void loadStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  const needsFirstRunSetup = !status.configured && !status.claimed && status.platform !== 'netlify';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmed = passcode.trim();
    if (!trimmed) {
      setError('Veuillez saisir le code d’accès.');
      return;
    }

    if (needsFirstRunSetup) {
      if (trimmed.length < 4) {
        setError('Le code d’accès doit contenir au moins 4 caractères.');
        return;
      }
      if (trimmed !== confirmPasscode.trim()) {
        setError('Les deux saisies ne correspondent pas.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = needsFirstRunSetup ? '/api/access/setup' : '/api/access/verify';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
      });

      const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setError(data.error || 'Code d’accès incorrect.');
        return;
      }

      setPasscode('');
      setConfirmPasscode('');
      setShowPasscode(false);
      setShowConfirmPasscode(false);
      onUnlocked(data.token);
    } catch {
      setError('Erreur réseau lors de la vérification du code d’accès.');
    } finally {
      setSubmitting(false);
    }
  };

  if (statusLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Vérification de l’accès sécurisé...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 space-y-6">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Tournée &amp; Relève
            </h1>
            <p className="text-xs text-slate-500">
              {needsFirstRunSetup
                ? 'Configuration initiale : définissez le code d’accès partagé du cabinet.'
                : 'Accès réservé à l’équipe du cabinet. Saisissez le code d’accès.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="cabinet-passcode" className="block text-xs font-medium text-slate-700 mb-1.5">
              {needsFirstRunSetup ? 'Nouveau code d’accès' : 'Code d’accès'}
            </label>
            <div className="relative">
              <input
                id="cabinet-passcode"
                type={showPasscode ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete={needsFirstRunSetup ? 'new-password' : 'current-password'}
                required
                autoFocus
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="••••••"
                className="w-full pl-3.5 pr-11 py-2.5 text-sm font-mono-tabular tracking-widest bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
              <button
                type="button"
                onClick={() => setShowPasscode((prev) => !prev)}
                aria-label={showPasscode ? 'Masquer le code d’accès' : 'Afficher le code d’accès'}
                title={showPasscode ? 'Masquer le code' : 'Afficher le code'}
                className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {needsFirstRunSetup && (
            <div>
              <label htmlFor="cabinet-passcode-confirm" className="block text-xs font-medium text-slate-700 mb-1.5">
                Confirmer le code d’accès
              </label>
              <div className="relative">
                <input
                  id="cabinet-passcode-confirm"
                  type={showConfirmPasscode ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="new-password"
                  required
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="••••••"
                  className="w-full pl-3.5 pr-11 py-2.5 text-sm font-mono-tabular tracking-widest bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPasscode((prev) => !prev)}
                  aria-label={showConfirmPasscode ? 'Masquer la confirmation' : 'Afficher la confirmation'}
                  title={showConfirmPasscode ? 'Masquer le code' : 'Afficher le code'}
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showConfirmPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {error && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {submitting
              ? 'Vérification...'
              : needsFirstRunSetup
              ? 'Enregistrer le code et accéder'
              : 'Déverrouiller l’application'}
          </button>
        </form>
      </div>
    </div>
  );
}
