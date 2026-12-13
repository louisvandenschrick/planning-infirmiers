import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { CalendarPlus, Eye, Lock, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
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
  createCabinetInvite,
  createReplacementRequest,
  deleteReplacementRequest,
  ensureCabinetInitialized,
  removeCabinetMember,
  removeDayOverride,
  renameSubstituteQuick,
  reopenReplacementRequest,
  revokeCabinetInvite,
  subscribeToCabinet,
  subscribeToCabinetInvites,
  subscribeToCabinetMembers,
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
  CabinetInvite,
  CabinetMember,
  DayOverride,
  MemberRole,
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
  const [memberRole, setMemberRole] = useState<MemberRole>('owner');
  const [linkedNurseId, setLinkedNurseId] = useState<string>('');
  const [viewerProfile, setViewerProfile] = useState<string>('permanent_editor');
  const [nurses, setNurses] = useState<NurseProfile[]>([]);
  const [replacements, setReplacements] = useState<ReplacementRequest[]>([]);
  const [overrides, setOverrides] = useState<DayOverride[]>([]);
  const [members, setMembers] = useState<CabinetMember[]>([]);
  const [invites, setInvites] = useState<CabinetInvite[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [accessCheckCount, setAccessCheckCount] = useState(0);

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
      setMemberRole('owner');
      setLinkedNurseId('');
      setViewerProfile('permanent_editor');
      setNurses([]);
      setReplacements([]);
      setOverrides([]);
      setMembers([]);
      setInvites([]);
      setAccessDenied(false);
      return;
    }

    let unsubCab: (() => void) | undefined;
    let unsubNurses: (() => void) | undefined;
    let unsubRep: (() => void) | undefined;
    let unsubOv: (() => void) | undefined;
    let unsubMembers: (() => void) | undefined;
    let unsubInvites: (() => void) | undefined;
    let cancelled = false;

    const init = async () => {
      setLoadingWorkspace(true);
      setAccessDenied(false);
      try {
        const initResult = await ensureCabinetInitialized(
          user.uid,
          user.displayName || 'Responsable',
          user.email
        );
        if (cancelled) return;

        if (initResult.status === 'unauthorized') {
          setCabinet(null);
          setAccessDenied(true);
          return;
        }

        const { session } = initResult;
        setCabinet(session.cabinet);
        setMemberRole(session.memberRole);
        setLinkedNurseId(session.linkedNurseId);
        setViewerProfile(
          session.memberRole === 'reader'
            ? session.linkedNurseId || 'reader_locked'
            : 'permanent_editor'
        );
        if (session.memberRole === 'reader' && session.linkedNurseId) {
          setFocusedNurseId(session.linkedNurseId);
        }
        setSelectedYear(session.cabinet.baseYear || 2027);

        unsubCab = subscribeToCabinet(session.cabinet.id, (updated) => setCabinet(updated));
        unsubNurses = subscribeToNurses(session.cabinet.id, (list) => setNurses(list));
        unsubRep = subscribeToReplacements(session.cabinet.id, (list) => setReplacements(list));
        unsubOv = subscribeToOverrides(session.cabinet.id, (list) => setOverrides(list));

        if (session.memberRole === 'owner' || session.memberRole === 'nurse') {
          unsubMembers = subscribeToCabinetMembers(session.cabinet.id, (m) => setMembers(m));
          unsubInvites = subscribeToCabinetInvites(user.uid, (inv) => setInvites(inv));
        }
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
      unsubMembers?.();
      unsubInvites?.();
    };
  }, [authReady, user, accessCheckCount]);

  const isReadOnly = memberRole === 'reader' || viewerProfile !== 'permanent_editor';

  useEffect(() => {
    if (isReadOnly && repModalOpen) {
      setRepModalOpen(false);
    }
  }, [isReadOnly, repModalOpen]);

  const substitutes = useMemo(
    () => nurses.filter((n) => n.contractType === 'remplacant' && n.isActive),
    [nurses]
  );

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
              Planning annuel et mensuel pour cabinet de 6 infirmières (4 permanents éditeurs et 2 remplaçants en accès lecteur) : roulement sur 28 jours, secteurs Marzy, Fourchambault, La Garde et Renfort, remplacements et édition PDF.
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

  if (accessDenied) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-6">
        <div className="w-full max-w-md bg-white border border-red-200 rounded-xl p-7 shadow-sm space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center text-red-700 shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h1 className="text-lg font-bold text-slate-900">
                Accès à l’application refusé
              </h1>
              <p className="text-xs text-slate-500 truncate">
                Compte connecté : <strong className="text-slate-800">{user.email}</strong>
              </p>
            </div>
          </div>

          <div className="bg-red-50/70 border border-red-200 rounded-lg p-3.5 text-xs text-red-950 leading-relaxed space-y-2">
            <p>
              Ce compte Google ne dispose d’aucun droit d’accès (ni <strong>Permanent</strong>, ni <strong>Remplaçant</strong>) sur le cabinet.
            </p>
            <p>
              L’accès reste strictement interdit tant qu’un compte Google <strong>Permanent</strong> n’a pas autorisé cette adresse depuis l’onglet <em>Équipe → Accès partagé des comptes Google</em>.
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => setAccessCheckCount((c) => c + 1)}
              disabled={loadingWorkspace}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loadingWorkspace ? 'animate-spin' : ''}`} />
              {loadingWorkspace ? 'Vérification en cours...' : 'Vérifier à nouveau mes droits'}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void signOut(auth)}
                className="inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Changer de compte
              </button>
              <button
                type="button"
                onClick={onLockApp}
                className="inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                Verrouiller
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Two-row Header: Wordmark + CTA on Row 1, Highlighted Navigation Bar on Row 2 */}
      <header className="bg-white sticky top-0 z-30 shadow-xs no-print">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-13 flex items-center justify-between gap-4">
          {/* Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('mensuel')}
            className="text-base sm:text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Tournée &amp; Relève
          </button>

          {/* Primary action for permanents OR Read-only indicator for substitutes */}
          <div className="flex items-center shrink-0">
            {isReadOnly ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap">
                <Eye className="w-3.5 h-3.5 text-slate-500" />
                Accès lecteur
              </span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const focused = nurses.find((n) => n.id === focusedNurseId);
                  setRepModalRequesterId(
                    focused?.contractType === 'permanent' ? focused.id : undefined
                  );
                  setRepModalDate(undefined);
                  setRepModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Déclarer un remplacement</span>
                <span className="sm:hidden">Remplacement</span>
              </button>
            )}
          </div>
        </div>

        {/* Highlighted Navigation Bar below wordmark */}
        <div className="bg-sky-900 border-t border-b border-sky-950/20">
          <nav
            aria-label="Navigation principale"
            className="max-w-[1440px] mx-auto px-2 sm:px-6 lg:px-8 py-1.5 grid grid-cols-4 sm:flex sm:items-center sm:gap-2 text-xs sm:text-sm font-medium"
          >
            {(
              [
                { id: 'mensuel', label: 'Mensuel', shortLabel: 'Mensuel' },
                { id: 'annuel', label: 'Annuel', shortLabel: 'Annuel' },
                { id: 'equipe', label: `Équipe (${nurses.length || 6})`, shortLabel: `Équipe (${nurses.length || 6})` },
                {
                  id: 'remplacements',
                  label:
                    pendingReplacementsCount > 0
                      ? `Remplacements (${pendingReplacementsCount})`
                      : 'Remplacements',
                  shortLabel:
                    pendingReplacementsCount > 0
                      ? `Rempl. (${pendingReplacementsCount})`
                      : 'Rempl.',
                },
              ] as const
            ).map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`px-2 sm:px-3.5 py-2 rounded-lg text-center transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white text-sky-950 font-semibold shadow-sm'
                      : 'text-sky-100 hover:bg-sky-800 hover:text-white'
                  }`}
                >
                  <span className="sm:hidden">{item.shortLabel}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-4 sm:space-y-5">
        {/* Contextual Workspace Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1 no-print">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-slate-800">
              {cabinet?.name || 'Cabinet Marzy'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {memberRole === 'reader'
                ? 'Profil : Remplaçant (Lecteur uniquement)'
                : 'Roulement 28 jours'}
            </span>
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

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            {memberRole !== 'reader' && substitutes.length > 0 && (
              <label className="inline-flex items-center gap-1.5 text-slate-600">
                <span>Mode :</span>
                <select
                  value={viewerProfile}
                  onChange={(e) => {
                    const next = e.target.value;
                    setViewerProfile(next);
                    if (next !== 'permanent_editor') {
                      setFocusedNurseId(next);
                    }
                  }}
                  className="px-2 py-1 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md cursor-pointer"
                >
                  <option value="permanent_editor">Permanents (Édition)</option>
                  {substitutes.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.firstName} (Lecteur uniquement)
                    </option>
                  ))}
                </select>
              </label>
            )}
            {memberRole === 'reader' && linkedNurseId && (
              <span className="text-sky-800 font-medium">
                {nurses.find((n) => n.id === linkedNurseId)?.firstName || 'Remplaçant'}
              </span>
            )}
            <span className="truncate max-w-[200px]">{user.email}</span>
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
                isReadOnly={isReadOnly}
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
                isReadOnly={isReadOnly}
                canManageAccess={!isReadOnly}
                members={members}
                invites={invites}
                onUpdateProfile={(nurseId, profile, privateContact) =>
                  updateNurseProfile(cabinet.id, nurseId, profile, privateContact)
                }
                onUpdateCabinet={(updates) => updateCabinetSettings(cabinet.id, updates)}
                onOpenReplacementModal={(nurseId) => {
                  if (isReadOnly) return;
                  setRepModalRequesterId(nurseId);
                  setRepModalDate(undefined);
                  setRepModalOpen(true);
                }}
                onAcceptReplacement={(req, repNurse) =>
                  acceptReplacementRequest(cabinet.id, req.id, repNurse.id, repNurse.firstName)
                }
                onCancelReplacement={(reqId) => cancelReplacementRequest(cabinet.id, reqId)}
                onCreateInvite={(input) =>
                  createCabinetInvite({
                    cabinetId: cabinet.id,
                    cabinetName: cabinet.name,
                    ...input,
                  })
                }
                onRevokeInvite={(inviteId) => revokeCabinetInvite(inviteId)}
                onRemoveMember={(memberUid, inviteId) =>
                  removeCabinetMember(cabinet.id, memberUid, inviteId)
                }
              />
            )}

            {activeTab === 'remplacements' && (
              <ReplacementsHub
                cabinetName={cabinet.name}
                nurses={nurses}
                overrides={overrides}
                replacements={replacements}
                cycleAnchorDate={cabinet.cycleAnchorDate}
                isReadOnly={isReadOnly}
                onNewRequest={() => {
                  if (isReadOnly) return;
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
          {!isReadOnly && (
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
          )}

          <CellInspectorDrawer
            cell={inspectedCell?.cell ?? null}
            nurse={inspectedCell?.nurse ?? null}
            dayCells={inspectedDayCells}
            allNurses={nurses}
            overrides={overrides}
            replacements={replacements}
            cycleAnchorDate={cabinet.cycleAnchorDate}
            cabinetName={cabinet.name}
            isReadOnly={isReadOnly}
            onClose={() => setInspectedCell(null)}
            onRequestReplacement={(nurseId, date) => {
              if (isReadOnly) return;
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
