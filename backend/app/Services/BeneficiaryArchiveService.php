<?php

namespace App\Services;

use App\Models\Beneficiary;
use App\Models\User;
use App\Support\Barangays;
use App\Support\Pagination;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * The household Archive (recycle bin): list, restore and permanent delete.
 *
 * THE CLUSTER (one row for the household and everything removed with it):
 *
 *   beneficiaries                 soft deleted
 *   monitoring_records            soft deleted
 *   health_records                soft deleted
 *   case_notes                    soft deleted
 *   field_visits                  soft deleted
 *   field_visit_photos            soft deleted (the image file stays on the
 *                                 secure disk until a purge)
 *   technician_assignments        soft deleted
 *   dispersal_events              soft deleted when the household is
 *                                 recipient, parent or inline recipient
 *   vaccinations                  soft deleted
 *   field_visit_plans             soft deleted (this feature made it soft)
 *   vaccination_schedule_overrides soft deleted (this feature made it soft)
 *   animals                       soft deleted when current_owner_id is the
 *                                 household; ownership history is untouched
 *   case_note_updates             never soft-deleted; erased only on purge
 *   user_notifications            HARD-deleted at archive time; they cannot
 *                                 be restored (the UI says so)
 *
 * DELETE: one `deletion_batch` UUID is written to the household and every row
 * soft-deleted in that transaction, together with deleted_by. An older,
 * separately deleted child keeps its own batch and is not restored.
 *
 * ANIMALS: the household's currently owned animals are soft-deleted so the
 * dispersal map, analytics and flight path stop counting them. Animals that
 * already moved to another household are NOT touched, and no ownership event
 * is rewritten or voided — their history stays. Restore brings back exactly
 * the animals soft-deleted with the batch.
 *
 * PURGE: only a row already in the Archive can be erased. Children are hard
 * deleted regardless of batch (the household is gone), current-owned animals
 * are hard deleted (their ownership chain cascades), events that mention the
 * household on animals that moved on are DETACHED (from/to set null) rather
 * than deleted, so the other households' chain survives. Stored files are
 * deleted after the database transaction commits.
 *
 * NOTIFICATIONS: erased at archive time because their dedupe_key is unique;
 * no restore can bring them back. This is stated in the UI and detail payload.
 */
class BeneficiaryArchiveService
{
    /** Direct beneficiary_id tables that carry the cluster's soft deletes. */
    private const DIRECT_TABLES = [
        'monitoring_records',
        'health_records',
        'case_notes',
        'field_visits',
        'technician_assignments',
        'vaccinations',
        'field_visit_plans',
        'vaccination_schedule_overrides',
    ];

    /** Batch tables cleared on restore (includes photos/animals + root). */
    private const BATCH_TABLES = [
        'beneficiaries',
        'monitoring_records',
        'health_records',
        'case_notes',
        'field_visits',
        'field_visit_photos',
        'technician_assignments',
        'dispersal_events',
        'vaccinations',
        'field_visit_plans',
        'vaccination_schedule_overrides',
        'animals',
    ];

    public function __construct(private readonly AuditLogger $audit) {}

    /**
     * One page of archived households. Filters run in SQL; counts are loaded
     * with a handful of grouped queries (not one query per row).
     */
    public function paginate(array $filters = []): LengthAwarePaginator
    {
        $search = trim((string) ($filters['search'] ?? ''));
        $barangay = trim((string) ($filters['barangay'] ?? ''));
        $sort = ($filters['sort'] ?? 'newest') === 'oldest' ? 'oldest' : 'newest';

        $page = Beneficiary::onlyTrashed()
            ->with('deletedBy')
            ->when($search !== '', fn (Builder $query) => $query->where(
                fn (Builder $group) => $group
                    ->whereLike('name_of_farmer', "%{$search}%")
                    ->orWhereLike('rsbsa_number', "%{$search}%")
                    ->orWhereLike('address', "%{$search}%")
                    ->orWhereLike('animal_type', "%{$search}%"),
            ))
            ->when($barangay !== '', fn (Builder $query) => $query
                ->where('address', Barangays::normalize($barangay)))
            ->when(($filters['deleted_from'] ?? null) !== null, fn (Builder $query) => $query
                ->whereDate('deleted_at', '>=', $filters['deleted_from']))
            ->when(($filters['deleted_to'] ?? null) !== null, fn (Builder $query) => $query
                ->whereDate('deleted_at', '<=', $filters['deleted_to']))
            ->orderBy('deleted_at', $sort === 'oldest' ? 'asc' : 'desc')
            ->orderBy('id', $sort === 'oldest' ? 'asc' : 'desc')
            ->paginate(Pagination::perPage($filters['per_page'] ?? null))
            ->withQueryString();

        $counts = $this->clusterCounts($page->pluck('id')->all());

        $page->getCollection()->each(function (Beneficiary $beneficiary) use ($counts): void {
            $beneficiary->setAttribute('cluster_counts', $counts[$beneficiary->id] ?? $this->emptyCounts());
            $beneficiary->setAttribute('restore_counts', $this->emptyCounts());
        });

        // Restore-specific counts (same batch only) for the page rows.
        $batches = $page->getCollection()
            ->mapWithKeys(fn (Beneficiary $beneficiary) => [$beneficiary->deletion_batch => $beneficiary->id]);

        if ($batches->isNotEmpty()) {
            $restoreCounts = $this->countsByBatch($batches->keys()->filter()->all());
            $page->getCollection()->each(function (Beneficiary $beneficiary) use ($restoreCounts): void {
                $beneficiary->setAttribute(
                    'restore_counts',
                    $restoreCounts[$beneficiary->deletion_batch] ?? $this->emptyCounts(),
                );
            });
        }

        return $page;
    }

