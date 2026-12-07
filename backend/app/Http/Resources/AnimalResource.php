<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class AnimalResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'ear_tag_number' => $this->ear_tag_number,
            'animal_type' => $this->animal_type,
            'animal_type_id' => $this->animal_type_id,
            'classification_id' => $this->classification_id,
            // The resolved master-list names, so a caller never has to know
            // whether the value came from the list or a legacy string.
            'animal_type_name' => $this->typeName(),
            'animal_classification' => $this->animalClassification?->name,
            'sex' => $this->sex,
            'status' => $this->status,
            'parent_animal_id' => $this->parent_animal_id,
            'current_owner_id' => $this->current_owner_id,
            'current_owner' => $this->whenLoaded(
                'currentOwner',
                fn () => new BeneficiaryResource($this->currentOwner),
            ),

            // One managed photograph, if the staff uploaded one. The URL is
            // root-relative and points at an authenticated endpoint — the raw
            // storage path never leaves the server. `thumbnail_url` is the
            // small derivative for cards/map popups; `url` is full-size and
            // should only be requested when the record is opened.
            'has_photo' => $this->hasPhoto(),
            'photo_url' => $this->photoUrl(),
            'photo_thumbnail_url' => $this->photoThumbnailUrl(),
            'photo_width' => $this->photo_width,
            'photo_height' => $this->photo_height,
            'photo_updated_at' => $this->photo_updated_at?->toIso8601String(),

            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
