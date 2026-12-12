import {
  DayCoverageReport,
  DayOverride,
  NurseProfile,
  ReplacementRequest,
  ResolvedCell,
  SectorCode,
  SectorMeta,
} from '../types/planning';

/**
 * Exact 28-day repeating rotation cycle (starting on Tuesday = index 0):
 * - 6 jours de garde (Bleu)         : indices 0..5   (Mar -> Dim)
 * - 1 jour Marzy (Vert)             : index 6        (Lun)
 * - 2 jours repos (Blanc)           : indices 7..8   (Mar -> Mer)
 * - 2 jours Fourchambault (Jaune)   : indices 9..10  (Jeu -> Ven)
 * - 1 jour renfort (Marron, samedi) : index 11       (Sam)
 * - 1 jour repos (Blanc)            : index 12       (Dim)
 * - 3 jours Fourchambault (Jaune)   : indices 13..15 (Lun -> Mer)
 * - 4 jours repos (Blanc)           : indices 16..19 (Jeu -> Dim)
 * - 1 jour garde (Bleu)             : index 20       (Lun)
 * - 4 jours Marzy (Vert)            : indices 21..24 (Mar -> Ven)
 * - 3 jours repos (Blanc)           : indices 25..27 (Sam -> Lun)
 * Total = 28 jours (4 semaines exactes).
 */
export const ROTATION_CYCLE_28: readonly SectorCode[] = [
  'garde', 'garde', 'garde', 'garde', 'garde', 'garde', // 0..5 (6j)
  'marzy',                                              // 6 (1j)
  'repos', 'repos',                                     // 7..8 (2j)
  'fourchambault', 'fourchambault',                     // 9..10 (2j)
  'renfort',                                            // 11 (1j, Samedi)
  'repos',                                              // 12 (1j)
  'fourchambault', 'fourchambault', 'fourchambault',    // 13..15 (3j)
  'repos', 'repos', 'repos', 'repos',                   // 16..19 (4j)
  'garde',                                              // 20 (1j)
  'marzy', 'marzy', 'marzy', 'marzy',                   // 21..24 (4j)
  'repos', 'repos', 'repos',                            // 25..27 (3j)
] as const;

/**
 * Base phase offsets on 2027-01-01 (Vendredi) matching Planning-2027-modifié.pdf:
 * - Slot 1 (Odile)   : 24 (4e jour de Marzy -> Vert)
 * - Slot 2 (Cécile)  : 3  (4e jour de Garde -> Bleu)
 * - Slot 3 (Charley) : 17 (2e jour de Repos -> Blanc ; ligne Charley/Claudine du PDF)
 * - Slot 4 (Richard) : 10 (2e jour de Fourchambault -> Jaune)
 */
const BASE_SLOT_OFFSETS_2027: Record<number, number> = {
  1: 24,
  2: 3,
  3: 17,
  4: 10,
};

export const SECTOR_META: Record<SectorCode, SectorMeta> = {
  garde: {
    code: 'garde',
    label: 'La Garde',
    shortLabel: 'Garde',
    codeChar: 'G',
    bgHex: '#38BDF8',
    textHex: '#082F49',
    borderHex: '#0284C7',
    twCellClass: 'bg-sky-400 text-sky-950 border-sky-600/40',
    description: 'Permanence et continuité des soins (week-end complet sam/dim)',
  },
  marzy: {
    code: 'marzy',
    label: 'Marzy',
    shortLabel: 'Marzy',
    codeChar: 'M',
    bgHex: '#4ADE80',
    textHex: '#052E16',
    borderHex: '#16A34A',
    twCellClass: 'bg-green-400 text-green-950 border-green-600/40',
    description: 'Tournée secteur Marzy',
  },
  fourchambault: {
    code: 'fourchambault',
    label: 'Fourchambault',
    shortLabel: 'Fourch.',
    codeChar: 'F',
    bgHex: '#FDE047',
    textHex: '#422006',
    borderHex: '#CA8A04',
    twCellClass: 'bg-yellow-300 text-yellow-950 border-yellow-600/40',
    description: 'Tournée secteur Fourchambault',
  },
  renfort: {
    code: 'renfort',
    label: 'Renfort (Samedi matin)',
    shortLabel: 'Renfort',
    codeChar: 'R',
    bgHex: '#B45309',
    textHex: '#FFFFFF',
    borderHex: '#78350F',
    twCellClass: 'bg-amber-700 text-white border-amber-900/50',
    description: 'Renfort du samedi matin en appui de la garde (1 fois / mois)',
  },
  repos: {
    code: 'repos',
    label: 'Repos',
    shortLabel: 'Repos',
    codeChar: '—',
    bgHex: '#FFFFFF',
    textHex: '#64748B',
    borderHex: '#CBD5E1',
    twCellClass: 'bg-white text-slate-400 border-slate-300',
    description: 'Journée de repos',
  },
};