    /**
     * One archived household with all count shapes the detail drawer needs.
     *
     * @throws \Illuminate\Database\Eloquent\ModelNotFoundException
     */
    public function find(int $id): Beneficiary
    {
        $beneficiary = Beneficiary::onlyTrashed()->with('deletedBy')->findOrFail($id);
        $counts = $this->clusterCounts([$id])[$id] ?? $this->emptyCounts();

        $beneficiary->setAttribute('cluster_counts', $counts);
        $beneficiary->setAttribute(
            'restore_counts',
            $beneficiary->deletion_batch
                ? ($this->countsByBatch([$beneficiary->deletion_batch])[$beneficiary->deletion_batch] ?? $this->emptyCounts())
                : $this->emptyCounts(),
        );

        return $beneficiary;
    }

    /**
     * Restore each household's own batch, one transaction per household.
     *
     * @param  list<int>  $ids
     * @return array{done: int, failed: list<array{id: int, reason: string}>}
     */
    public function restore(User $actor, array $ids): array
    {
        $done = 0;
        $failed = [];

        foreach ($this->uniqueIds($ids) as $id) {
            try {
                DB::transaction(function () use ($actor, $id, &$done): void {
                    $beneficiary = Beneficiary::onlyTrashed()->lockForUpdate()->find($id);

                    if (! $beneficiary) {
                        throw new RuntimeException('This household is not in the Archive.');
                    }

                    if (! $beneficiary->deletion_batch) {
                        throw new RuntimeException('This archived household has no deletion batch to restore.');
                    }

                    $this->refuseOnCollision($beneficiary);

                    $counts = $this->countsByBatch([$beneficiary->deletion_batch])[$beneficiary->deletion_batch]
                        ?? $this->emptyCounts();

                    $now = now();

                    foreach (self::BATCH_TABLES as $table) {
                        DB::table($table)
                            ->where('deletion_batch', $beneficiary->deletion_batch)
                            ->whereNotNull('deleted_at')
                            ->update([
                                'deleted_at' => null,
                                'deletion_batch' => null,
                                'deleted_by' => null,
                                'updated_at' => $now,
                            ]);
                    }

                    $this->audit->log($actor, 'beneficiary_restored', $beneficiary, [
                        'beneficiary_id' => $beneficiary->id,
                        'name' => $beneficiary->name_of_farmer,
                        'deletion_batch' => $beneficiary->deletion_batch,
                        'counts' => $counts,
                    ]);

                    $done++;
                });
            } catch (Throwable $exception) {
                $failed[] = ['id' => $id, 'reason' => $exception->getMessage()];
            }
        }

        return ['done' => $done, 'failed' => $failed];
    }

    /**
     * Permanently erase each archived household, one transaction per row.
     * Files are removed only after that row's transaction commits.
     *
     * @param  list<int>  $ids
     * @return array{done: int, failed: list<array{id: int, reason: string}>}
     */
    public function purge(User $actor, array $ids): array
    {
        return $this->purgeMany($actor, $ids, 'manual');
    }

