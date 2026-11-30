<?php

namespace App\Services\Backup;

use App\Mail\IntegrityAlertMail;
use App\Models\ActivityLog;
use App\Models\IntegrityFinding;
use App\Models\IntegrityState;
use App\Models\User;
use App\Models\UserNotification;
use App\Services\AuditLogger;
use App\Support\AuditHashChain;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * Detects changes made outside the application.
 *
 * Findings are reported, never auto-fixed. A fingerprint makes repeated runs
 * update one row instead of flooding the table; critical email is throttled.
 */
class IntegrityService
{
    public function __construct(
        private readonly FileLedger $ledger,
        private readonly AuditLogger $audit,
    ) {}

    /**
     * @return array{findings: int, critical: int, baseline: int, checks: array<string,mixed>}
     */
    public function run(?User $actor = null): array
    {
        $baseline = 0;
        if ($this->ledger->count() === 0) {
            $baseline = $this->ledger->baseline();
        }

        $found = [];
        $chain = $this->checkAuditChain();
        $files = $this->checkFiles();
        $anomalies = $this->checkAnomalies();
        $code = $this->checkCode();

        foreach ($chain['findings'] as $finding) {
            $found[] = $this->upsert($finding);
        }
        foreach ($files['findings'] as $finding) {
            $found[] = $this->upsert($finding);
        }
        foreach ($anomalies as $finding) {
            $found[] = $this->upsert($finding);
        }
        foreach ($code as $finding) {
            $found[] = $this->upsert($finding);
        }

        $critical = collect($found)->where('severity', 'critical')->count();
        $this->alertCritical($found);

        IntegrityState::updateOrCreate(
            ['key' => 'last_run'],
            ['value' => [
                'findings' => count($found),
                'critical' => $critical,
                'baseline' => $baseline,
                'chain' => $chain['summary'],
                'files' => $files['summary'],
            ], 'checked_at' => now()],
        );

        $this->audit->log($actor, 'integrity_check', null, [
            'findings' => count($found),
            'critical' => $critical,
            'baseline_files' => $baseline,
        ]);

        return [
            'findings' => count($found),
            'critical' => $critical,
            'baseline' => $baseline,
            'checks' => [
                'chain' => $chain['summary'],
                'files' => $files['summary'],
                'anomalies' => count($anomalies),
                'code' => count($code),
            ],
        ];
    }

    /**
     * Verify the hash chain and id continuity.
     *
     * @return array{findings: list<array<string,mixed>>, summary: array<string,mixed>}
     */
    public function checkAuditChain(): array
    {
        $findings = [];
        $previous = null;
        $previousId = null;
        $checked = 0;

        // Historical id gaps may predate this feature (the app has always
        // allowed hard-deleted audit rows through direct DB access). Record the
        // starting head once; gaps ABOVE it are live evidence, older gaps are
        // not re-reported on every run.
        $gapState = IntegrityState::find('audit_gap_baseline_id');
        $baselineId = (int) ($gapState?->value['id'] ?? 0);
        if (! $gapState) {
            $baselineId = (int) ActivityLog::query()->max('id');
            IntegrityState::updateOrCreate(
                ['key' => 'audit_gap_baseline_id'],
                ['value' => ['id' => $baselineId], 'checked_at' => now()],
            );
        }

        ActivityLog::query()->orderBy('id')->select([
            'id', 'actor_id', 'actor_name', 'actor_email', 'actor_role', 'action',
            'target_type', 'target_id', 'ip_address', 'user_agent', 'context',
            'old_values', 'new_values', 'created_at', 'prev_hash', 'row_hash',
        ])->chunk(500, function ($rows) use (&$findings, &$previous, &$previousId, &$checked, $baselineId): void {
            foreach ($rows as $row) {
                $checked++;

                if ($previousId !== null && $row->id !== $previousId + 1 && $row->id > $baselineId) {
                    $findings[] = $this->finding(
                        'audit_gap',
                        'critical',
                        'Audit log id gap',
                        "Audit rows jump from #{$previousId} to #{$row->id}. Rows may have been deleted directly in the database.",
                        ['after_id' => $previousId, 'next_id' => $row->id],
                    );
                }

                if ($row->row_hash === null) {
                    $findings[] = $this->finding(
                        'audit_unchained',
                        'warning',
                        'Audit row without a chain hash',
                        "Audit row #{$row->id} has no integrity hash.",
                        ['id' => $row->id],
                    );
                } else {
                    $expected = AuditHashChain::hash($row->getAttributes(), $previous);
                    if (! hash_equals((string) $row->prev_hash, (string) ($previous ?? '')) && ! ($row->prev_hash === null && $previous === null)) {
                        $findings[] = $this->finding(
                            'audit_chain',
                            'critical',
                            'Audit chain broken',
                            "Audit row #{$row->id} does not link to the previous row.",
                            ['id' => $row->id],
                        );
                    } elseif (! hash_equals((string) $row->row_hash, $expected)) {
                        $findings[] = $this->finding(
                            'audit_modified',
                            'critical',
                            'Audit row content changed',
                            "Audit row #{$row->id} no longer matches its hash.",
                            ['id' => $row->id],
                        );
                    }
                }

                $previous = $row->row_hash;
                $previousId = $row->id;
            }
        });

        return [
            'findings' => $findings,
            'summary' => ['checked' => $checked, 'head' => $previous, 'broken' => count($findings)],
        ];
    }

