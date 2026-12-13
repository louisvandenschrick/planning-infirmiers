# Spécification de Sécurité Firestore — Cabinet Infirmier

## 1. Invariants de Données
1. **Isolation du Cabinet (Master Gate)** : Aucun document dans `/cabinets/{cabinetId}/nurses`, `/private`, `/replacements`, `/overrides`, ou `/members` ne peut être lu ou écrit si l'utilisateur n'est ni `ownerId` du cabinet parent, ni enregistré dans `/cabinets/{cabinetId}/members/{request.auth.uid}`.
2. **Accès Strictement Sur Invitation Permanente** : Aucun nouveau compte Google ne peut créer de cabinet ni accéder à l'application s'il n'a pas été préalablement autorisé dans `/cabinetInvites` par un membre Permanent (`owner` ou `nurse`) — hormis l'initialisation initiale par les comptes responsables bootstrap.
3. **Séparation des Rôles (Permanents vs Remplaçants Lecteurs)** :
   - Les membres de rôle `reader` (remplaçants) ont un accès strictement en lecture seule sur le cabinet, les profils opérationnels, les remplacements et les modifications journalières.
   - Seuls les membres `owner` ou `nurse` (infirmières permanentes) peuvent créer, modifier, accepter, rouvrir, annuler ou supprimer des remplacements, des surcharges ou des profils, ainsi qu'autoriser ou révoquer d'autres comptes Google.
   - Un membre `reader` ne peut jamais lire les coordonnées privées `/private/contact`.
4. **Demandes réservées aux Permanents** : À la création d'une demande de remplacement, `requesterNurseId` doit obligatoirement pointer vers une infirmière dont `contractType == 'permanent'`.
5. **Intégrité des Invitations & Anti-Escalade** : Un utilisateur ne peut réclamer que l'invitation qui correspond exactement à son email Google vérifié (`email_verified == true`), avec le `memberRole` (`nurse` ou `reader`, jamais `owner`) défini par le Permanent.
6. **Intégrité d'Identité & Vérification Email** : Toute opération exige `request.auth != null && request.auth.token.email_verified == true`. À la création, `ownerId` ou `createdByUid` doit correspondre exactement à `request.auth.uid` et rester immuable ensuite.
7. **Isolation des Données Personnelles (PII)** : Les numéros de téléphone et emails de contact des infirmières sont isolés dans `/cabinets/{cabinetId}/nurses/{nurseId}/private/contact`, accessibles uniquement aux permanents (`owner`/`nurse`).
8. **Intégrité Temporelle** : `createdAt == request.time` à la création ; `createdAt` immuable ensuite ; `updatedAt == request.time` à chaque création ou mise à jour.
9. **Verrouillage d'État Terminal** : Une demande de remplacement passée à `cancelled` ne peut plus être modifiée ; une invitation passée à `accepted` ne peut plus être réutilisée.
10. **Validation Stricte des Clés et Tailles** : Toutes les créations imposent `hasAll` + `hasOnly`, et toutes les mises à jour imposent `affectedKeys().hasOnly(...)` avec vérification des bornes `.size()`.

## 2. Les "Dirty Dozen" (12 Payloads Malveillants Rejetés)
1. **Unauthenticated Read** : Lecture de `/cabinets/cab_1/nurses` sans authentification -> `PERMISSION_DENIED`.
2. **Unauthorized Google Account Cabinet Creation** : Un compte Google non autorisé tente de créer `/cabinets/cab_attacker` -> `PERMISSION_DENIED`.
3. **Reader Replacement Request** : Un membre `reader` tente de créer une demande de remplacement dans `/cabinets/cab_1/replacements` -> `PERMISSION_DENIED`.
4. **Reader Accept Replacement** : Un membre `reader` tente de passer un remplacement `pending` à `accepted` -> `PERMISSION_DENIED`.
5. **Reader Invite Creation** : Un membre `reader` tente de créer une invitation dans `/cabinetInvites` -> `PERMISSION_DENIED`.
6. **Substitute as Requester** : Un membre `owner` tente de créer une demande de remplacement avec `requesterNurseId: "nurse_remplacant_1"` (`contractType == 'remplacant'`) -> `PERMISSION_DENIED`.
7. **Privilege Escalation via Invite** : Un invité `reader` tente de créer son document `members/{uid}` avec `memberRole: "nurse"` ou `"owner"` -> `PERMISSION_DENIED`.
8. **Reader Private PII Read** : Un membre `reader` tente de lire `/cabinets/cab_1/nurses/nurse_odile/private/contact` -> `PERMISSION_DENIED`.
9. **Shadow Field Injection** : Création d'une invitation ou d'une infirmière avec un champ fantôme `isAdmin: true` -> `PERMISSION_DENIED` (bloqué par `hasOnly`).
10. **Terminal State Bypass** : Modification d'une demande déjà `cancelled` ou réclamation d'une invitation déjà `accepted` -> `PERMISSION_DENIED`.
11. **Invite Scraping** : Requête `list` sur `/cabinetInvites` sans correspondance exacte sur `email` vérifié ou `invitedByUid` -> `PERMISSION_DENIED`.
12. **Orphaned Replacement Request** : Création d'une demande pour un `requesterNurseId` inexistant dans le cabinet -> `PERMISSION_DENIED` (vérifié via `exists()`).