    /**
     * Scheduled retention purge. Days 0 means the feature is disabled.
     *
     * @return array{days: int, dry_run: bool, candidates: int, done: int, failed: list<array{id: int, reason: string}>}
     */
    public function purgeExpired(int $days, bool $dryRun = false): array
    {
        if ($days <= 0) {
            return ['days' => 0, 'dry_run' => $dryRun, 'candidates' => 0, 'done' => 0, 'failed' => []];
        }

        $ids = Beneficiary::onlyTrashed()
            ->where('deleted_at', '<=', now()->subDays($days))
            ->orderBy('deleted_at')
            ->pluck('id')
            ->all();

        if ($dryRun) {
            return [
                'days' => $days,
                'dry_run' => true,
                'candidates' => count($ids),
                'done' => 0,
                'failed' => [],
            ];
        }

        $result = $this->purgeMany(null, $ids, 'scheduled', $days);
        $result['days'] = $days;
        $result['dry_run'] = false;
        $result['candidates'] = count($ids);

        $this->audit->log(null, 'archive_purge_expired', null, [
            'retention_days' => $days,
            'candidates' => count($ids),
            'purged' => $result['done'],
            'failed' => count($result['failed']),
        ]);

        return $result;
    }

    /** Config default (0 disables automatic retention). */
    public function retentionDays(): int
    {
        return max(0, (int) config('cvo.archive_retention_days', 90));
    }

    /**
     * @param  list<int>  $ids
     * @return array{done: int, failed: list<array{id: int, reason: string}>}
     */
    private function purgeMany(?User $actor, array $ids, string $source, ?int $days = null): array
    {
        $done = 0;
        $failed = [];

        foreach ($this->uniqueIds($ids) as $id) {
            try {
                $this->purgeOne($actor, $id, $source, $days);
                $done++;
            } catch (Throwable $exception) {
                $failed[] = ['id' => $id, 'reason' => $exception->getMessage()];
            }
        }

        return ['done' => $done, 'failed' => $failed];
    }

    private function purgeOne(?User $actor, int $id, string $source, ?int $days): void
    {
        $beneficiary = Beneficiary::onlyTrashed()->lockForUpdate()->find($id);

        if (! $beneficiary) {
            throw new RuntimeException('This household is not in the Archive.');
        }

        $counts = $this->clusterCounts([$id])[$id] ?? $this->emptyCounts();
        $files = $this->filePathsFor($id);
        $batch = $beneficiary->deletion_batch;
        $name = $beneficiary->name_of_farmer;

        DB::transaction(function () use ($actor, $beneficiary, $id, $counts, $files, $batch, $name, $source, $days): void {
            $visitIds = DB::table('field_visits')->where('beneficiary_id', $id)->pluck('id');
            $caseNoteIds = DB::table('case_notes')->where('beneficiary_id', $id)->pluck('id');

            if ($caseNoteIds->isNotEmpty()) {
                DB::table('case_note_updates')->whereIn('case_note_id', $caseNoteIds)->delete();
            }

            if ($visitIds->isNotEmpty()) {
                DB::table('field_visit_photos')->whereIn('field_visit_id', $visitIds)->delete();
            }

            // Children first, then the household. Force (hard) deletes; the
            // rows may carry SoftDeletes, so DB queries are deliberate.
            foreach ([
                'field_visit_plans',
                'field_visits',
                'health_records',
                'vaccinations',
                'vaccination_schedule_overrides',
                'case_notes',
                'monitoring_records',
                'technician_assignments',
            ] as $table) {
                DB::table($table)->where('beneficiary_id', $id)->delete();
            }

            DB::table('dispersal_events')
                ->where(function ($query) use ($id): void {
                    $query->where('beneficiary_id', $id)
                        ->orWhere('parent_beneficiary_id', $id)
                        ->orWhere('new_beneficiary_id', $id);
                })
                ->delete();

            // The animals kept by this household disappear with it; deleting
            // an animal cascades its ownership events (FK).
            DB::table('animals')->where('current_owner_id', $id)->delete();

            // Animals that moved on keep their history. Detach this household
            // from the remaining events instead of deleting the chain legs.
            DB::table('animal_ownership_events')
                ->where('from_beneficiary_id', $id)
                ->update(['from_beneficiary_id' => null]);
            DB::table('animal_ownership_events')
                ->where('to_beneficiary_id', $id)
                ->update(['to_beneficiary_id' => null]);

            DB::table('animals')->where('legacy_beneficiary_id', $id)->update(['legacy_beneficiary_id' => null]);

            DB::table('beneficiaries')->where('id', $id)->delete();

            $this->audit->log($actor, 'beneficiary_purged', $beneficiary, [
                'beneficiary_id' => $id,
                'name' => $name,
                'deletion_batch' => $batch,
                'counts' => $counts,
                'files_deleted' => count($files),
                'source' => $source,
                ...($days !== null ? ['retention_days' => $days] : []),
            ]);
        });

        foreach ($files as $path) {
            try {
                Storage::disk('secure')->delete($path);
                app(\App\Services\Backup\FileLedger::class)->forget('secure', $path);
            } catch (Throwable $exception) {
                Log::warning('archive.file_delete_failed', ['path' => $path, 'error' => $exception->getMessage()]);
            }
        }
    }

