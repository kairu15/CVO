<?php

use App\Models\Permission;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    private const KEY = 'manage_contact_messages';

    public function up(): void
    {
        if (DB::table('permissions')->where('key', self::KEY)->exists()) {
            return;
        }

        $now = now();
        $sort = (int) DB::table('permissions')->where('group', 'Program oversight')->max('sort_order');

        $id = DB::table('permissions')->insertGetId([
            'key' => self::KEY,
            'label' => 'Manage contact messages',
            'description' => 'Read, reply to, archive and retry delivery for messages sent through the public contact form.',
            'risk' => 'sensitive',
            'requires' => json_encode([]),
            'group' => 'Program oversight',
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

        Permission::flushRoleCache();
    }

    public function down(): void
    {
        $id = DB::table('permissions')->where('key', self::KEY)->value('id');

        if ($id !== null) {
            DB::table('role_permissions')->where('permission_id', $id)->delete();
            DB::table('permissions')->where('id', $id)->delete();
        }

        Permission::flushRoleCache();
    }
};
