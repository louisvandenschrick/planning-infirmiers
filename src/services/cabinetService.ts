import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  Cabinet,
  CabinetInitResult,
  CabinetInvite,
  CabinetMember,
  CabinetSession,
  ContractType,
  DayOverride,
  MemberRole,
  NursePrivateContact,
  NurseProfile,
  ReplacementRequest,
  ReplacementStatus,
  SectorCode,
} from '../types/planning';

const BOOTSTRAP_OWNER_EMAILS = new Set([
  'louis.vandenschrick@gmail.com',
  'cevanders@gmail.com',
]);

const DEFAULT_NURSES: Array<{
  id: string;
  firstName: string;
  lastName: string;
  initials: string;
  contractType: ContractType;
  rotationSlot: number;
  avatarColor: string;
  availabilityNote: string;
}> = [
  {
    id: 'nurse_odile',
    firstName: 'Odile',
    lastName: '',
    initials: 'OD',
    contractType: 'permanent',
    rotationSlot: 1,
    avatarColor: '#0284C7',
    availabilityNote: 'Titulaire poste 1 — roulement 28 jours',
  },
  {
    id: 'nurse_cecile',
    firstName: 'Cécile',
    lastName: '',
    initials: 'CE',
    contractType: 'permanent',
    rotationSlot: 2,
    avatarColor: '#0D9488',
    availabilityNote: 'Titulaire poste 2 — roulement 28 jours',
  },
  {
    id: 'nurse_charley',
    firstName: 'Charley',
    lastName: '',
    initials: 'CH',
    contractType: 'permanent',
    rotationSlot: 3,
    avatarColor: '#4F46E5',
    availabilityNote: 'Titulaire poste 3 — roulement 28 jours',
  },
  {
    id: 'nurse_richard',
    firstName: 'Richard',
    lastName: '',
    initials: 'RI',
    contractType: 'permanent',
    rotationSlot: 4,
    avatarColor: '#2563EB',
    availabilityNote: 'Titulaire poste 4 — roulement 28 jours',
  },
  {
    id: 'nurse_remplacant_1',
    firstName: 'Remplaçant 1',
    lastName: '',
    initials: 'R1',
    contractType: 'remplacant',
    rotationSlot: 0,
    avatarColor: '#D97706',
    availabilityNote: 'Accès lecteur · Nom à saisir par les permanents',
  },
  {
    id: 'nurse_remplacant_2',
    firstName: 'Remplaçant 2',
    lastName: '',
    initials: 'R2',
    contractType: 'remplacant',
    rotationSlot: 0,
    avatarColor: '#7C3AED',
    availabilityNote: 'Accès lecteur · Nom à saisir par les permanents',
  },
];

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120) || 'id';
}

function clampStr(raw: string, maxLen: number): string {
  return (raw ?? '').trim().slice(0, maxLen);
}

export function getCabinetIdForUid(uid: string): string {
  return `cab_${sanitizeId(uid)}`;
}

