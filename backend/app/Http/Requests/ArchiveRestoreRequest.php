<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * POST /api/v1/archive/beneficiaries/restore — bulk restore, one transaction
 * per household so one collision does not roll back the others.
 */
class ArchiveRestoreRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->can('archiveRestore', \App\Models\Beneficiary::class) ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'ids' => ['required', 'array', 'min:1', 'max:500'],
            'ids.*' => ['integer', 'distinct'],
        ];
    }
}
