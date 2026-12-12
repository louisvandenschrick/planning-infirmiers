import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { CalendarPlus, Lock, LogOut } from 'lucide-react';
import { AccessGate } from './components/AccessGate';
import { AnnualScheduleView } from './components/AnnualScheduleView';
import { CellInspectorDrawer } from './components/CellInspectorDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MonthlyScheduleView } from './components/MonthlyScheduleView';
import { ReplacementModal } from './components/ReplacementModal';
import { ReplacementsHub } from './components/ReplacementsHub';
import { TeamProfilesView } from './components/TeamProfilesView';
import { auth, googleProvider } from './firebase';
import {
  acceptReplacementRequest,
  cancelReplacementRequest,
  createReplacementRequest,
  deleteReplacementRequest,
  ensureCabinetInitialized,
  removeDayOverride,
  renameSubstituteQuick,
  reopenReplacementRequest,
  subscribeToCabinet,
  subscribeToNurses,
  subscribeToOverrides,
  subscribeToReplacements,
  swapNurseShiftsForDay,
  updateCabinetSettings,
  updateNurseProfile,
  upsertDayOverride,
} from './services/cabinetService';
import {
  Cabinet,
  DayOverride,
  NurseProfile,
  ReplacementRequest,
  ResolvedCell,
} from './types/planning';
import { resolveScheduleForDates } from './utils/planningEngine';

type NavTab = 'mensuel' | 'annuel' | 'equipe' | 'remplacements';

