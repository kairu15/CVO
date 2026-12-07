<?php

namespace App\Http\Resources;

use App\Models\HealthRecord;
use App\Models\Vaccination;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One animal's profile: the identity fields the animal table actually holds,
 * the current holder and barangay, a real recorded GPS fix (or null — never an
 * invented one), and the household's clinical summary when the caller is
 * allowed to see health records.
 *
 * The animal/ownership model is the source of identity; the household's health
 * and vaccination rows are attached to the CURRENT HOLDER, not to the animal,
 * so they are labelled as such in the UI rather than presented as the animal's
 * own history.
 */
class AnimalProfileResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $animal = $this->resource;
        $owner = $animal->currentOwner;
        $barangayName = $owner?->barangay?->name ?? $owner?->address;

        [$latitude, $longitude, $source, $approximate] = $this->location($animal, $owner);

        $latestEvent = $animal->relationLoaded('ownershipEvents')
            ? $animal->ownershipEvents->first()
            : null;

        return [
            ...(new AnimalResource($animal))->toArray($request),

            'species' => $animal->typeName(),
            'breed' => $animal->animalClassification?->name,
            'owner' => $owner === null ? null : [
                'id' => $owner->id,
                'name' => $owner->name_of_farmer,
                'address' => $owner->address,
                'barangay' => $barangayName,
            ],
            'barangay' => $barangayName,

            // A recorded coordinate pair only: the holder's own pin or the
            // latest handover fix. A barangay centre is not a GPS location and
            // is reported as approximate when that was the recorded source.
            'location' => $latitude === null || $longitude === null ? null : [
                'latitude' => $latitude,
                'longitude' => $longitude,
                'source' => $source,
                'approximate' => $approximate,
            ],

            'last_event' => $latestEvent === null ? null : [
                'id' => $latestEvent->id,
                'type' => $latestEvent->event_type,
                'type_label' => $latestEvent->typeLabel(),
                'event_date' => $latestEvent->event_date?->toDateString(),
            ],

            // Household-level clinical context, gated by the existing health
            // capability (vaccinations share that module's screen).
            'health' => $this->healthSummary($request, $owner?->id),
        ];
    }

    /**
     * @return array{0: ?float, 1: ?float, 2: ?string, 3: bool}
     */
    private function location($animal, $owner): array
    {
        if ($this->validPair($owner?->latitude, $owner?->longitude)) {
            $source = $owner->location_source;

            return [
                (float) $owner->latitude,
                (float) $owner->longitude,
                $source,
                $source === 'barangay_centroid',
            ];
        }

        $event = $animal->relationLoaded('ownershipEvents')
            ? $animal->ownershipEvents->first()
            : null;

        if ($event !== null && $this->validPair($event->latitude, $event->longitude)) {
            return [
                (float) $event->latitude,
                (float) $event->longitude,
                $event->location_source,
                $event->location_source === 'barangay_centroid' || (bool) $event->date_is_estimated,
            ];
        }

        return [null, null, null, false];
    }

    private function validPair(mixed $latitude, mixed $longitude): bool
    {
        return is_numeric($latitude)
            && is_numeric($longitude)
            && (float) $latitude >= -90
            && (float) $latitude <= 90
            && (float) $longitude >= -180
            && (float) $longitude <= 180;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function healthSummary(Request $request, ?int $beneficiaryId): ?array
    {
        if ($beneficiaryId === null || ! ($request->user()?->hasPermission('health_records.view') ?? false)) {
            return null;
        }

        $latestRecord = HealthRecord::query()
            ->where('beneficiary_id', $beneficiaryId)
            ->orderByDesc('date_recorded')
            ->orderByDesc('id')
            ->first();

        $latestVaccination = Vaccination::query()
            ->where('beneficiary_id', $beneficiaryId)
            ->orderByDesc('administered_on')
            ->orderByDesc('id')
            ->first();

        return [
            'latest_record' => $latestRecord === null ? null : [
                'date_recorded' => $latestRecord->date_recorded?->toDateString(),
                'diagnosis' => $latestRecord->diagnosis,
                'outcome' => $latestRecord->outcome,
            ],
            'latest_vaccination' => $latestVaccination === null ? null : [
                'vaccine_name' => $latestVaccination->vaccine_name,
                'administered_on' => $latestVaccination->administered_on?->toDateString(),
            ],
        ];
    }
}