async function resolveInvitedCabinetSession(
  uid: string,
  displayName: string,
  email: string
): Promise<CabinetSession | null> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return null;

  try {
    const invQ = query(
      collection(db, 'cabinetInvites'),
      where('email', '==', normalizedEmail),
      limit(10)
    );
    const invSnap = await getDocs(invQ);
    if (invSnap.empty) return null;

    // 1) Check pending invites first -> accept atomically
    const pendingDocs = invSnap.docs.filter((d) => d.data().status === 'pending');
    for (const invDoc of pendingDocs) {
      const invData = invDoc.data();
      const targetCabinetId = String(invData.cabinetId);
      const role = invData.memberRole === 'nurse' ? 'nurse' : 'reader';
      const linkedNurseId = String(invData.linkedNurseId ?? '');

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'cabinets', targetCabinetId, 'members', uid), {
          uid,
          displayName: clampStr(displayName || normalizedEmail, 80) || 'Membre',
          memberRole: role,
          linkedNurseId,
          inviteId: invDoc.id,
          createdAt: serverTimestamp(),
        });
        batch.update(invDoc.ref, {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        });
        await batch.commit();

        const cabSnap = await getDoc(doc(db, 'cabinets', targetCabinetId));
        if (cabSnap.exists()) {
          const d = cabSnap.data();
          const rawName = String(d.name || 'Cabinet Marzy');
          return {
            cabinet: {
              id: cabSnap.id,
              name: rawName === 'Cabinet Marzy · Fourchambault' ? 'Cabinet Marzy' : rawName,
              ownerId: String(d.ownerId),
              baseYear: Number(d.baseYear || 2027),
              cycleAnchorDate: String(d.cycleAnchorDate || '2027-01-01'),
            },
            memberRole: role,
            linkedNurseId,
          };
        }
      } catch {
        // Invite may have been revoked or already invalid; continue checking other invites
      }
    }

    // 2) Check already-accepted invites -> verify active membership still exists
    const acceptedDocs = invSnap.docs.filter((d) => d.data().status === 'accepted');
    for (const invDoc of acceptedDocs) {
      const targetCabinetId = String(invDoc.data().cabinetId);
      try {
        const memberSnap = await getDoc(doc(db, 'cabinets', targetCabinetId, 'members', uid));
        if (!memberSnap.exists()) continue;
        const mData = memberSnap.data();
        const role: MemberRole =
          mData.memberRole === 'owner'
            ? 'owner'
            : mData.memberRole === 'nurse'
            ? 'nurse'
            : 'reader';
        const linkedNurseId = String(mData.linkedNurseId ?? '');

        const cabSnap = await getDoc(doc(db, 'cabinets', targetCabinetId));
        if (cabSnap.exists()) {
          const d = cabSnap.data();
          const rawName = String(d.name || 'Cabinet Marzy');
          return {
            cabinet: {
              id: cabSnap.id,
              name: rawName === 'Cabinet Marzy · Fourchambault' ? 'Cabinet Marzy' : rawName,
              ownerId: String(d.ownerId),
              baseYear: Number(d.baseYear || 2027),
              cycleAnchorDate: String(d.cycleAnchorDate || '2027-01-01'),
            },
            memberRole: role,
            linkedNurseId,
          };
        }
      } catch {
        // Membership revoked or cabinet unreachable
      }
    }
  } catch {
    // Non-blocking fallback to own cabinet
  }

  return null;
}