export const FRENCH_MONTHS = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
] as const;

export const FRENCH_MONTHS_SHORT = [
  'janv',
  'févr',
  'mars',
  'avr',
  'mai',
  'juin',
  'juil',
  'août',
  'sept',
  'oct',
  'nov',
  'déc',
] as const;

export const FRENCH_WEEKDAYS_SHORT = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'] as const;

export function parseDateUTC(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatDateUTC(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateFR(dateStr: string): string {
  const dt = parseDateUTC(dateStr);
  const wd = FRENCH_WEEKDAYS_SHORT[dt.getUTCDay()];
  const day = String(dt.getUTCDate()).padStart(2, '0');
  const month = FRENCH_MONTHS_SHORT[dt.getUTCMonth()];
  const year = dt.getUTCFullYear();
  return `${wd} ${day} ${month} ${year}`;
}

export function formatShortDayLabel(dateStr: string): { weekday: string; dayMonth: string; isWeekend: boolean } {
  const dt = parseDateUTC(dateStr);
  const dow = dt.getUTCDay();
  const weekday = FRENCH_WEEKDAYS_SHORT[dow];
  const day = String(dt.getUTCDate()).padStart(2, '0');
  const month = FRENCH_MONTHS_SHORT[dt.getUTCMonth()];
  return {
    weekday,
    dayMonth: `${day}-${month}`,
    isWeekend: dow === 0 || dow === 6,
  };
}

export function getDaysInMonth(year: number, monthIndex0: number): string[] {
  const days: string[] = [];
  const totalDays = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  for (let d = 1; d <= totalDays; d++) {
    days.push(
      `${year}-${String(monthIndex0 + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    );
  }
  return days;
}

export function getDayRange(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const start = parseDateUTC(startDate);
  const end = parseDateUTC(endDate);
  if (end < start) return [];
  const cur = new Date(start.getTime());
  let guard = 0;
  while (cur <= end && guard < 400) {
    dates.push(formatDateUTC(cur));
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard++;
  }
  return dates;
}

const PERMANENT_SLOTS = [1, 2, 3, 4] as const;
const VALID_PHASES_ON_2027_01_01 = [3, 10, 17, 24] as const;

/**
 * Alternance annuelle des gardes des fêtes de fin d'année (25 décembre / 1er janvier) :
 * - 2026/2027 (base PDF) : 25 déc = Poste 4 (Richard), 1er janv = Poste 2 (Cécile)
 * - 2027/2028            : 25 déc = Poste 3 (Charley), 1er janv = Poste 1 (Odile)
 * - 2028/2029            : 25 déc = Poste 2 (Cécile),  1er janv = Poste 4 (Richard)
 * - 2029/2030            : 25 déc = Poste 1 (Odile),   1er janv = Poste 3 (Charley)
 * Puis répétition tous les 4 ans afin que chaque titulaire assure une fois Noël et une fois le 1er janvier.
 */
const HOLIDAY_SLOT_PAIRS_BY_YEAR_MOD4: Record<number, readonly [number, number]> = {
  0: [2, 4], // 2028/2029 : Cécile (25 déc), Richard (1er janv)
  1: [1, 3], // 2029/2030 : Odile (25 déc), Charley (1er janv)
  2: [4, 2], // 2026/2027 & 2030/2031 : Richard (25 déc), Cécile (1er janv)
  3: [3, 1], // 2027/2028 & 2031/2032 : Charley (25 déc), Odile (1er janv)
};

export interface HolidaySeasonTransition {
  seasonStartYear: number; // ex: 2027 pour les fêtes déc 2027 / janv 2028
  switchDate: string; // YYYY-MM-DD (toujours un lundi autour de mi-décembre, ou null pour 2026/2027 base)
  dec25Slot: number;
  jan1Slot: number;
  slotOffsetsOnAnchor: Record<number, number>;
}

const DEFAULT_ANCHOR_MS = Date.UTC(2027, 0, 1);

function diffDaysFrom2027Anchor(dateStr: string, anchorShiftDays = 0): number {
  return Math.round((parseDateUTC(dateStr).getTime() - DEFAULT_ANCHOR_MS) / 86400000) - anchorShiftDays;
}

const transitionCache = new Map<string, HolidaySeasonTransition[]>();

/**
 * Calcule les glissements annuels de roulement autour de mi-décembre à partir de 2027/2028
 * pour garantir :
 * 1) L'alternance des deux paires de titulaires sur le 25 décembre et le 1er janvier
 * 2) Aucun week-end de garde coupé (glissement toujours opéré un lundi)
 * 3) Au moins un week-end de garde complet par mois pour chaque titulaire (nov., déc., janv., etc.)
 */
export function getHolidaySeasonTransitions(
  upToYear = 2040,
  cycleAnchorDate = '2027-01-01'
): HolidaySeasonTransition[] {
  const cacheKey = `${cycleAnchorDate}__${upToYear}`;
  const cached = transitionCache.get(cacheKey);
  if (cached) return cached;

  const anchorShiftDays = Math.round(
    (parseDateUTC(cycleAnchorDate).getTime() - DEFAULT_ANCHOR_MS) / 86400000
  );

  const result: HolidaySeasonTransition[] = [
    {
      seasonStartYear: 2026,
      switchDate: '2024-01-01',
      dec25Slot: 4,
      jan1Slot: 2,
      slotOffsetsOnAnchor: { ...BASE_SLOT_OFFSETS_2027 },
    },
  ];

  const maxYear = Math.max(2035, upToYear);

  for (let y = 2027; y <= maxYear; y++) {
    const prevMap = result[result.length - 1].slotOffsetsOnAnchor;
    const [decSlot, janSlot] = HOLIDAY_SLOT_PAIRS_BY_YEAR_MOD4[((y % 4) + 4) % 4];

    const dec25 = `${y}-12-25`;
    const jan1 = `${y + 1}-01-01`;

    const pDecG =
      VALID_PHASES_ON_2027_01_01.find((p) => {
        const idx = (((p + diffDaysFrom2027Anchor(dec25, anchorShiftDays)) % 28) + 28) % 28;
        return ROTATION_CYCLE_28[idx] === 'garde';
      }) ?? 10;

    const pJanG =
      VALID_PHASES_ON_2027_01_01.find((p) => {
        const idx = (((p + diffDaysFrom2027Anchor(jan1, anchorShiftDays)) % 28) + 28) % 28;
        return ROTATION_CYCLE_28[idx] === 'garde';
      }) ?? 3;

    const remainingPhases = VALID_PHASES_ON_2027_01_01.filter((p) => p !== pDecG && p !== pJanG);
    const otherSlots = PERMANENT_SLOTS.filter((s) => s !== decSlot && s !== janSlot);

    interface Candidate {
      sw: string;
      map: Record<number, number>;
      maxStreak: number;
      decMaxWk: number;
      distFrom14: number;
      changedCount: number;
    }

    const candidates: Candidate[] = [];
    const perms: Array<[number, number]> = [
      [remainingPhases[0], remainingPhases[1]],
      [remainingPhases[1], remainingPhases[0]],
    ];

    for (const [o1Phase, o2Phase] of perms) {
      const newMap: Record<number, number> = {
        [decSlot]: pDecG,
        [janSlot]: pJanG,
        [otherSlots[0]]: o1Phase,
        [otherSlots[1]]: o2Phase,
      };
      const changedCount = PERMANENT_SLOTS.filter((s) => newMap[s] !== prevMap[s]).length;

      for (let dayOffset = -9; dayOffset <= 20; dayOffset++) {
        const dt = new Date(parseDateUTC(`${y}-12-01`).getTime() + dayOffset * 86400000);
        if (dt.getUTCDay() !== 1) continue; // Toujours un lundi : ne coupe jamais un week-end de garde
        const sw = formatDateUTC(dt);

        let maxStreak = 0;
        let okAllMonths = true;
        let decMaxWk = 0;

        for (const slot of PERMANENT_SLOTS) {
          let streak = 0;
          for (let k = -21; k <= 35; k++) {
            const d = formatDateUTC(new Date(dt.getTime() + k * 86400000));
            const m = d >= sw ? newMap : prevMap;
            const idx = (((m[slot] + diffDaysFrom2027Anchor(d, anchorShiftDays)) % 28) + 28) % 28;
            if (ROTATION_CYCLE_28[idx] !== 'repos') {
              streak++;
              if (streak > maxStreak) maxStreak = streak;
            } else {
              streak = 0;
            }
          }

          let novG = 0;
          let decG = 0;
          let janG = 0;
          let decTot = 0;
          for (let d = 1; d <= 31; d++) {
            if (d <= 30) {
              const ds = `${y}-11-${String(d).padStart(2, '0')}`;
              if (parseDateUTC(ds).getUTCDay() === 6) {
                const m = ds >= sw ? newMap : prevMap;
                const idx = (((m[slot] + diffDaysFrom2027Anchor(ds, anchorShiftDays)) % 28) + 28) % 28;
                if (ROTATION_CYCLE_28[idx] === 'garde') novG++;
              }
            }
            const ds = `${y}-12-${String(d).padStart(2, '0')}`;
            if (parseDateUTC(ds).getUTCDay() === 6) {
              const m = ds >= sw ? newMap : prevMap;
              const idx = (((m[slot] + diffDaysFrom2027Anchor(ds, anchorShiftDays)) % 28) + 28) % 28;
              const sec = ROTATION_CYCLE_28[idx];
              if (sec === 'garde') decG++;
              if (sec === 'garde' || sec === 'renfort') decTot++;
            }
            const js = `${y + 1}-01-${String(d).padStart(2, '0')}`;
            if (parseDateUTC(js).getUTCDay() === 6) {
              const m = js >= sw ? newMap : prevMap;
              const idx = (((m[slot] + diffDaysFrom2027Anchor(js, anchorShiftDays)) % 28) + 28) % 28;
              if (ROTATION_CYCLE_28[idx] === 'garde') janG++;
            }
          }
          if (novG < 1 || decG < 1 || janG < 1) okAllMonths = false;
          decMaxWk = Math.max(decMaxWk, decTot);
        }

        if (okAllMonths) {
          const distFrom14 = Math.abs(
            (dt.getTime() - parseDateUTC(`${y}-12-14`).getTime()) / 86400000
          );
          candidates.push({ sw, map: newMap, maxStreak, decMaxWk, distFrom14, changedCount });
        }
      }
    }

    candidates.sort((a, b) => {
      const aDec = a.sw.startsWith(`${y}-12-`) ? 0 : 1;
      const bDec = b.sw.startsWith(`${y}-12-`) ? 0 : 1;
      if (aDec !== bDec) return aDec - bDec;
      if (a.maxStreak !== b.maxStreak) return a.maxStreak - b.maxStreak;
      if (a.decMaxWk !== b.decMaxWk) return a.decMaxWk - b.decMaxWk;
      if (a.distFrom14 !== b.distFrom14) return a.distFrom14 - b.distFrom14;
      return a.changedCount - b.changedCount;
    });

    const chosen = candidates[0];
    if (chosen) {
      result.push({
        seasonStartYear: y,
        switchDate: chosen.sw,
        dec25Slot: decSlot,
        jan1Slot: janSlot,
        slotOffsetsOnAnchor: chosen.map,
      });
    } else {
      result.push({
        seasonStartYear: y,
        switchDate: `${y}-12-14`,
        dec25Slot: decSlot,
        jan1Slot: janSlot,
        slotOffsetsOnAnchor: {
          [decSlot]: pDecG,
          [janSlot]: pJanG,
          [otherSlots[0]]: remainingPhases[0],
          [otherSlots[1]]: remainingPhases[1],
        },
      });
    }
  }

  transitionCache.set(cacheKey, result);
  return result;
}

export function getHolidayShiftInfoForSeason(
  seasonStartYear: number,
  cycleAnchorDate = '2027-01-01'
): HolidaySeasonTransition | null {
  const transitions = getHolidaySeasonTransitions(
    Math.max(2040, seasonStartYear + 1),
    cycleAnchorDate
  );
  return transitions.find((t) => t.seasonStartYear === seasonStartYear) ?? null;
}

/**
 * Computes base sector from the 28-day rotation cycle without overrides or replacements.
 * Anchor: 2027-01-01 (Friday) aligns exactly with the reference 2027 PDF, then applies
 * automatic mid-December shifts from December 2027 onward for Dec 25 / Jan 1 holiday rotation.
 */
export function getBaseSectorForNurse(
  nurse: NurseProfile,
  dateStr: string,
  cycleAnchorDate = '2027-01-01'
): SectorCode {
  if (nurse.contractType === 'remplacant' || nurse.rotationSlot < 1 || nurse.rotationSlot > 4) {
    return 'repos';
  }
  const year = Number(dateStr.slice(0, 4)) || 2027;
  const transitions = getHolidaySeasonTransitions(Math.max(2040, year + 1), cycleAnchorDate);
  let activeMap = transitions[0].slotOffsetsOnAnchor;
  for (const t of transitions) {
    if (dateStr >= t.switchDate) {
      activeMap = t.slotOffsetsOnAnchor;
    } else {
      break;
    }
  }

  const targetMs = parseDateUTC(dateStr).getTime();
  const anchorMs = parseDateUTC(cycleAnchorDate).getTime();
  const diffDays = Math.round((targetMs - anchorMs) / 86400000);
  const baseOffset = activeMap[nurse.rotationSlot] ?? 0;
  const idx = (((baseOffset + diffDays) % 28) + 28) % 28;
  return ROTATION_CYCLE_28[idx];
}

/**
 * Resolves a full matrix of cells for a list of dates across all nurses,
 * applying manual DayOverrides and active ReplacementRequests in real time.
 */
export function resolveScheduleForDates(
  dates: string[],
  nurses: NurseProfile[],
  overrides: DayOverride[],
  replacements: ReplacementRequest[],
  cycleAnchorDate = '2027-01-01'
): Map<string, Map<string, ResolvedCell>> {
  const overrideMap = new Map<string, DayOverride>();
  for (const ov of overrides) {
    overrideMap.set(`${ov.date}__${ov.nurseId}`, ov);
  }

  const activeReplacements = replacements.filter((r) => r.status !== 'cancelled');
  const nurseById = new Map(nurses.map((n) => [n.id, n]));

  const result = new Map<string, Map<string, ResolvedCell>>();

  for (const date of dates) {
    const dayMap = new Map<string, ResolvedCell>();

    // Step 1: Base rotation + manual DayOverrides
    for (const nurse of nurses) {
      const baseSector = getBaseSectorForNurse(nurse, date, cycleAnchorDate);
      const ov = overrideMap.get(`${date}__${nurse.id}`);
      dayMap.set(nurse.id, {
        date,
        nurseId: nurse.id,
        sector: ov ? ov.sector : baseSector,
        baseSector,
        isOverridden: Boolean(ov),
        overrideNote: ov?.note,
      });
    }

    // Step 2: Apply ReplacementRequests covering this date
    for (const req of activeReplacements) {
      if (date < req.startDate || date > req.endDate) continue;

      const requesterCell = dayMap.get(req.requesterNurseId);
      if (!requesterCell) continue;

      // Only active working shifts require coverage
      const sectorToCover = requesterCell.sector;
      if (sectorToCover === 'repos') {
        // Still attach pending/accepted indicator if requester is on leave on a repos day?
        // Only mark working shifts as needing coverage, but keep subtle reference if desired.
        continue;
      }

      if (req.status === 'pending') {
        requesterCell.pendingReplacement = req;
      } else if (req.status === 'accepted' && req.replacementNurseId) {
        const repCell = dayMap.get(req.replacementNurseId);
        if (repCell && nurseById.has(req.replacementNurseId)) {
          requesterCell.replacedByRequest = req;
          requesterCell.sector = 'repos';

          repCell.replacingRequest = req;
          repCell.sector = sectorToCover;
        }
      }
    }

    result.set(date, dayMap);
  }

  return result;
}

export function evaluateDayCoverage(
  date: string,
  nurses: NurseProfile[],
  dayCells: Map<string, ResolvedCell>
): DayCoverageReport {
  const dt = parseDateUTC(date);
  const dow = dt.getUTCDay();
  const isSaturday = dow === 6;
  const isSunday = dow === 0;
  const isWeekend = isSaturday || isSunday;

  const counts: Record<SectorCode, number> = {
    garde: 0,
    marzy: 0,
    fourchambault: 0,
    renfort: 0,
    repos: 0,
  };

  let pendingCount = 0;

  for (const nurse of nurses) {
    const cell = dayCells.get(nurse.id);
    if (!cell) continue;
    counts[cell.sector]++;
    if (cell.pendingReplacement) pendingCount++;
  }

  const warnings: string[] = [];
  if (counts.garde !== 1) {
    warnings.push(counts.garde === 0 ? 'Aucune garde couverte' : `${counts.garde} gardes affectées`);
  }
  if (!isWeekend) {
    if (counts.marzy !== 1) {
      warnings.push(counts.marzy === 0 ? 'Marzy non couvert' : `${counts.marzy} sur Marzy`);
    }
    if (counts.fourchambault !== 1) {
      warnings.push(
        counts.fourchambault === 0
          ? 'Fourchambault non couvert'
          : `${counts.fourchambault} sur Fourchambault`
      );
    }
  }
  if (isSaturday && counts.renfort !== 1) {
    warnings.push(counts.renfort === 0 ? 'Renfort samedi absent' : `${counts.renfort} renforts`);
  }
  if (pendingCount > 0) {
    warnings.push(`${pendingCount} remplacement(s) en attente`);
  }

  return {
    date,
    isWeekend,
    isSaturday,
    isSunday,
    counts,
    pendingCount,
    hasWarning: warnings.length > 0,
    warningText: warnings.length > 0 ? warnings.join(' · ') : null,
  };
}

export function summarizeNurseMonth(
  nurseId: string,
  dates: string[],
  schedule: Map<string, Map<string, ResolvedCell>>
): Record<SectorCode, number> & { totalWorked: number } {
  const summary: Record<SectorCode, number> & { totalWorked: number } = {
    garde: 0,
    marzy: 0,
    fourchambault: 0,
    renfort: 0,
    repos: 0,
    totalWorked: 0,
  };
  for (const date of dates) {
    const cell = schedule.get(date)?.get(nurseId);
    if (!cell) continue;
    summary[cell.sector]++;
    if (cell.sector !== 'repos') {
      summary.totalWorked++;
    }
  }
  return summary;
}

export function sortNursesForPlanning(nurses: NurseProfile[]): NurseProfile[] {
  return [...nurses].sort((a, b) => {
    if (a.contractType !== b.contractType) {
      return a.contractType === 'permanent' ? -1 : 1;
    }
    if (a.contractType === 'permanent' && b.contractType === 'permanent') {
      return a.rotationSlot - b.rotationSlot;
    }
    return a.firstName.localeCompare(b.firstName, 'fr');
  });
}

export interface ReplacementCandidateStatus {
  nurse: NurseProfile;
  available: boolean;
  conflicts: Array<{ date: string; sector: SectorCode }>;
}

/**
 * Evaluates which active nurses are genuinely available (on 'repos' for every working day
 * of the requester in [startDate, endDate]) and therefore allowed to accept the replacement.
 */
export function evaluateReplacementCandidates(params: {
  requesterNurseId: string;
  startDate: string;
  endDate: string;
  nurses: NurseProfile[];
  overrides: DayOverride[];
  replacements: ReplacementRequest[];
  cycleAnchorDate: string;
  ignoreRequestId?: string;
}): {
  workingDates: Array<{ date: string; sector: SectorCode }>;
  available: ReplacementCandidateStatus[];
  unavailable: ReplacementCandidateStatus[];
} {
  const {
    requesterNurseId,
    startDate,
    endDate,
    nurses,
    overrides,
    replacements,
    cycleAnchorDate,
    ignoreRequestId,
  } = params;

  const active = sortNursesForPlanning(nurses).filter((n) => n.isActive);
  if (!requesterNurseId || !startDate || !endDate || endDate < startDate) {
    return { workingDates: [], available: [], unavailable: [] };
  }

  const range = getDayRange(startDate, endDate).slice(0, 62);
  const filteredReplacements = ignoreRequestId
    ? replacements.filter((r) => r.id !== ignoreRequestId)
    : replacements;

  const sched = resolveScheduleForDates(
    range,
    active,
    overrides,
    filteredReplacements,
    cycleAnchorDate
  );

  const workingDates = range
    .map((date) => ({
      date,
      sector: sched.get(date)?.get(requesterNurseId)?.sector ?? ('repos' as SectorCode),
    }))
    .filter((item) => item.sector !== 'repos');

  const available: ReplacementCandidateStatus[] = [];
  const unavailable: ReplacementCandidateStatus[] = [];

  for (const candidate of active) {
    if (candidate.id === requesterNurseId) continue;

    if (workingDates.length === 0) {
      unavailable.push({ nurse: candidate, available: false, conflicts: [] });
      continue;
    }

    const conflicts: Array<{ date: string; sector: SectorCode }> = [];
    for (const wd of workingDates) {
      const candCell = sched.get(wd.date)?.get(candidate.id);
      if (candCell && candCell.sector !== 'repos') {
        conflicts.push({ date: wd.date, sector: candCell.sector });
      }
    }

    if (conflicts.length === 0) {
      available.push({ nurse: candidate, available: true, conflicts: [] });
    } else {
      unavailable.push({ nurse: candidate, available: false, conflicts });
    }
  }

  // Prioritize remplaçants first among available nurses, then permanents in repos
  available.sort((a, b) => {
    if (a.nurse.contractType !== b.nurse.contractType) {
      return a.nurse.contractType === 'remplacant' ? -1 : 1;
    }
    return a.nurse.firstName.localeCompare(b.nurse.firstName, 'fr');
  });

  return { workingDates, available, unavailable };
}

export function isUnnamedSubstitute(nurse: NurseProfile): boolean {
  return (
    nurse.contractType === 'remplacant' &&
    /^Remplaçant\s*[12]$/i.test(nurse.firstName.trim())
  );
}