    /**
     * @return array{findings: list<array<string,mixed>>, summary: array<string,mixed>}
     */
    public function checkFiles(): array
    {
        $result = $this->ledger->check();
        $findings = [];

        foreach ($result['missing'] as $file) {
            $findings[] = $this->finding(
                'file_missing',
                'critical',
                'Managed file missing',
                "A file recorded in the database is missing from disk ({$file['disk']}).",
                $file,
            );
        }

        foreach ($result['modified'] as $file) {
            $findings[] = $this->finding(
                'file_modified',
                'critical',
                'Managed file changed',
                "A file's bytes no longer match the ledger ({$file['disk']}).",
                $file,
            );
        }

        foreach ($result['unknown'] as $file) {
            $findings[] = $this->finding(
                'file_unknown',
                'warning',
                'Unknown file on disk',
                "A file exists outside the upload ledger ({$file['disk']}).",
                $file,
            );
        }

        return [
            'findings' => $findings,
            'summary' => [
                'checked' => $result['checked'],
                'missing' => count($result['missing']),
                'modified' => count($result['modified']),
                'unknown' => count($result['unknown']),
            ],
        ];
    }

    /**
     * @return list<array<string,mixed>>
     */
    public function checkAnomalies(): array
    {
        $findings = [];
        $tables = [
            'beneficiaries' => 'Beneficiaries',
            'animals' => 'Animals',
            'animal_ownership_events' => 'Ownership events',
            'activity_logs' => 'Audit rows',
            'monitoring_records' => 'Monitoring records',
        ];
        $current = [];
        foreach ($tables as $table => $label) {
            try {
                $current[$table] = DB::table($table)->count();
            } catch (Throwable) {
                // A database mid-migration may lack a table; skip it this run.
            }
        }

        $state = IntegrityState::find('row_counts');
        $previous = $state?->value['counts'] ?? null;
        $threshold = (float) config('cvo.backup.row_drop_threshold_percent', 20);

        if (is_array($previous)) {
            foreach ($current as $table => $count) {
                $before = (int) ($previous[$table] ?? 0);
                if ($before >= 10 && $count < $before) {
                    $drop = (($before - $count) / $before) * 100;
                    if ($drop >= $threshold) {
                        $findings[] = $this->finding(
                            'row_drop',
                            'critical',
                            'Row count dropped unexpectedly',
                            "{$tables[$table]} fell from {$before} to {$count} since the last check.",
                            ['table' => $table, 'before' => $before, 'after' => $count, 'percent' => round($drop, 1)],
                        );
                    }
                }
            }
        }

        IntegrityState::updateOrCreate(
            ['key' => 'row_counts'],
            ['value' => ['counts' => $current], 'checked_at' => now()],
        );

        // Deletions in the beneficiary table should have a matching audit row.
        $untracked = DB::table('beneficiaries')
            ->whereNotNull('deleted_at')
            ->whereNotExists(function ($query): void {
                $query->select(DB::raw(1))->from('activity_logs')
                    ->where('action', 'beneficiary_deleted')
                    ->whereColumn('activity_logs.target_id', 'beneficiaries.id');
            })
            ->count();

        if ($untracked > 0) {
            $findings[] = $this->finding(
                'soft_delete_without_audit',
                'warning',
                'Soft-deleted rows without an audit entry',
                "{$untracked} archived household(s) have no matching beneficiary_deleted audit row.",
                ['count' => $untracked],
            );
        }

        $orphans = DB::table('animal_ownership_events')
            ->whereNotExists(function ($query): void {
                $query->select(DB::raw(1))->from('animals')
                    ->whereColumn('animals.id', 'animal_ownership_events.animal_id');
            })
            ->count();

        if ($orphans > 0) {
            $findings[] = $this->finding(
                'orphan_ownership_events',
                'critical',
                'Ownership events without an animal',
                "{$orphans} ownership event(s) point at a missing animal.",
                ['count' => $orphans],
            );
        }

        return $findings;
    }

