<?php

namespace App\Http\Requests;

use App\Services\EmailConfigurationService;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class EmailSettingsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->hasPermission('manage_settings') === true;
    }

    public function rules(): array
    {
        return [
            'office_email' => [
                'required',
                'email',
                'max:255',
                function (string $attribute, mixed $value, \Closure $fail): void {
                    if (EmailConfigurationService::isPlaceholderEmail((string) $value)) {
                        $fail('Use the real official CVO Gmail address, not an example or sample address.');
                    }
                },
            ],
            'smtp_host' => ['required', 'string', 'max:255'],
            'smtp_port' => ['required', 'integer', 'min:1', 'max:65535'],
            'smtp_encryption' => ['required', 'string', Rule::in(EmailConfigurationService::ENCRYPTIONS)],
            'smtp_username' => [
                'nullable',
                'string',
                'max:255',
                function (string $attribute, mixed $value, \Closure $fail): void {
                    if (! str_contains(mb_strtolower((string) $this->input('smtp_host')), 'gmail.com')) {
                        return;
                    }

                    if (! filter_var($value, FILTER_VALIDATE_EMAIL)) {
                        $fail('Use the full Gmail address as the SMTP username.');
                    } elseif (EmailConfigurationService::isPlaceholderEmail((string) $value)) {
                        $fail('Use the real Gmail account, not a sample or example address.');
                    }
                },
            ],
            'smtp_password' => ['nullable', 'string', 'max:500'],
            'smtp_from_name' => ['nullable', 'string', 'max:150'],
            'smtp_enabled' => ['sometimes', 'boolean'],
            'clear_password' => ['sometimes', 'boolean'],
            'verify' => ['sometimes', 'boolean'],
        ];
    }

    public function messages(): array
    {
        return [
            'office_email.required' => 'Enter the official office email address.',
            'smtp_host.required' => 'Enter the SMTP host, for example smtp.gmail.com.',
            'smtp_port.required' => 'Enter the SMTP port.',
            'smtp_encryption.required' => 'Choose the SMTP encryption mode.',
            'office_email.email' => 'Enter a valid official office Gmail address.',
        ];
    }
}
