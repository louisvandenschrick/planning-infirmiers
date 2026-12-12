# Spécification de Sécurité Firestore — Cabinet Infirmier

## 1. Invariants de Données
1. **Isolation du Cabinet (Master Gate)** : Aucun document dans `/cabinets/{cabinetId}/nurses`, `/private`, `/replacements`, `/overrides`, ou `/members` ne peut être lu ou écrit si l'utilisateur n'est ni `ownerId` du cabinet parent, ni enregistré dans `/cabinets/{cabinetId}/members/{request.auth.uid}`.
2. **Intégrité d'Identité & Vérification Email** : Toute opération exige `request.auth != null && request.auth.token.email_verified == true`. À la création, `ownerId` ou `createdByUid` doit correspondre exactement à `request.auth.uid` et rester immuable ensuite.
3. **Isolation des Données Personnelles (PII)** : Les numéros de téléphone et emails de contact des infirmières sont isolés dans `/cabinets/{cabinetId}/nurses/{nurseId}/private/contact`, inaccessibles aux personnes extérieures au cabinet.
4. **Intégrité Temporelle** : `createdAt == request.time` à la création ; `createdAt` immuable ensuite ; `updatedAt == request.time` à chaque création ou mise à jour.
5. **Verrouillage d'État Terminal** : Une demande de remplacement passée à `cancelled` ne peut plus être modifiée (`existing().status != 'cancelled'`).
6. **Validation Stricte des Clés et Tailles** : Toutes les créations imposent `hasAll` + `hasOnly`, et toutes les mises à jour imposent `affectedKeys().hasOnly(...)` avec vérification des bornes `.size()`.

## 2. Les "Dirty Dozen" (12 Payloads Malveillants Rejetés)
1. **Unauthenticated Read** : Lecture de `/cabinets/cab_1/nurses` sans authentification -> `PERMISSION_DENIED`.
2. **Unverified Email Write** : Création de cabinet avec `email_verified: false` -> `PERMISSION_DENIED`.
3. **Cross-Cabinet Read** : Utilisateur B tente de lire `/cabinets/cab_A/nurses/nurse_1` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection** : Création d'une infirmière avec un champ fantôme `isAdmin: true` -> `PERMISSION_DENIED` (bloqué par `hasOnly`).
5. **Identity Spoofing** : Création d'une demande de remplacement avec `createdByUid: "autre_uid"` -> `PERMISSION_DENIED`.
6. **ID Poisoning** : Création d'un document avec un ID contenant `/` ou `> 128` caractères -> `PERMISSION_DENIED` (bloqué par `isValidId`).
7. **Value Poisoning on Update** : Mise à jour de `status` vers `"hacked_status"` -> `PERMISSION_DENIED` (bloqué par `isValidReplacement` appelé en tête de `allow update`).
8. **1MB String Exhaustion** : Envoi d'un champ `reason` de 5 000 caractères -> `PERMISSION_DENIED` (`size() <= 160`).
9. **Terminal State Bypass** : Modification d'une demande déjà `cancelled` -> `PERMISSION_DENIED`.
10. **Timestamp Tampering** : Envoi d'un `createdAt` falsifié dans le passé -> `PERMISSION_DENIED` (`== request.time`).
11. **PII Blanket Scraping** : Requête `list` sur `/cabinets` sans filtre `ownerId == request.auth.uid` -> `PERMISSION_DENIED`.
12. **Orphaned Replacement Request** : Création d'une demande pour un `requesterNurseId` inexistant dans le cabinet -> `PERMISSION_DENIED` (vérifié via `exists()`).
