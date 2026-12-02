<?php

namespace App\Http\Requests;

use App\Models\ContactMessage;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateContactMessageStatusRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->hasPermission('manage_contact_messages') === true;
    }

    public function rules(): array
    {
        return [
            'status' => ['required', 'string', Rule::in(ContactMessage::STATUSES)],
        ];
    }
}
