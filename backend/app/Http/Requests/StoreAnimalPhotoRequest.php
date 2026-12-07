<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * POST /api/v1/animals/{animal}/photo — set or replace the animal photograph.
 *
 * The image rules are the security boundary, not a UI hint:
 *  - `image` sniffs the REAL content type through finfo (a renamed script or
 *    SVG is rejected, not merely filtered);
 *  - `mimes:` enforces the JPG/PNG/WebP allow-list;
 *  - `max:` caps the bytes;
 *  - `dimensions:` caps the pixel edges so a tiny file cannot expand into a
 *    decompression bomb when GD decodes it.
 */
class StoreAnimalPhotoRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->hasPermission('manage_dispersal') ?? false;
    }

    /** Authorization failures answer 403, not 422. */
    protected function failedAuthorization(): never
    {
        abort(403, 'You are not allowed to change animal photographs.');
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $maxKb = (int) config('security.uploads.animal_photo_max_kb', 5120);
        $maxEdge = (int) config('security.uploads.animal_photo_max_edge', 4500);
        $minEdge = (int) config('security.uploads.animal_photo_min_edge', 100);

        return [
            'image' => [
                'required',
                'image',
                'mimes:jpg,jpeg,png,webp',
                'max:'.$maxKb,
                "dimensions:min_width={$minEdge},min_height={$minEdge},max_width={$maxEdge},max_height={$maxEdge}",
            ],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'image.required' => 'Choose a photograph to upload.',
            'image.image' => 'The file must be a JPG, PNG or WebP image.',
            'image.mimes' => 'The photograph must be a JPG, PNG or WebP image.',
            'image.max' => 'The photograph is too large. Choose an image under 5 MB.',
            'image.dimensions' => 'The photograph must be between 100 and 4500 pixels on each side.',
            'image.uploaded' => 'The photograph could not be uploaded. It may be larger than the server allows.',
        ];
    }
}
