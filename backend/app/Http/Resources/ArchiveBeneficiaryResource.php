<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One archived household row / detail payload.
 *
 * Deliberately narrow: no RSBSA number, ear tag, coordinates or contact data
 * leave the Archive list. The administrator needs to identify the household
 * and decide whether to restore or erase it; the detail counts are the
 * substance, not another copy of the personal record.
 *
 * `counts` is everything still held for the household (what a purge erases).
 * `restore_counts` is the subset sharing the same deletion batch (what a
 * restore would bring back). They differ only when a child record had been
 * deleted separately BEFORE the household.
 */
class ArchiveBeneficiaryResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $retention = max(0, (int) config('cvo.archive_retention_days', 90));
        $days = $this->deleted_at
            ? max(0, (int) floor($this->deleted_at->diffInDays(now())))
            : null;

        $counts = $this->cluster_counts ?? [];
        $restore = $this->restore_counts ?? [];

        return [
            'id' => $this->id,
            'name' => $this->name_of_farmer,
            'barangay' => $this->address,
            'animal_type' => $this->typeName(),
            'deleted_at' => $this->deleted_at?->toIso8601String(),
            'deleted_by' => $this->deletedBy?->name
                ?? ($this->deleted_by ? "User #{$this->deleted_by}" : 'System'),
            'deletion_batch' => $this->deletion_batch,
            'days_in_archive' => $days,
            'purges_in_days' => $retention > 0 && $days !== null
                ? max(0, $retention - $days)
                : null,
            'counts' => $counts,
            'restore_counts' => $restore,
            'total_records' => (int) ($counts['total'] ?? 0),
            'restore_total' => (int) ($restore['total'] ?? 0),
            // Notifications were hard deleted at archive time (their unique
            // dedupe key makes a soft delete unsafe). Nothing can bring them
            // back, and the UI must say so.
            'notifications_lost' => true,
        ];
    }
}