    /**
     * Compare app/public code against the checksum manifest baked at build.
     *
     * @return list<array<string,mixed>>
     */
    public function checkCode(): array
    {
        $manifestPath = base_path('release-manifest.json');
        if (! is_file($manifestPath)) {
            return [];
        }

        $findings = [];
        foreach (file($manifestPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
            if (! preg_match('/^([a-f0-9]{64})\s+\*?(.+)$/', trim($line), $matches)) {
                continue;
            }
            [$hash, $relative] = [$matches[1], ltrim($matches[2], './')];
            $absolute = base_path($relative);

            if (! is_file($absolute)) {
                $findings[] = $this->finding('code_missing', 'critical', 'Application file missing', 'A file from the release manifest is missing.', ['path' => $relative]);
            } elseif (! hash_equals($hash, hash_file('sha256', $absolute) ?: '')) {
                $findings[] = $this->finding('code_modified', 'critical', 'Application code changed', 'A file differs from the release checksum manifest.', ['path' => $relative]);
            }
        }

        return $findings;
    }

    public function summary(): array
    {
        $unreviewed = IntegrityFinding::query()->whereNull('reviewed_at');

        return [
            'unreviewed' => (clone $unreviewed)->count(),
            'critical' => (clone $unreviewed)->where('severity', 'critical')->count(),
            'warning' => (clone $unreviewed)->where('severity', 'warning')->count(),
            'info' => (clone $unreviewed)->where('severity', 'info')->count(),
            'last_run' => IntegrityState::find('last_run')?->checked_at?->toIso8601String(),
            'chain_head' => ActivityLog::query()->orderByDesc('id')->value('row_hash'),
        ];
    }

    public function review(IntegrityFinding $finding, User $actor): IntegrityFinding
    {
        $finding->forceFill(['reviewed_at' => now(), 'reviewed_by' => $actor->id])->save();
        $this->audit->log($actor, 'integrity_reviewed', $finding, ['fingerprint' => $finding->fingerprint]);

        return $finding;
    }

    /**
     * @param  array<string,mixed>  $finding
     */
    private function upsert(array $finding): IntegrityFinding
    {
        $existing = IntegrityFinding::where('fingerprint', $finding['fingerprint'])->first();

        if ($existing) {
            $existing->forceFill([
                'occurrences' => $existing->occurrences + 1,
                'last_seen_at' => now(),
                'severity' => $finding['severity'],
                'title' => $finding['title'],
                'detail' => $finding['detail'],
                'context' => $finding['context'],
            ])->save();

            return $existing;
        }

        return IntegrityFinding::create($finding + [
            'occurrences' => 1,
            'first_seen_at' => now(),
            'last_seen_at' => now(),
        ]);
    }

    /**
     * @param  array<string,mixed>  $context
     * @return array<string,mixed>
     */
    private function finding(string $check, string $severity, string $title, string $detail, array $context): array
    {
        return [
            'fingerprint' => hash('sha256', $check.'|'.json_encode($context)),
            'check_name' => $check,
            'severity' => $severity,
            'title' => $title,
            'detail' => $detail,
            'context' => $context,
        ];
    }

    /**
     * @param  list<IntegrityFinding>  $findings
     */
    private function alertCritical(array $findings): void
    {
        foreach ($findings as $finding) {
            if ($finding->severity !== 'critical') {
                continue;
            }

            $key = 'integrity-alerted:'.$finding->fingerprint;
            if (Cache::has($key)) {
                continue;
            }
            Cache::put($key, true, now()->addMinutes((int) config('cvo.backup.alert_throttle_minutes', 360)));

            foreach (User::query()->where('role', 'admin')->get() as $admin) {
                try {
                    UserNotification::firstOrCreate(
                        ['dedupe_key' => 'integrity:'.$finding->fingerprint.':'.$admin->id],
                        [
                            'user_id' => $admin->id,
                            'type' => 'integrity-finding',
                            'category' => UserNotification::CATEGORY_SECURITY,
                            'priority' => UserNotification::PRIORITY_CRITICAL,
                            'title' => 'Integrity alert: '.$finding->title,
                            'message' => 'Open Backup & Recovery → System health. The issue was detected outside the normal application flow.',
                            'link' => '/dashboard/admin/backups?tab=health',
                        ],
                    );
                } catch (Throwable) {
                    // An alert must never take down the integrity scan.
                }
            }

            try {
                Mail::to(User::query()->where('role', 'admin')->pluck('email')->all())
                    ->send(new IntegrityAlertMail($finding));
            } catch (Throwable) {
                // Mail can be misconfigured; the in-app finding still exists.
            }
        }
    }
}
