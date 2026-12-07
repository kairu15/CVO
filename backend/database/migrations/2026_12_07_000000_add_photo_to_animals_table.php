<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One managed photograph per animal identity.
 *
 * The bytes live on the private `secure` disk (see AnimalPhotoService) — this
 * table holds only the relative paths, the served MIME type and the dimensions
 * the UI needs to reserve space before the image loads. Keeping the photo on
 * `animals` rather than a new table is deliberate: the map, ownership chain and
 * household lookups already key off this row, so a photo can never drift onto
 * the wrong animal or duplicate the identity.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('animals', function (Blueprint $table): void {
            $table->string('photo_path')->nullable()->after('legacy_beneficiary_id');

            // The small derivative every popup/card reads. The master is only
            // fetched when the animal's record is opened.
            $table->string('photo_thumb_path')->nullable()->after('photo_path');

            $table->string('photo_mime', 50)->nullable()->after('photo_thumb_path');
            $table->unsignedSmallInteger('photo_width')->nullable()->after('photo_mime');
            $table->unsignedSmallInteger('photo_height')->nullable()->after('photo_width');

            // Cache-busting stamp for the URL; changes on every replacement.
            $table->timestamp('photo_updated_at')->nullable()->after('photo_height');
        });
    }

    public function down(): void
    {
        Schema::table('animals', function (Blueprint $table): void {
            $table->dropColumn([
                'photo_path',
                'photo_thumb_path',
                'photo_mime',
                'photo_width',
                'photo_height',
                'photo_updated_at',
            ]);
        });
    }
};