    /**
     * Refuse a restore that would collide with a live household or animal.
     * Only the fields that are meant to be unique in practice are checked:
     * RSBSA number, the household ear tag, and a batch animal's ear tag.
     */
    private function refuseOnCollision(Beneficiary $beneficiary): void
    {
        if ($beneficiary->rsbsa_number) {
            $collision = Beneficiary::query()
                ->whereNull('deleted_at')
                ->where('rsbsa_number', $beneficiary->rsbsa_number)
                ->exists();

            if ($collision) {
                throw new RuntimeException('This household cannot be restored: its RSBSA number is now used by another household.');
            }
        }

        if ($beneficiary->ear_tag_number) {
            $collision = Beneficiary::query()
                ->whereNull('deleted_at')
                ->where('ear_tag_number', $beneficiary->ear_tag_number)
                ->exists();

            if ($collision) {
                throw new RuntimeException('This household cannot be restored: its ear tag number is now used by another household.');
            }
        }

        $tags = DB::table('animals')
            ->where('current_owner_id', $beneficiary->id)
            ->whereNotNull('ear_tag_number')
            ->pluck('ear_tag_number');

        if ($tags->isNotEmpty() && DB::table('animals')
            ->whereNull('deleted_at')
            ->whereIn('ear_tag_number', $tags)
            ->exists()) {
            throw new RuntimeException('This household cannot be restored: one of its animals\' ear tags is now used by a live animal.');
        }
    }

    /**
     * All soft-deleted rows belonging to a household (index/purge shape).
     *
     * @param  list<int>  $ids
     * @return array<int, array<string, int>>
     */
    private function clusterCounts(array $ids): array
    {
        if ($ids === []) {
            return [];
        }

        $counts = array_fill_keys($ids, $this->emptyCounts());

        foreach (self::DIRECT_TABLES as $table) {
            $rows = DB::table($table)
                ->whereIn('beneficiary_id', $ids)
                ->whereNotNull('deleted_at')
                ->groupBy('beneficiary_id')
                ->selectRaw('beneficiary_id, count(*) as aggregate')
                ->get();

            foreach ($rows as $row) {
                $counts[(int) $row->beneficiary_id][$table] = (int) $row->aggregate;
            }
        }

        $photoRows = DB::table('field_visit_photos as p')
            ->join('field_visits as v', 'v.id', '=', 'p.field_visit_id')
            ->whereIn('v.beneficiary_id', $ids)
            ->whereNotNull('p.deleted_at')
            ->groupBy('v.beneficiary_id')
            ->selectRaw('v.beneficiary_id, count(*) as aggregate')
            ->get();

        foreach ($photoRows as $row) {
            $counts[(int) $row->beneficiary_id]['field_visit_photos'] = (int) $row->aggregate;
        }

        $events = DB::table('dispersal_events')
            ->whereNotNull('deleted_at')
            ->where(function ($query) use ($ids): void {
                $query->whereIn('beneficiary_id', $ids)
                    ->orWhereIn('parent_beneficiary_id', $ids)
                    ->orWhereIn('new_beneficiary_id', $ids);
            })
            ->get(['beneficiary_id', 'parent_beneficiary_id', 'new_beneficiary_id']);

        foreach ($events as $event) {
            foreach (array_unique(array_filter([
                (int) $event->beneficiary_id,
                (int) $event->parent_beneficiary_id,
                (int) $event->new_beneficiary_id,
            ])) as $beneficiaryId) {
                if (isset($counts[$beneficiaryId])) {
                    $counts[$beneficiaryId]['dispersal_events']++;
                }
            }
        }

        $animals = DB::table('animals')
            ->whereIn('current_owner_id', $ids)
            ->whereNotNull('deleted_at')
            ->groupBy('current_owner_id')
            ->selectRaw('current_owner_id, count(*) as aggregate')
            ->get();

        foreach ($animals as $row) {
            $counts[(int) $row->current_owner_id]['animals'] = (int) $row->aggregate;
        }

        foreach ($counts as $id => $values) {
            $counts[$id]['total'] = array_sum($values);
        }

        return $counts;
    }

