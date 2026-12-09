-- Idempotent permission grant for the follow-up tracking toggle.
-- Pattern mirrors 20261029010000_upwork_permissions.

INSERT INTO "Permission" (id, key, module, action, label, "createdAt")
VALUES
  (gen_random_uuid(), 'proposals:manage_followup', 'proposals', 'manage_followup', 'Turn proposal follow-up tracking on/off', NOW())
ON CONFLICT (key) DO NOTHING;

-- Owner only. NOT granted to Admin Manager / Regular Manager — matches
-- the preset policy in src/auth/system-role-presets.ts (not listed there).
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r.id, p.id
FROM "Role" r
CROSS JOIN "Permission" p
WHERE r.name = 'owner'
  AND p.key = 'proposals:manage_followup'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
