<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

/**
 * POST /api/v1/archive/beneficiaries/purge.
 *
 * Permanent delete is deliberately awkward: the caller must send the exact
 * token DELETE, the number of households being erased, and their own current
 * password. The route carries its own throttle budget as well.
 */
class ArchivePurgeRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->can('archivePurge', \App\Models\Beneficiary::class) ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'ids' => ['required', 'array', 'min:1', 'max:500'],
            'ids.*' => ['integer', 'distinct'],
            'confirmation' => ['required', 'string', Rule::in(['DELETE'])],
            'count' => ['required', 'integer', 'min:1'],
            'password' => ['required', 'string', 'current_password:sanctum'],
        ];
    }

    /**
     * The count must describe the selection exactly, so a stale dialog cannot
     * erase a different set than the one the administrator confirmed.
     */
    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator): void {
            $ids = $this->input('ids');
            $count = $this->input('count');

            if (is_array($ids) && is_numeric($count) && (int) $count !== count($ids)) {
                $validator->errors()->add(
                    'count',
                    'The confirmation count does not match the selected households.',
                );
            }
        });
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'confirmation.in' => 'Type DELETE exactly to confirm permanent deletion.',
            'password.current_password' => 'Your password is incorrect.',
            'count.required' => 'Confirm how many households will be erased.',
        ];
    }
}