    /**
     * Rows that a restore would actually bring back (same batch only).
     *
     * @param  list<string>  $batches
     * @return array<string, array<string, int>>
     */
    private function countsByBatch(array $batches): array
    {
        if ($batches === []) {
            return [];
        }

        $counts = array_fill_keys($batches, $this->emptyCounts());

        foreach (self::DIRECT_TABLES as $table) {
            $rows = DB::table($table)
                ->whereIn('deletion_batch', $batches)
                ->whereNotNull('deleted_at')
                ->groupBy('deletion_batch')
                ->selectRaw('deletion_batch, count(*) as aggregate')
                ->get();

            foreach ($rows as $row) {
                $counts[$row->deletion_batch][$table] = (int) $row->aggregate;
            }
        }

        $photoRows = DB::table('field_visit_photos as p')
            ->join('field_visits as v', 'v.id', '=', 'p.field_visit_id')
            ->whereIn('p.deletion_batch', $batches)
            ->whereNotNull('p.deleted_at')
            ->groupBy('p.deletion_batch')
            ->selectRaw('p.deletion_batch, count(*) as aggregate')
            ->get();

        foreach ($photoRows as $row) {
            $counts[$row->deletion_batch]['field_visit_photos'] = (int) $row->aggregate;
        }

        $events = DB::table('dispersal_events')
            ->whereIn('deletion_batch', $batches)
            ->whereNotNull('deleted_at')
            ->groupBy('deletion_batch')
            ->selectRaw('deletion_batch, count(*) as aggregate')
            ->get();

        foreach ($events as $row) {
            $counts[$row->deletion_batch]['dispersal_events'] = (int) $row->aggregate;
        }

        $animalRows = DB::table('animals')
            ->whereIn('deletion_batch', $batches)
            ->whereNotNull('deleted_at')
            ->groupBy('deletion_batch')
            ->selectRaw('deletion_batch, count(*) as aggregate')
            ->get();

        foreach ($animalRows as $row) {
            $counts[$row->deletion_batch]['animals'] = (int) $row->aggregate;
        }

        foreach ($counts as $batch => $values) {
            $counts[$batch]['total'] = array_sum($values);
        }

        return $counts;
    }

    /**
     * Every stored file belonging to the household. All cluster uploads use
     * the private `secure` disk (field photos included — see FieldVisitController).
     *
     * @return list<string>
     */
    private function filePathsFor(int $id): array
    {
        $paths = collect();

        $paths = $paths
            ->merge(
                DB::table('field_visit_photos as p')
                    ->join('field_visits as v', 'v.id', '=', 'p.field_visit_id')
                    ->where('v.beneficiary_id', $id)
                    ->whereNotNull('p.image_path')
                    ->pluck('p.image_path'),
            )
            ->merge(DB::table('health_records')->where('beneficiary_id', $id)->whereNotNull('photo_path')->pluck('photo_path'))
            ->merge(DB::table('vaccinations')->where('beneficiary_id', $id)->whereNotNull('photo_path')->pluck('photo_path'))
            ->merge(DB::table('case_notes')->where('beneficiary_id', $id)->whereNotNull('photo_path')->pluck('photo_path'))
            ->merge(DB::table('monitoring_records')->where('beneficiary_id', $id)->whereNotNull('farmer_signature_path')->pluck('farmer_signature_path'))
            ->merge(
                DB::table('dispersal_events')
                    ->where(function ($query) use ($id): void {
                        $query->where('beneficiary_id', $id)
                            ->orWhere('parent_beneficiary_id', $id)
                            ->orWhere('new_beneficiary_id', $id);
                    })
                    ->whereNotNull('signature_path')
                    ->pluck('signature_path'),
            );

        return $paths->filter()->unique()->values()->all();
    }

    /** @return array<string, int> */
    private function emptyCounts(): array
    {
        return [
            'monitoring_records' => 0,
            'health_records' => 0,
            'case_notes' => 0,
            'field_visits' => 0,
            'field_visit_photos' => 0,
            'technician_assignments' => 0,
            'dispersal_events' => 0,
            'vaccinations' => 0,
            'field_visit_plans' => 0,
            'vaccination_schedule_overrides' => 0,
            'animals' => 0,
            'total' => 0,
        ];
    }

    /**
     * @param  list<int>  $ids
     * @return list<int>
     */
    private function uniqueIds(array $ids): array
    {
        return collect($ids)
            ->map(static fn ($id) => (int) $id)
            ->filter(static fn (int $id) => $id > 0)
            ->unique()
            ->values()
            ->all();
    }
}
