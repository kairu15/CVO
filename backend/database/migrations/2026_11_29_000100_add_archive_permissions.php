<?php

use App\Models\Permission;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Archive capabilities for the Roles & Permissions matrix.
 *
 * Three separate grants rather than reusing beneficiaries.delete/update:
 * viewing what was deleted, undoing a delete, and erasing it forever carry
 * very different risk. The office can let a role audit the archive without
 * letting it purge, and the capability matrix stays legible.
 *
 * Administrator only by default. A technician is deliberately NOT granted
 * any of these; the API policy additionally requires the admin role, so a
 * stray grant cannot expose the archive to a field account.
 */
return new class extends Migration
{
    /** @var list<array{0: string, 1: string, 2: string, 3: string, 4: list<string>}> */
    private const CATALOG = [
        [
            'beneficiaries.archive.view',
            'View the beneficiary archive',
            'See deleted households, who removed them, and what the archive holds.',
            'sensitive',
            ['beneficiaries.view'],
        ],
        [
            'beneficiaries.archive.restore',
            'Restore archived beneficiaries',
            'Restore a deleted household and the records removed with it.',
            'critical',
            ['beneficiaries.archive.view'],
        ],
        [
            'beneficiaries.archive.purge',
            'Permanently delete archived beneficiaries',
            'Erase an archived household, its records and its stored photos forever.',
            'critical',
            ['beneficiaries.archive.view'],
        ],
    ];

    private const GROUP = 'Beneficiaries';

    public function up(): void
    {
        $now = now();
        $sort = (int) DB::table('permissions')->where('group', self::GROUP)->max('sort_order');

        foreach (self::CATALOG as [$key, $label, $description, $risk, $requires]) {
            if (DB::table('permissions')->where('key', $key)->exists()) {
                continue;
            }

            $permissionId = DB::table('permissions')->insertGetId([
                'key' => $key,
                'label' => $label,
                'description' => $description,
                'risk' => $risk,
                'requires' => json_encode($requires),
                'group' => self::GROUP,
                'sort_order' => ++$sort,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            DB::table('role_permissions')->insert([
                'role' => 'admin',
                'permission_id' => $permissionId,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        Permission::flushRoleCache();
    }

    public function down(): void
    {
        $ids = DB::table('permissions')
            ->whereIn('key', array_column(self::CATALOG, 0))
            ->pluck('id');

        DB::table('role_permissions')->whereIn('permission_id', $ids)->delete();
        DB::table('permissions')->whereIn('key', $ids)->delete();

        Permission::flushRoleCache();
    }
};