function PlanningApp({ onLockApp }: { onLockApp: () => void }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState('');

  const [cabinet, setCabinet] = useState<Cabinet | null>(null);
  const [nurses, setNurses] = useState<NurseProfile[]>([]);
  const [replacements, setReplacements] = useState<ReplacementRequest[]>([]);
  const [overrides, setOverrides] = useState<DayOverride[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('mensuel');
  const [selectedYear, setSelectedYear] = useState<number>(2027);
  const [selectedMonth, setSelectedMonth] = useState<number>(0); // 0 = Janvier
  const [focusedNurseId, setFocusedNurseId] = useState<string>('all');

  // Modal & Drawer state
  const [repModalOpen, setRepModalOpen] = useState(false);
  const [repModalRequesterId, setRepModalRequesterId] = useState<string | undefined>(undefined);
  const [repModalDate, setRepModalDate] = useState<string | undefined>(undefined);

  const [inspectedCell, setInspectedCell] = useState<{
    cell: ResolvedCell;
    nurse: NurseProfile;
  } | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      setCabinet(null);
      setNurses([]);
      setReplacements([]);
      setOverrides([]);
      return;
    }

    let unsubCab: (() => void) | undefined;
    let unsubNurses: (() => void) | undefined;
    let unsubRep: (() => void) | undefined;
    let unsubOv: (() => void) | undefined;
    let cancelled = false;

    const init = async () => {
      setLoadingWorkspace(true);
      try {
        const cab = await ensureCabinetInitialized(user.uid, user.displayName || 'Responsable');
        if (cancelled) return;
        setCabinet(cab);
        setSelectedYear(cab.baseYear || 2027);

        unsubCab = subscribeToCabinet(cab.id, (updated) => setCabinet(updated));
        unsubNurses = subscribeToNurses(cab.id, (list) => setNurses(list));
        unsubRep = subscribeToReplacements(cab.id, (list) => setReplacements(list));
        unsubOv = subscribeToOverrides(cab.id, (list) => setOverrides(list));
      } finally {
        if (!cancelled) setLoadingWorkspace(false);
      }
    };

    void init();

    return () => {
      cancelled = true;
      unsubCab?.();
      unsubNurses?.();
      unsubRep?.();
      unsubOv?.();
    };
  }, [authReady, user]);

  const inspectedDayCells = useMemo(() => {
    if (!inspectedCell || !cabinet) return null;
    const sched = resolveScheduleForDates(
      [inspectedCell.cell.date],
      nurses.filter((n) => n.isActive),
      overrides,
      replacements,
      cabinet.cycleAnchorDate
    );
    return sched.get(inspectedCell.cell.date) ?? null;
  }, [inspectedCell, cabinet, nurses, overrides, replacements]);

  const pendingReplacementsCount = useMemo(
    () => replacements.filter((r) => r.status === 'pending').length,
    [replacements]
  );

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Connexion Google annulée ou bloquée.'
      );
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Chargement de l’espace de planning...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 space-y-6">
          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Tournée &amp; Relève
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Planning annuel et mensuel pour cabinet de 6 infirmières (4 permanents et 2 remplaçants) : roulement sur 28 jours, secteurs Marzy, Fourchambault, La Garde et Renfort, remplacements en direct et édition PDF.
            </p>
          </div>

          <div className="border-t border-b border-slate-100 py-4 grid grid-cols-2 gap-3 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span className="w-3.5 h-3.5 rounded-[3px] bg-sky-400 border border-sky-600/40 shrink-0" />
              <span>La Garde (Bleu)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3.5 h-3.5 rounded-[3px] bg-green-400 border border-green-600/40 shrink-0" />
              <span>Marzy (Vert)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3.5 h-3.5 rounded-[3px] bg-yellow-300 border border-yellow-600/40 shrink-0" />
              <span>Fourchambault (Jaune)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3.5 h-3.5 rounded-[3px] bg-amber-700 border border-amber-900/50 shrink-0" />
              <span>Renfort samedi (Marron)</span>
            </div>
          </div>

          {authError && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {authError}
            </p>
          )}

          <button
            type="button"
            onClick={handleSignIn}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Se connecter avec Google
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 no-print">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('mensuel')}
            className="text-base font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Tournée &amp; Relève
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
            {(
              [
                { id: 'mensuel', label: 'Mensuel' },
                { id: 'annuel', label: 'Annuel' },
                { id: 'equipe', label: `Équipe (${nurses.length || 6})` },
                {
                  id: 'remplacements',
                  label:
                    pendingReplacementsCount > 0
                      ? `Remplacements (${pendingReplacementsCount})`
                      : 'Remplacements',
                },
              ] as const
            ).map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-slate-900 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setRepModalRequesterId(focusedNurseId !== 'all' ? focusedNurseId : undefined);
                setRepModalDate(undefined);
                setRepModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Demander remplacement</span>
              <span className="sm:hidden">Remplacement</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Contextual Workspace Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-slate-800">
              {cabinet?.name || 'Cabinet Infirmier'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Roulement 28 jours (4 permanents, 2 remplaçants)</span>
            {pendingReplacementsCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('remplacements')}
                  className="font-semibold text-amber-700 hover:underline cursor-pointer"
                >
                  {pendingReplacementsCount} remplacement(s) à pourvoir
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="truncate max-w-[220px]">{user.email}</span>
            <button
              type="button"
              onClick={onLockApp}
              className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              Verrouiller
            </button>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Déconnexion
            </button>
          </div>
        </div>

        {loadingWorkspace || !cabinet ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Initialisation du planning partagé et des 6 profils...
          </div>
        ) : (
          <>
            {activeTab === 'mensuel' && (
              <MonthlyScheduleView
                cabinet={cabinet}
                selectedYear={selectedYear}
                selectedMonth={selectedMonth}
                focusedNurseId={focusedNurseId}
                nurses={nurses}
                overrides={overrides}
                replacements={replacements}
                onChangeYear={setSelectedYear}
                onChangeMonth={setSelectedMonth}
                onChangeFocusedNurse={setFocusedNurseId}
                onSelectCell={(cell, nurse) => setInspectedCell({ cell, nurse })}
              />
            )}

            {activeTab === 'annuel' && (
              <AnnualScheduleView
                cabinet={cabinet}
                selectedYear={selectedYear}
                nurses={nurses}
                overrides={overrides}
                replacements={replacements}
                onChangeYear={setSelectedYear}
                onJumpToMonth={(m) => {
                  setSelectedMonth(m);
                  setActiveTab('mensuel');
                }}
                onSelectCell={(cell, nurse) => setInspectedCell({ cell, nurse })}
              />
            )}

            {activeTab === 'equipe' && (
              <TeamProfilesView
                cabinet={cabinet}
                selectedYear={selectedYear}
                nurses={nurses}
                overrides={overrides}
                replacements={replacements}
                onUpdateProfile={(nurseId, profile, privateContact) =>
                  updateNurseProfile(cabinet.id, nurseId, profile, privateContact)
                }
                onUpdateCabinet={(updates) => updateCabinetSettings(cabinet.id, updates)}
                onOpenReplacementModal={(nurseId) => {
                  setRepModalRequesterId(nurseId);
                  setRepModalDate(undefined);
                  setRepModalOpen(true);
                }}
                onAcceptReplacement={(req, repNurse) =>
                  acceptReplacementRequest(cabinet.id, req.id, repNurse.id, repNurse.firstName)
                }
                onCancelReplacement={(reqId) => cancelReplacementRequest(cabinet.id, reqId)}
              />
            )}

            {activeTab === 'remplacements' && (
              <ReplacementsHub
                nurses={nurses}
                overrides={overrides}
                replacements={replacements}
                cycleAnchorDate={cabinet.cycleAnchorDate}
                onNewRequest={() => {
                  setRepModalRequesterId(undefined);
                  setRepModalDate(undefined);
                  setRepModalOpen(true);
                }}
                onAcceptReplacement={async (req, repNurse, customName) => {
                  let finalName = repNurse.firstName;
                  if (customName?.trim()) {
                    const updated = await renameSubstituteQuick(
                      cabinet.id,
                      repNurse.id,
                      customName
                    );
                    if (updated) finalName = updated;
                  }
                  await acceptReplacementRequest(cabinet.id, req.id, repNurse.id, finalName);
                }}
                onReopenReplacement={(reqId) => reopenReplacementRequest(cabinet.id, reqId)}
                onCancelReplacement={(reqId) => cancelReplacementRequest(cabinet.id, reqId)}
                onDeleteReplacement={(reqId) => deleteReplacementRequest(cabinet.id, reqId)}
              />
            )}
          </>
        )}
      </main>

      {/* Modals & Drawers */}
      {cabinet && (
        <>
          <ReplacementModal
            isOpen={repModalOpen}
            onClose={() => setRepModalOpen(false)}
            nurses={nurses}
            overrides={overrides}
            replacements={replacements}
            cycleAnchorDate={cabinet.cycleAnchorDate}
            initialRequesterId={repModalRequesterId}
            initialStartDate={
              repModalDate ||
              `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-01`
            }
            initialEndDate={
              repModalDate ||
              `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-01`
            }
            onSubmit={async ({ customReplacementName, ...payload }) => {
              let finalReplacementName = payload.replacementName;
              if (payload.replacementNurseId && customReplacementName?.trim()) {
                const updated = await renameSubstituteQuick(
                  cabinet.id,
                  payload.replacementNurseId,
                  customReplacementName
                );
                if (updated) finalReplacementName = updated;
              }
              await createReplacementRequest(cabinet.id, {
                ...payload,
                replacementName: finalReplacementName,
              });
            }}
          />

          <CellInspectorDrawer
            cell={inspectedCell?.cell ?? null}
            nurse={inspectedCell?.nurse ?? null}
            dayCells={inspectedDayCells}
            allNurses={nurses}
            overrides={overrides}
            replacements={replacements}
            cycleAnchorDate={cabinet.cycleAnchorDate}
            onClose={() => setInspectedCell(null)}
            onRequestReplacement={(nurseId, date) => {
              setRepModalRequesterId(nurseId);
              setRepModalDate(date);
              setRepModalOpen(true);
            }}
            onAcceptReplacement={async (req, repNurse, customName) => {
              let finalName = repNurse.firstName;
              if (customName?.trim()) {
                const updated = await renameSubstituteQuick(
                  cabinet.id,
                  repNurse.id,
                  customName
                );
                if (updated) finalName = updated;
              }
              await acceptReplacementRequest(cabinet.id, req.id, repNurse.id, finalName);
            }}
            onReopenReplacement={(reqId) => reopenReplacementRequest(cabinet.id, reqId)}
            onCancelReplacement={(reqId) => cancelReplacementRequest(cabinet.id, reqId)}
            onOverrideSector={(date, nurseId, sector, note) =>
              upsertDayOverride(cabinet.id, date, nurseId, sector, note)
            }
            onResetOverride={(date, nurseId) => removeDayOverride(cabinet.id, date, nurseId)}
            onSwapWithNurse={(date, aId, sA, bId, sB) =>
              swapNurseShiftsForDay(cabinet.id, date, aId, sA, bId, sB)
            }
          />
        </>
      )}
    </div>
  );
}

export default function App() {
  const [accessToken, setAccessToken] = useState<string | null>(null);

  return (
    <ErrorBoundary>
      {accessToken ? (
        <PlanningApp onLockApp={() => setAccessToken(null)} />
      ) : (
        <AccessGate onUnlocked={(token) => setAccessToken(token)} />
      )}
    </ErrorBoundary>
  );
}
