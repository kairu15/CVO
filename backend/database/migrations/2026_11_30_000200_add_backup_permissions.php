<?php

use App\Models\Permission;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /** @var list<array{0:string,1:string,2:string,3:string,4:list<string>}> */
    private const CATALOG = [
        ['backups.view', 'View backup health and backup sets', 'See backup status, integrity findings and recovery readiness.', 'sensitive', []],
        ['backups.create', 'Create backups and integrity checks', 'Run a backup or an integrity check, and verify/keep/delete sets.', 'sensitive', ['backups.view']],
        ['backups.download', 'Download offline backups', 'Download an encrypted .cvobak file for a USB drive or another machine.', 'critical', ['backups.view']],
        ['backups.restore', 'Restore a backup', 'Replace the live database and/or files from a verified set. Requires password and typed confirmation.', 'critical', ['backups.view']],
        ['backups.manage_settings', 'Manage backup settings', 'Change schedule, retention and remote targets. Secrets are never echoed.', 'critical', ['backups.view']],
    ];

    public function up(): void
    {
        $now = now();
        $sort = (int) DB::table('permissions')->where('group', 'Backup & Recovery')->max('sort_order');

        foreach (self::CATALOG as [$key, $label, $description, $risk, $requires]) {
            if (DB::table('permissions')->where('key', $key)->exists()) {
                continue;
            }

            $id = DB::table('permissions')->insertGetId([
                'key' => $key,
                'label' => $label,
                'description' => $description,
                'risk' => $risk,
                'requires' => json_encode($requires),
                'group' => 'Backup & Recovery',
                'sort_order' => ++$sort,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            DB::table('role_permissions')->insert([
                'role' => 'admin',
                'permission_id' => $id,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        Permission::flushRoleCache();
    }

    public function down(): void
    {
        $ids = DB::table('permissions')->whereIn('key', array_column(self::CATALOG, 0))->pluck('id');
        DB::table('role_permissions')->whereIn('permission_id', $ids)->delete();
        DB::table('permissions')->whereIn('key', $ids)->delete();
        Permission::flushRoleCache();
    }
};