export async function ensureCabinetInitialized(
  uid: string,
  displayName: string,
  email?: string | null
): Promise<CabinetInitResult> {
  const normalizedEmail = (email ?? '').trim().toLowerCase();

  // First check if user is invited to an existing shared cabinet (e.g. substitute reader or permanent colleague)
  if (normalizedEmail) {
    const invitedSession = await resolveInvitedCabinetSession(uid, displayName, normalizedEmail);
    if (invitedSession) {
      return { status: 'authorized', session: invitedSession };
    }
  }

  const cabinetId = getCabinetIdForUid(uid);
  const cabinetRef = doc(db, 'cabinets', cabinetId);

  let snap;
  try {
    snap = await getDoc(cabinetRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `cabinets/${cabinetId}`);
  }

  if (snap.exists()) {
    const data = snap.data();

    // Non-blocking cleanup of legacy placeholder names if untouched
    try {
      const [old1, old2, oldCharley] = await Promise.all([
        getDoc(doc(db, 'cabinets', cabinetId, 'nurses', 'nurse_claudine')),
        getDoc(doc(db, 'cabinets', cabinetId, 'nurses', 'nurse_sophie')),
        getDoc(doc(db, 'cabinets', cabinetId, 'nurses', 'nurse_charley')),
      ]);
      const migrateBatch = writeBatch(db);
      let hasMigration = false;
      if (
        old1.exists() &&
        old1.data().firstName === 'Claudine' &&
        old1.data().availabilityNote === 'Remplaçante — disponible semaine et week-end'
      ) {
        migrateBatch.update(old1.ref, {
          firstName: 'Remplaçant 1',
          initials: 'R1',
          availabilityNote: 'Accès lecteur · Nom à saisir par les permanents',
          updatedAt: serverTimestamp(),
        });
        hasMigration = true;
      }
      if (
        old2.exists() &&
        old2.data().firstName === 'Sophie' &&
        old2.data().availabilityNote === 'Remplaçante — disponible renfort et remplacements'
      ) {
        migrateBatch.update(old2.ref, {
          firstName: 'Remplaçant 2',
          initials: 'R2',
          availabilityNote: 'Accès lecteur · Nom à saisir par les permanents',
          updatedAt: serverTimestamp(),
        });
        hasMigration = true;
      }
      if (
        oldCharley.exists() &&
        oldCharley.data().availabilityNote === 'Titulaire poste 3 — binôme habituel avec Claudine'
      ) {
        migrateBatch.update(oldCharley.ref, {
          availabilityNote: 'Titulaire poste 3 — roulement 28 jours',
          updatedAt: serverTimestamp(),
        });
        hasMigration = true;
      }
      if (hasMigration) {
        await migrateBatch.commit();
      }
      if (data.name === 'Cabinet Marzy · Fourchambault' && data.ownerId === uid) {
        await updateDoc(cabinetRef, {
          name: 'Cabinet Marzy',
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-blocking cleanup
    }

    const rawName = String(data.name || 'Cabinet Marzy');
    return {
      status: 'authorized',
      session: {
        cabinet: {
          id: snap.id,
          name: rawName === 'Cabinet Marzy · Fourchambault' ? 'Cabinet Marzy' : rawName,
          ownerId: String(data.ownerId || uid),
          baseYear: Number(data.baseYear || 2027),
          cycleAnchorDate: String(data.cycleAnchorDate || '2027-01-01'),
        },
        memberRole: 'owner',
        linkedNurseId: '',
      },
    };
  }

  // Only pre-authorized bootstrap owner accounts can initialize a new cabinet without an invitation.
  // Any other Google account remains strictly blocked until a Permanent account authorizes them.
  if (!normalizedEmail || !BOOTSTRAP_OWNER_EMAILS.has(normalizedEmail)) {
    return { status: 'unauthorized' };
  }

  // Batch 1: Create Cabinet + Owner Member atomically
  const batch1 = writeBatch(db);
  const cabinetPayload = {
    name: 'Cabinet Marzy',
    ownerId: uid,
    baseYear: 2027,
    cycleAnchorDate: '2027-01-01',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const memberPayload = {
    uid,
    displayName: clampStr(displayName || 'Responsable', 80) || 'Responsable',
    memberRole: 'owner',
    linkedNurseId: '',
    inviteId: '',
    createdAt: serverTimestamp(),
  };

  batch1.set(cabinetRef, cabinetPayload);
  batch1.set(doc(db, 'cabinets', cabinetId, 'members', uid), memberPayload);

  try {
    await batch1.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `cabinets/${cabinetId}`);
  }

  // Batch 2: Seed the 6 default nurses (4 permanents + 2 remplaçants) + isolated private contacts
  const batch2 = writeBatch(db);
  for (const n of DEFAULT_NURSES) {
    const nurseRef = doc(db, 'cabinets', cabinetId, 'nurses', n.id);
    batch2.set(nurseRef, {
      firstName: n.firstName,
      lastName: n.lastName,
      initials: n.initials,
      contractType: n.contractType,
      rotationSlot: n.rotationSlot,
      avatarColor: n.avatarColor,
      availabilityNote: n.availabilityNote,
      isActive: true,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const privateRef = doc(db, 'cabinets', cabinetId, 'nurses', n.id, 'private', 'contact');
    batch2.set(privateRef, {
      phone: '',
      contactEmail: '',
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch2.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `cabinets/${cabinetId}/nurses`);
  }

  return {
    status: 'authorized',
    session: {
      cabinet: {
        id: cabinetId,
        name: cabinetPayload.name,
        ownerId: uid,
        baseYear: cabinetPayload.baseYear,
        cycleAnchorDate: cabinetPayload.cycleAnchorDate,
      },
      memberRole: 'owner',
      linkedNurseId: '',
    },
  };
}

export function subscribeToCabinet(
  cabinetId: string,
  onData: (cabinet: Cabinet) => void
): Unsubscribe {
  const path = `cabinets/${cabinetId}`;
  return onSnapshot(
    doc(db, 'cabinets', cabinetId),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        const rawName = String(d.name || 'Cabinet Marzy');
        onData({
          id: snap.id,
          name: rawName === 'Cabinet Marzy · Fourchambault' ? 'Cabinet Marzy' : rawName,
          ownerId: String(d.ownerId),
          baseYear: Number(d.baseYear),
          cycleAnchorDate: String(d.cycleAnchorDate),
        });
      }
    },
    (err) => handleFirestoreError(err, OperationType.GET, path)
  );
}

export function subscribeToNurses(
  cabinetId: string,
  onData: (nurses: NurseProfile[]) => void
): Unsubscribe {
  const path = `cabinets/${cabinetId}/nurses`;
  const q = query(collection(db, 'cabinets', cabinetId, 'nurses'), limit(20));
  return onSnapshot(
    q,
    (snap) => {
      const list: NurseProfile[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          firstName: String(data.firstName),
          lastName: String(data.lastName ?? ''),
          initials: String(data.initials),
          contractType: data.contractType as ContractType,
          rotationSlot: Number(data.rotationSlot),
          avatarColor: String(data.avatarColor),
          availabilityNote: String(data.availabilityNote ?? ''),
          isActive: Boolean(data.isActive),
          createdByUid: String(data.createdByUid),
        };
      });
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeToReplacements(
  cabinetId: string,
  onData: (items: ReplacementRequest[]) => void
): Unsubscribe {
  const path = `cabinets/${cabinetId}/replacements`;
  const q = query(collection(db, 'cabinets', cabinetId, 'replacements'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const list: ReplacementRequest[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          requesterNurseId: String(data.requesterNurseId),
          requesterName: String(data.requesterName),
          startDate: String(data.startDate),
          endDate: String(data.endDate),
          reason: String(data.reason ?? ''),
          status: data.status as ReplacementStatus,
          replacementNurseId: String(data.replacementNurseId ?? ''),
          replacementName: String(data.replacementName ?? ''),
          createdByUid: String(data.createdByUid),
        };
      });
      list.sort((a, b) => a.startDate.localeCompare(b.startDate));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeToOverrides(
  cabinetId: string,
  onData: (items: DayOverride[]) => void
): Unsubscribe {
  const path = `cabinets/${cabinetId}/overrides`;
  const q = query(collection(db, 'cabinets', cabinetId, 'overrides'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const list: DayOverride[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          date: String(data.date),
          nurseId: String(data.nurseId),
          sector: data.sector as SectorCode,
          note: String(data.note ?? ''),
          createdByUid: String(data.createdByUid),
        };
      });
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeToCabinetMembers(
  cabinetId: string,
  onData: (members: CabinetMember[]) => void
): Unsubscribe {
  const path = `cabinets/${cabinetId}/members`;
  const q = query(collection(db, 'cabinets', cabinetId, 'members'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const list: CabinetMember[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          uid: String(data.uid),
          displayName: String(data.displayName),
          memberRole: (data.memberRole as MemberRole) || 'reader',
          linkedNurseId: String(data.linkedNurseId ?? ''),
          inviteId: String(data.inviteId ?? ''),
        };
      });
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeToCabinetInvites(
  uid: string,
  onData: (invites: CabinetInvite[]) => void
): Unsubscribe {
  const path = 'cabinetInvites';
  const q = query(
    collection(db, 'cabinetInvites'),
    where('invitedByUid', '==', uid),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: CabinetInvite[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          cabinetId: String(data.cabinetId),
          cabinetName: String(data.cabinetName),
          email: String(data.email),
          memberRole: data.memberRole === 'nurse' ? 'nurse' : 'reader',
          linkedNurseId: String(data.linkedNurseId ?? ''),
          status: data.status === 'accepted' ? 'accepted' : 'pending',
          invitedByUid: String(data.invitedByUid),
        };
      });
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export async function createCabinetInvite(input: {
  cabinetId: string;
  cabinetName: string;
  email: string;
  memberRole: 'nurse' | 'reader';
  linkedNurseId: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const normalizedEmail = input.email.trim().toLowerCase().slice(0, 120);
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('Adresse email Google invalide.');
  }
  const inviteId = `inv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `cabinetInvites/${inviteId}`;
  try {
    await setDoc(doc(db, 'cabinetInvites', inviteId), {
      cabinetId: input.cabinetId,
      cabinetName: clampStr(input.cabinetName, 100) || 'Cabinet Infirmier',
      email: normalizedEmail,
      memberRole: input.memberRole,
      linkedNurseId: input.linkedNurseId,
      status: 'pending',
      invitedByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function revokeCabinetInvite(inviteId: string): Promise<void> {
  const path = `cabinetInvites/${inviteId}`;
  try {
    await deleteDoc(doc(db, 'cabinetInvites', inviteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function removeCabinetMember(
  cabinetId: string,
  memberUid: string,
  inviteId?: string
): Promise<void> {
  const path = `cabinets/${cabinetId}/members/${memberUid}`;
  try {
    await deleteDoc(doc(db, 'cabinets', cabinetId, 'members', memberUid));
    if (inviteId) {
      try {
        await deleteDoc(doc(db, 'cabinetInvites', inviteId));
      } catch {
        // Non-blocking cleanup if invite was already removed
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateCabinetSettings(
  cabinetId: string,
  updates: { name: string; baseYear: number; cycleAnchorDate: string }
): Promise<void> {
  const path = `cabinets/${cabinetId}`;
  try {
    await updateDoc(doc(db, 'cabinets', cabinetId), {
      name: clampStr(updates.name, 100) || 'Cabinet Infirmier',
      baseYear: Math.min(2035, Math.max(2024, Math.round(updates.baseYear))),
      cycleAnchorDate: updates.cycleAnchorDate,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function getNursePrivateContact(
  cabinetId: string,
  nurseId: string
): Promise<NursePrivateContact> {
  const path = `cabinets/${cabinetId}/nurses/${nurseId}/private/contact`;
  try {
    const snap = await getDoc(doc(db, 'cabinets', cabinetId, 'nurses', nurseId, 'private', 'contact'));
    if (!snap.exists()) {
      return { phone: '', contactEmail: '' };
    }
    const d = snap.data();
    return {
      phone: String(d.phone ?? ''),
      contactEmail: String(d.contactEmail ?? ''),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function updateNurseProfile(
  cabinetId: string,
  nurseId: string,
  profile: {
    firstName: string;
    lastName: string;
    initials: string;
    contractType: ContractType;
    rotationSlot: number;
    avatarColor: string;
    availabilityNote: string;
    isActive: boolean;
  },
  privateContact: NursePrivateContact
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;

  const firstName = clampStr(profile.firstName, 60) || 'Infirmier';
  const lastName = clampStr(profile.lastName, 60);
  const initials = clampStr(profile.initials, 4).toUpperCase() || firstName.slice(0, 2).toUpperCase();
  const rotationSlot =
    profile.contractType === 'remplacant'
      ? 0
      : Math.min(4, Math.max(1, Math.round(profile.rotationSlot || 1)));
  const avatarColor = /^#[0-9a-fA-F]{6}$/.test(profile.avatarColor)
    ? profile.avatarColor
    : '#0284C7';

  const nurseRef = doc(db, 'cabinets', cabinetId, 'nurses', nurseId);
  const privateRef = doc(db, 'cabinets', cabinetId, 'nurses', nurseId, 'private', 'contact');

  try {
    await updateDoc(nurseRef, {
      firstName,
      lastName,
      initials,
      contractType: profile.contractType,
      rotationSlot,
      avatarColor,
      availabilityNote: clampStr(profile.availabilityNote, 240),
      isActive: Boolean(profile.isActive),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `cabinets/${cabinetId}/nurses/${nurseId}`);
  }

  try {
    const existingPrivate = await getDoc(privateRef);
    const contactPayload = {
      phone: clampStr(privateContact.phone, 30),
      contactEmail: clampStr(privateContact.contactEmail, 120),
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    };
    if (existingPrivate.exists()) {
      await updateDoc(privateRef, contactPayload);
    } else {
      await setDoc(privateRef, contactPayload);
    }
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `cabinets/${cabinetId}/nurses/${nurseId}/private/contact`
    );
  }
}

export async function renameSubstituteQuick(
  cabinetId: string,
  nurseId: string,
  newFirstName: string
): Promise<string> {
  const cleanName = clampStr(newFirstName, 60);
  if (!cleanName) return '';
  const initials =
    cleanName
      .replace(/[^a-zA-ZÀ-ÿ0-9]/g, '')
      .slice(0, 2)
      .toUpperCase() || 'RM';
  const path = `cabinets/${cabinetId}/nurses/${nurseId}`;
  try {
    await updateDoc(doc(db, 'cabinets', cabinetId, 'nurses', nurseId), {
      firstName: cleanName,
      initials,
      availabilityNote: 'Accès lecteur · Remplaçant(e) enregistré(e)',
      updatedAt: serverTimestamp(),
    });
    return cleanName;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createReplacementRequest(
  cabinetId: string,
  input: {
    requesterNurseId: string;
    requesterName: string;
    startDate: string;
    endDate: string;
    reason: string;
    replacementNurseId?: string;
    replacementName?: string;
  }
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;

  const reqId = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const hasReplacement = Boolean(input.replacementNurseId && input.replacementName);
  const path = `cabinets/${cabinetId}/replacements/${reqId}`;

  try {
    await setDoc(doc(db, 'cabinets', cabinetId, 'replacements', reqId), {
      requesterNurseId: input.requesterNurseId,
      requesterName: clampStr(input.requesterName, 60),
      startDate: input.startDate,
      endDate: input.endDate >= input.startDate ? input.endDate : input.startDate,
      reason: clampStr(input.reason, 160),
      status: hasReplacement ? 'accepted' : 'pending',
      replacementNurseId: hasReplacement ? input.replacementNurseId! : '',
      replacementName: hasReplacement ? clampStr(input.replacementName!, 60) : '',
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function acceptReplacementRequest(
  cabinetId: string,
  requestId: string,
  replacementNurseId: string,
  replacementName: string
): Promise<void> {
  const path = `cabinets/${cabinetId}/replacements/${requestId}`;
  try {
    await updateDoc(doc(db, 'cabinets', cabinetId, 'replacements', requestId), {
      status: 'accepted',
      replacementNurseId,
      replacementName: clampStr(replacementName, 60),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function reopenReplacementRequest(
  cabinetId: string,
  requestId: string
): Promise<void> {
  const path = `cabinets/${cabinetId}/replacements/${requestId}`;
  try {
    await updateDoc(doc(db, 'cabinets', cabinetId, 'replacements', requestId), {
      status: 'pending',
      replacementNurseId: '',
      replacementName: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cancelReplacementRequest(
  cabinetId: string,
  requestId: string
): Promise<void> {
  const path = `cabinets/${cabinetId}/replacements/${requestId}`;
  try {
    await updateDoc(doc(db, 'cabinets', cabinetId, 'replacements', requestId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteReplacementRequest(
  cabinetId: string,
  requestId: string
): Promise<void> {
  const path = `cabinets/${cabinetId}/replacements/${requestId}`;
  try {
    await deleteDoc(doc(db, 'cabinets', cabinetId, 'replacements', requestId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function upsertDayOverride(
  cabinetId: string,
  date: string,
  nurseId: string,
  sector: SectorCode,
  note: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const overrideId = `${date}__${sanitizeId(nurseId)}`;
  const ref = doc(db, 'cabinets', cabinetId, 'overrides', overrideId);
  const path = `cabinets/${cabinetId}/overrides/${overrideId}`;

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        sector,
        note: clampStr(note, 140),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        date,
        nurseId,
        sector,
        note: clampStr(note, 140),
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function removeDayOverride(
  cabinetId: string,
  date: string,
  nurseId: string
): Promise<void> {
  const overrideId = `${date}__${sanitizeId(nurseId)}`;
  const path = `cabinets/${cabinetId}/overrides/${overrideId}`;
  try {
    await deleteDoc(doc(db, 'cabinets', cabinetId, 'overrides', overrideId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function swapNurseShiftsForDay(
  cabinetId: string,
  date: string,
  nurseAId: string,
  sectorA: SectorCode,
  nurseBId: string,
  sectorB: SectorCode
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;

  const idA = `${date}__${sanitizeId(nurseAId)}`;
  const idB = `${date}__${sanitizeId(nurseBId)}`;
  const refA = doc(db, 'cabinets', cabinetId, 'overrides', idA);
  const refB = doc(db, 'cabinets', cabinetId, 'overrides', idB);

  try {
    const [snapA, snapB] = await Promise.all([getDoc(refA), getDoc(refB)]);
    const batch = writeBatch(db);

    if (snapA.exists()) {
      batch.update(refA, {
        sector: sectorB,
        note: 'Échange de poste',
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(refA, {
        date,
        nurseId: nurseAId,
        sector: sectorB,
        note: 'Échange de poste',
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (snapB.exists()) {
      batch.update(refB, {
        sector: sectorA,
        note: 'Échange de poste',
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(refB, {
        date,
        nurseId: nurseBId,
        sector: sectorA,
        note: 'Échange de poste',
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `cabinets/${cabinetId}/overrides`);
  }
}
