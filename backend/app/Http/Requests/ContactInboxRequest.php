<?php

namespace App\Http\Requests;

use App\Services\ContactInboxService;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class ContactInboxRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->hasPermission('manage_contact_messages') === true;
    }

    public function rules(): array
    {
        return [
            'status' => ['sometimes', 'string', Rule::in(ContactInboxService::FILTERS)],
            'search' => ['sometimes', 'nullable', 'string', 'max:200'],
            'from' => ['sometimes', 'nullable', 'date'],
            'to' => ['sometimes', 'nullable', 'date', 'after_or_equal:from'],
            'delivery' => ['sometimes', 'nullable', 'string', Rule::in(['failed'])],
            'per_page' => ['sometimes', 'integer', 'min:1', 'max:50'],
            'page' => ['sometimes', 'integer', 'min:1'],
        ];
    }
}
