<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Per-account search history.
 *
 * One nullable JSON column on `users` rather than a table: the history is a
 * small, per-person, replace-wholesale preference (the same shape as the
 * notification switches already stored here), and it is read only by the
 * account it belongs to. A table would add a row-per-search write for data
 * that is capped at a handful of short strings per search bar.
 *
 * Shape: {"<context>": ["term", ...], ...} — contexts in most-recently-used
 * order, terms newest first. See App\Services\SearchHistoryService for the
 * caps and validation.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->json('search_history')->nullable()->after('notification_preferences');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->dropColumn('search_history');
        });
    }
};
