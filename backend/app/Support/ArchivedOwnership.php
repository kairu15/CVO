<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;

/**
 * One rule for ownership analytics: an archived household is invisible, and
 * so are its archived animals.
 *
 * Why it is needed: `animal_ownership_events` is append-only history, so a
 * household move does not delete or edit an event. Before this feature,
 * soft-deleting a beneficiary left its animals live, and historical handovers
 * still named the deleted household. The Archive hides the household from
 * lists (Eloquent's scope), but the map/analytics/public views read events
 * directly. Every one of those bases applies this constraint:
 *
 *   - the animal must still be live (`animals.deleted_at IS NULL`); animals
 *     kept by an archived household are soft-deleted with it.
 *   - a non-null from/to beneficiary must still be live. A null side is CVO
 *     (the source of an initial dispersal or the destination of a return),
 *     which remains valid.
 *
 * The rule deliberately hides the WHOLE event while either household is
 * archived, rather than only blanking a name: a move into or out of a deleted
 * household must not be counted as programme activity. Restoring the household
 * makes the same rows visible again.
 *
 * Use the `$alias` argument for raw query-builder bases (`e` in the services).
 * Eloquent bases get this automatically through AnimalOwnershipEvent's global
 * scope.
 */
class ArchivedOwnership
{
    /**
     * Constrain an ownership-event query (Eloquent or query builder).
     *
     * @param  \Illuminate\Database\Eloquent\Builder|\Illuminate\Database\Query\Builder  $query
     * @return \Illuminate\Database\Eloquent\Builder|\Illuminate\Database\Query\Builder
     */
    public static function constrain($query, string $alias = 'animal_ownership_events')
    {
        return $query
            ->whereExists(function ($sub) use ($alias): void {
                $sub->selectRaw('1')
                    ->from('animals as archive_live_animal')
                    ->whereColumn('archive_live_animal.id', "{$alias}.animal_id")
                    ->whereNull('archive_live_animal.deleted_at');
            })
            ->where(function ($side) use ($alias): void {
                $side->whereNull("{$alias}.from_beneficiary_id")
                    ->orWhereExists(function ($sub) use ($alias): void {
                        $sub->selectRaw('1')
                            ->from('beneficiaries as archive_live_from')
                            ->whereColumn('archive_live_from.id', "{$alias}.from_beneficiary_id")
                            ->whereNull('archive_live_from.deleted_at');
                    });
            })
            ->where(function ($side) use ($alias): void {
                $side->whereNull("{$alias}.to_beneficiary_id")
                    ->orWhereExists(function ($sub) use ($alias): void {
                        $sub->selectRaw('1')
                            ->from('beneficiaries as archive_live_to')
                            ->whereColumn('archive_live_to.id', "{$alias}.to_beneficiary_id")
                            ->whereNull('archive_live_to.deleted_at');
                    });
            });
    }

    /**
     * A cheap fingerprint of archive state, for cache keys. Deleting,
     * restoring or purging changes the count or the newest deleted_at, so a
     * cached map/analytics/public answer cannot survive an archive action.
     */
    public static function version(): string
    {
        $households = DB::table('beneficiaries')
            ->whereNotNull('deleted_at')
            ->selectRaw("count(*) as total, coalesce(max(deleted_at), '') as newest")
            ->first();

        $animals = DB::table('animals')
            ->whereNotNull('deleted_at')
            ->selectRaw("count(*) as total, coalesce(max(deleted_at), '') as newest")
            ->first();

        return sprintf(
            'archive:%d:%s:%d:%s',
            (int) ($households->total ?? 0),
            (string) ($households->newest ?? ''),
            (int) ($animals->total ?? 0),
            (string) ($animals->newest ?? ''),
        );
    }
}
