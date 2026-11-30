<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * Archive metadata for a deleted household cluster.
 *
 * `deletion_batch` is the exact identity of one delete: the household and
 * every row removed WITH it share one UUID. Restore reads that UUID and
 * nothing else, so a monitoring record the administrator had deleted a week
 * earlier (its own batch, or null) is never dragged back with the household.
 *
 * `deleted_by` records the acting administrator for the list's "deleted by"
 * column. It is null for rows deleted before this migration and for the
 * scheduled retention purge (which is a system action).
 *
 * Tables in the cluster:
 *   beneficiaries, monitoring_records, health_records, case_notes,
 *   field_visits, field_visit_photos, technician_assignments,
 *   dispersal_events, vaccinations, field_visit_plans,
 *   vaccination_schedule_overrides
 * plus `animals` whose current_owner_id is the deleted household. Animals are
 * soft-deleted with the household so the map/analytics stop counting them;
 * ownership history is left untouched (restore brings the animals back).
 *
 * Plans and schedule overrides previously had no `deleted_at` — deleteBeneficiary()
 * HARD-deleted them, so there was nothing to restore. They are soft-deletable
 * from this migration on.
 *
 * BACKFILL: rows that were already soft-deleted before this migration have no
 * batch. They are treated as one household plus the children whose `deleted_at`
 * matches the household's timestamp to the second (the transaction in the old
 * delete wrote them together), and get a fresh UUID. A child deleted
 * separately at a different moment stays unbatched and will not be restored.
 * Notifications are deliberately absent: they were erased and cannot return.
 */
return new class extends Migration
{
    /** Tables that carry beneficiary_id and are soft-deleted as one cluster. */
    private const BENEFICIARY_CHILD_TABLES = [
        'monitoring_records',
        'health_records',
        'case_notes',
        'field_visits',
        'technician_assignments',
        'vaccinations',
        'field_visit_plans',
        'vaccination_schedule_overrides',
    ];

    /** Tables that soft-delete with a household. */
    private const CLUSTER_TABLES = [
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

    public function up(): void
    {
        foreach (self::CLUSTER_TABLES as $table) {
            Schema::table($table, function (Blueprint $blueprint): void {
                $blueprint->uuid('deletion_batch')->nullable()->index();
                $blueprint->foreignId('deleted_by')
                    ->nullable()
                    ->constrained('users')
                    ->nullOnDelete();
            });
        }

        // The archive list, retention scan and purge all filter deleted_at.
        Schema::table('beneficiaries', function (Blueprint $blueprint): void {
            $blueprint->index('deleted_at');
        });

        // These two were hard-deleted before this migration.
        Schema::table('field_visit_plans', function (Blueprint $blueprint): void {
            $blueprint->softDeletes();
        });

        Schema::table('vaccination_schedule_overrides', function (Blueprint $blueprint): void {
            $blueprint->softDeletes();
        });

        $this->backfillExistingArchives();
    }

    public function down(): void
    {
        Schema::table('vaccination_schedule_overrides', function (Blueprint $blueprint): void {
            $blueprint->dropSoftDeletes();
        });

        Schema::table('field_visit_plans', function (Blueprint $blueprint): void {
            $blueprint->dropSoftDeletes();
        });

        Schema::table('beneficiaries', function (Blueprint $blueprint): void {
            $blueprint->dropIndex(['deleted_at']);
        });

        foreach (self::CLUSTER_TABLES as $table) {
            Schema::table($table, function (Blueprint $blueprint): void {
                $blueprint->dropConstrainedForeignId('deleted_by');
                $blueprint->dropColumn('deletion_batch');
            });
        }
    }

    /**
     * Give pre-migration archives a batch, without guessing beyond the
     * transaction boundary recorded by `deleted_at`.
     */
    private function backfillExistingArchives(): void
    {
        $households = DB::table('beneficiaries')
            ->whereNotNull('deleted_at')
            ->whereNull('deletion_batch')
            ->orderBy('id')
            ->get(['id', 'deleted_at']);

        foreach ($households as $household) {
            $batch = (string) Str::uuid();

            DB::table('beneficiaries')
                ->where('id', $household->id)
                ->update(['deletion_batch' => $batch]);

            foreach (self::BENEFICIARY_CHILD_TABLES as $table) {
                DB::table($table)
                    ->where('beneficiary_id', $household->id)
                    ->whereNotNull('deleted_at')
                    ->where('deleted_at', $household->deleted_at)
                    ->whereNull('deletion_batch')
                    ->update(['deletion_batch' => $batch]);
            }

            // Photos hang off a field visit, not the household.
            $visitIds = DB::table('field_visits')
                ->where('beneficiary_id', $household->id)
                ->where('deletion_batch', $batch)
                ->pluck('id');

            if ($visitIds->isNotEmpty()) {
                DB::table('field_visit_photos')
                    ->whereIn('field_visit_id', $visitIds)
                    ->whereNotNull('deleted_at')
                    ->where('deleted_at', $household->deleted_at)
                    ->update(['deletion_batch' => $batch]);
            }

            // A dispersal can reference the household as recipient, parent or
            // the inline-registered recipient.
            DB::table('dispersal_events')
                ->where(function ($query) use ($household): void {
                    $query->where('beneficiary_id', $household->id)
                        ->orWhere('parent_beneficiary_id', $household->id)
                        ->orWhere('new_beneficiary_id', $household->id);
                })
                ->whereNotNull('deleted_at')
                ->where('deleted_at', $household->deleted_at)
                ->whereNull('deletion_batch')
                ->update(['deletion_batch' => $batch]);

            // Animals STILL owned by the archived household were left live by
            // the old delete; they are archived now, or the map would keep
            // showing a deleted owner. Animals that moved on keep their live
            // row and their history.
            DB::table('animals')
                ->where('current_owner_id', $household->id)
                ->whereNull('deleted_at')
                ->update([
                    'deleted_at' => $household->deleted_at,
                    'deletion_batch' => $batch,
                ]);

            DB::table('animals')
                ->where('current_owner_id', $household->id)
                ->where('deleted_at', $household->deleted_at)
                ->whereNull('deletion_batch')
                ->update(['deletion_batch' => $batch]);
        }
    }
};
