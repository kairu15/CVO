<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('contact_messages', function (Blueprint $table): void {
            $table->string('status', 20)->default('unread')->after('handled_at')->index();
            $table->timestamp('read_at')->nullable()->after('status');
            $table->timestamp('archived_at')->nullable()->after('read_at');
            $table->timestamp('last_replied_at')->nullable()->after('archived_at');
            $table->unsignedSmallInteger('reply_count')->default(0)->after('last_replied_at');

            // The visitor's browser generates this once per form session. A
            // retry after a lost response therefore resolves to the same row
            // instead of creating a second inquiry.
            $table->string('submission_token', 64)->nullable()->unique()->after('message');

            // A keyed hash, not the raw address: enough to spot repeated abuse
            // without turning the inbox into a log of visitor IPs.
            $table->string('ip_hash', 64)->nullable()->after('submission_token');
        });
    }

    public function down(): void
    {
        Schema::table('contact_messages', function (Blueprint $table): void {
            $table->dropUnique(['submission_token']);
            $table->dropColumn([
                'status',
                'read_at',
                'archived_at',
                'last_replied_at',
                'reply_count',
                'submission_token',
                'ip_hash',
            ]);
        });
    }
};
