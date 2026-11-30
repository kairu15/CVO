<?php

namespace Tests\Feature;

use App\Mail\BackupFailureMail;
use App\Models\ActivityLog;
use App\Models\BackupSet;
use App\Models\StoredFile;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\Backup\BackupCipher;
use App\Services\Backup\BackupService;
use App\Services\Backup\FileLedger;
use App\Services\Backup\IntegrityService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

class BackupRecoveryTest extends TestCase
{
    use RefreshDatabase;

    private string $base;

    private string $privateRoot;

    private string $publicRoot;

    private User $admin;

    private User $technician;

    protected function setUp(): void
    {
        parent::setUp();

        $this->base = storage_path('framework/testing/backups-'.Str::uuid());
        $this->privateRoot = $this->base.'/private';
        $this->publicRoot = $this->base.'/public';
        File::ensureDirectoryExists($this->privateRoot, 0700);
        File::ensureDirectoryExists($this->publicRoot, 0700);

        config([
            'cvo.backup.passphrase' => 'a-long-test-passphrase',
            'cvo.backup.storage_path' => $this->base.'/sets',
            'cvo.backup.disks' => ['local'],
            'cvo.backup.file_roots' => [
                'private' => $this->privateRoot,
                'public' => $this->publicRoot,
            ],
            'cvo.backup.excluded_paths' => [],
            'cvo.backup.retention' => ['daily' => 7, 'weekly' => 4, 'monthly' => 12, 'floor' => 3],
        ]);

        $this->admin = User::factory()->create(['role' => 'admin']);
        $this->technician = User::factory()->create(['role' => 'technician']);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->base);
        parent::tearDown();
    }

    private function backups(): BackupService
    {
        return app(BackupService::class);
    }

    public function test_encrypted_backup_round_trips_and_refuses_wrong_passphrase_or_flipped_byte(): void
    {
        $source = $this->base.'/source.txt';
        $encrypted = $this->base.'/source.enc';
        file_put_contents($source, str_repeat('CVO backup payload. ', 5000));
        $cipher = app(BackupCipher::class);

        $hash = $cipher->encryptFile($source, $encrypted, 'a-long-test-passphrase');
        $this->assertSame(hash_file('sha256', $encrypted), $hash);
        $this->assertStringNotContainsString('CVO backup payload.', (string) file_get_contents($encrypted));

        $decrypted = $this->base.'/decrypted.txt';
        $cipher->decryptFile($encrypted, $decrypted, 'a-long-test-passphrase');
        $this->assertSame(file_get_contents($source), file_get_contents($decrypted));

        $this->expectException(RuntimeException::class);
        $cipher->decryptFile($encrypted, $this->base.'/wrong.txt', 'a-different-passphrase');
    }

    public function test_a_flipped_ciphertext_byte_is_rejected(): void
    {
        $source = $this->base.'/source.txt';
        $encrypted = $this->base.'/source.enc';
        file_put_contents($source, 'some backup bytes');
        $cipher = app(BackupCipher::class);
        $cipher->encryptFile($source, $encrypted, 'a-long-test-passphrase');

        $bytes = file_get_contents($encrypted);
        $bytes[strlen($bytes) - 20] = chr(ord($bytes[strlen($bytes) - 20]) ^ 1);
        file_put_contents($encrypted, $bytes);

        $this->expectException(RuntimeException::class);
        $cipher->decryptFile($encrypted, $this->base.'/out.txt', 'a-long-test-passphrase');
    }

    public function test_full_backup_creates_manifest_checksums_and_passes_a_real_scratch_restore_test(): void
    {
        file_put_contents($this->privateRoot.'/secure-photo.jpg', 'photo-bytes');
        file_put_contents($this->publicRoot.'/document.pdf', 'document-bytes');

        $set = $this->backups()->run(BackupSet::TYPE_FULL, 'test', $this->admin, null, false);

        $this->assertSame(BackupSet::STATUS_VERIFIED, $set['status']);
        $this->assertTrue($set['encrypted']);
        $this->assertNotEmpty($set['checksum']);
        $this->assertSame(2, $set['manifest']['files']['file_count']);
        $this->assertNotEmpty($set['manifest']['audit_chain_head']);

        $model = BackupSet::where('set_id', $set['set_id'])->firstOrFail();
        $this->assertFileExists($this->backups()->offlinePath($model));
        $this->assertStringNotContainsString('photo-bytes', (string) file_get_contents(
            dirname($this->backups()->offlinePath($model)).'/files.zip.enc',
        ));

        $verified = $this->backups()->verify($model, true, $this->admin);
        $this->assertTrue($verified['manifest']['restore_test']['ok']);
        $this->assertSame('Row counts match the manifest.', $verified['manifest']['restore_test']['message']);
    }

    public function test_a_cvobak_file_can_be_imported_and_dry_run_restored_for_bare_metal(): void
    {
        file_put_contents($this->privateRoot.'/offline.txt', 'offline');
        $created = $this->backups()->run(BackupSet::TYPE_FILES, 'test', $this->admin, null, false);
        $set = BackupSet::where('set_id', $created['set_id'])->firstOrFail();
        $package = $this->backups()->offlinePath($set);
        $this->assertNotNull($package);

        BackupSet::whereKey($set->id)->delete();

        $this->artisan('backup:restore', [
            'set' => $package,
            '--files' => true,
            '--dry-run' => true,
        ])->assertExitCode(0)->expectsOutputToContain('Imported '.$set->set_id);
    }

    public function test_restore_files_takes_a_safety_backup_and_restores_the_original_bytes(): void
    {
        file_put_contents($this->privateRoot.'/original.txt', 'original');
        $created = $this->backups()->run(BackupSet::TYPE_FILES, 'test', $this->admin, null, false);
        $set = BackupSet::where('set_id', $created['set_id'])->firstOrFail();

        file_put_contents($this->privateRoot.'/original.txt', 'changed');
        $result = $this->backups()->restore($set, false, true, false, $this->admin);

        $this->assertFalse($result['dry_run']);
        $this->assertFileExists($this->privateRoot.'/original.txt');
        $this->assertSame('original', file_get_contents($this->privateRoot.'/original.txt'));
        $this->assertNotEmpty($result['safety_backup']);
        $this->assertDatabaseHas('activity_logs', ['action' => 'backup_restored']);
    }

    public function test_retention_never_prunes_below_the_floor_or_a_kept_set(): void
    {
        $kept = null;
        for ($i = 0; $i < 12; $i++) {
            $set = BackupSet::create([
                'set_id' => 'retention-'.$i,
                'type' => BackupSet::TYPE_FULL,
                'status' => BackupSet::STATUS_VERIFIED,
                'disk' => 'local',
                'path' => 'missing-'.$i,
                'encrypted' => true,
                'verified_at' => now()->subDays($i),
                'manifest' => [],
            ]);
            $set->forceFill(['created_at' => now()->subDays($i), 'updated_at' => now()->subDays($i)])->save();
            if ($i === 10) {
                $set->forceFill(['kept' => true])->save();
                $kept = $set;
            }
        }

        $result = $this->backups()->prune($this->admin);

        $this->assertGreaterThan(0, $result['deleted']);
        $this->assertGreaterThanOrEqual(3, BackupSet::count());
        $this->assertDatabaseHas('backup_sets', ['id' => $kept->id]);
    }

    public function test_backup_api_is_forbidden_to_a_technician_but_readable_by_an_admin(): void
    {
        $this->actingAs($this->technician)->getJson('/api/v1/admin/backups')->assertForbidden();
        $this->actingAs($this->admin)->getJson('/api/v1/admin/backups')->assertOk()->assertJsonPath('data.status.configured', true);
    }

    public function test_invalid_cron_settings_are_rejected(): void
    {
        $this->actingAs($this->admin)
            ->patchJson('/api/v1/admin/backups/settings', ['full_cron' => 'not a cron'])
            ->assertStatus(422);

        $this->actingAs($this->admin)
            ->patchJson('/api/v1/admin/backups/settings', ['full_cron' => '15 2 * * *'])
            ->assertOk();
    }

    public function test_audit_hash_chain_detects_a_modified_row_and_a_gap_after_baseline(): void
    {
        $audit = app(AuditLogger::class);
        $audit->log($this->admin, 'settings_updated', null, ['section' => 'one']);
        $audit->log($this->admin, 'settings_updated', null, ['section' => 'two']);
        $audit->log($this->admin, 'settings_updated', null, ['section' => 'three']);

        $integrity = app(IntegrityService::class);
        $this->assertSame(0, count($integrity->checkAuditChain()['findings']));

        $first = ActivityLog::orderBy('id')->firstOrFail();
        DB::table('activity_logs')->where('id', $first->id)->update(['action' => 'user_deleted']);

        $findings = $integrity->checkAuditChain()['findings'];
        $this->assertNotEmpty($findings);
        $this->assertSame('audit_modified', $findings[0]['check_name']);

        $last = ActivityLog::orderByDesc('id')->firstOrFail();
        $audit->log($this->admin, 'settings_updated', null, ['section' => 'four']);
        DB::table('activity_logs')->where('id', $last->id + 1)->delete();
        $audit->log($this->admin, 'settings_updated', null, ['section' => 'five']);

        $gap = collect($integrity->checkAuditChain()['findings'])->firstWhere('check_name', 'audit_gap');
        $this->assertNotNull($gap);
    }

    public function test_a_backup_failure_emails_administrators(): void
    {
        Mail::fake();

        $this->backups()->alertFailure('cvo-backup-test', 'Not enough free disk space.');

        Mail::assertSent(BackupFailureMail::class, function (BackupFailureMail $mail): bool {
            return $mail->backupLabel === 'cvo-backup-test'
                && str_contains($mail->reason, 'disk space')
                && $mail->hasTo($this->admin->email);
        });
    }

    public function test_file_ledger_detects_missing_modified_and_unknown_files(): void
    {
        Storage::fake('local');
        Storage::fake('secure');
        Storage::fake('public');
        Storage::disk('secure')->put('photo.jpg', 'original');
        $ledger = app(FileLedger::class);
        $ledger->record('secure', 'photo.jpg');
        $this->assertSame(0, count($ledger->check()['modified']));

        Storage::disk('secure')->put('photo.jpg', 'tampered');
        $check = $ledger->check();
        $this->assertNotEmpty($check['modified']);
        $this->assertSame('secure', $check['modified'][0]['disk']);

        Storage::disk('secure')->delete('photo.jpg');
        $this->assertNotEmpty($ledger->check()['missing']);

        Storage::disk('secure')->put('new-unknown.jpg', 'x');
        $this->assertNotEmpty($ledger->check()['unknown']);
        $this->assertDatabaseHas('stored_files', ['disk' => 'secure', 'path' => 'photo.jpg']);
    }
}
