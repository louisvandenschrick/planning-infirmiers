export type SectorCode = 'garde' | 'marzy' | 'fourchambault' | 'renfort' | 'repos';

export type ContractType = 'permanent' | 'remplacant';

export type ReplacementStatus = 'pending' | 'accepted' | 'cancelled';

export interface Cabinet {
  id: string;
  name: string;
  ownerId: string;
  baseYear: number;
  cycleAnchorDate: string;
}

export interface NurseProfile {
  id: string;
  firstName: string;
  lastName: string;
  initials: string;
  contractType: ContractType;
  rotationSlot: number; // 1..4 for permanent, 0 for remplacant
  avatarColor: string;
  availabilityNote: string;
  isActive: boolean;
  createdByUid: string;
}

export interface NursePrivateContact {
  phone: string;
  contactEmail: string;
}

export interface ReplacementRequest {
  id: string;
  requesterNurseId: string;
  requesterName: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  reason: string;
  status: ReplacementStatus;
  replacementNurseId: string;
  replacementName: string;
  createdByUid: string;
}

export interface DayOverride {
  id: string;
  date: string; // YYYY-MM-DD
  nurseId: string;
  sector: SectorCode;
  note: string;
  createdByUid: string;
}

export interface ResolvedCell {
  date: string;
  nurseId: string;
  sector: SectorCode;
  baseSector: SectorCode;
  isOverridden: boolean;
  overrideNote?: string;
  pendingReplacement?: ReplacementRequest;
  replacedByRequest?: ReplacementRequest; // Nurse was replaced on this day
  replacingRequest?: ReplacementRequest; // Nurse is covering someone else on this day
}

export interface DayCoverageReport {
  date: string;
  isWeekend: boolean;
  isSaturday: boolean;
  isSunday: boolean;
  counts: Record<SectorCode, number>;
  pendingCount: number;
  hasWarning: boolean;
  warningText: string | null;
}

export interface SectorMeta {
  code: SectorCode;
  label: string;
  shortLabel: string;
  codeChar: string;
  bgHex: string;
  textHex: string;
  borderHex: string;
  twCellClass: string;
  description: string;
}
