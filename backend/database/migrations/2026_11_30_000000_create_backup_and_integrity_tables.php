<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('backup_sets', function (Blueprint $table): void {
            $table->id();
            $table->string('set_id')->unique();
            $table->string('type', 20);
            $table->string('status', 30)->default('pending')->index();
            $table->string('disk', 60)->default('local');
            $table->string('path');
            $table->unsignedBigInteger('size_bytes')->default(0);
            $table->string('checksum', 64)->nullable();
            $table->boolean('encrypted')->default(true);
            $table->boolean('kept')->default(false)->index();
            $table->json('manifest')->nullable();
            $table->json('uploaded_targets')->nullable();
            $table->string('trigger', 40)->default('manual');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('error')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('verified_at')->nullable()->index();
            $table->timestamps();

            $table->index(['type', 'created_at']);
        });

        Schema::create('stored_files', function (Blueprint $table): void {
            $table->id();
            $table->string('disk', 60);
            // 512 + disk 60 stays under MySQL's 3072-byte index limit in utf8mb4.
            $table->string('path', 512);
            $table->unsignedBigInteger('size_bytes')->default(0);
            $table->string('sha256', 64);
            $table->string('mime', 120)->nullable();
            $table->string('subject_type', 120)->nullable();
            $table->unsignedBigInteger('subject_id')->nullable();
            $table->timestamps();

            $table->unique(['disk', 'path'], 'stored_files_disk_path_unique');
            $table->index(['subject_type', 'subject_id']);
        });

        Schema::create('integrity_findings', function (Blueprint $table): void {
            $table->id();
            $table->string('fingerprint', 64)->unique();
            $table->string('check_name', 80)->index();
            $table->string('severity', 20)->index();
            $table->string('title');
            $table->text('detail');
            $table->json('context')->nullable();
            $table->unsignedInteger('occurrences')->default(1);
            $table->timestamp('first_seen_at')->nullable();
            $table->timestamp('last_seen_at')->nullable();
            $table->timestamp('reviewed_at')->nullable();
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('integrity_states', function (Blueprint $table): void {
            $table->string('key')->primary();
            $table->json('value')->nullable();
            $table->timestamp('checked_at')->nullable();
            $table->timestamps();
        });

        Schema::create('backup_uploads', function (Blueprint $table): void {
            $table->id();
            $table->uuid('upload_id')->unique();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('original_name');
            $table->unsignedBigInteger('expected_bytes')->default(0);
            $table->unsignedBigInteger('received_bytes')->default(0);
            $table->string('status', 20)->default('uploading');
            $table->string('temp_path');
            $table->text('error')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('backup_uploads');
        Schema::dropIfExists('integrity_states');
        Schema::dropIfExists('integrity_findings');
        Schema::dropIfExists('stored_files');
        Schema::dropIfExists('backup_sets');
    }
};
