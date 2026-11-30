<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * GET /api/v1/archive/beneficiaries.
 *
 * Filters run in SQL; `per_page` is clamped by App\Support\Pagination in the
 * controller/service, exactly like every other list endpoint.
 */
class ArchiveBeneficiaryIndexRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->can('archiveView', \App\Models\Beneficiary::class) ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'search' => ['nullable', 'string', 'max:120'],
            'barangay' => ['nullable', 'string', 'max:120'],
            'deleted_from' => ['nullable', 'date_format:Y-m-d'],
            'deleted_to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:deleted_from'],
            'sort' => ['nullable', 'in:newest,oldest'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1'],
        ];
    }
}
