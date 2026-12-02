<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * A public contact-form submission. No permission gate — this endpoint is
 * deliberately reachable before login; abuse is handled by the route's
 * throttle (5/min per IP), the honeypot, idempotency token, and by never
 * exposing this table publicly.
 */
class StoreContactMessageRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * Trim and strip tags/control characters before validation. React already
     * escapes output, but this is the anonymous write path; the stored copy
     * and the plain-text notification should never carry markup.
     */
    protected function prepareForValidation(): void
    {
        $clean = [];

        foreach (['name', 'email', 'phone', 'subject'] as $field) {
            if (! $this->has($field)) {
                continue;
            }

            $value = $this->input($field);
            $clean[$field] = is_string($value)
                ? trim(strip_tags(str_replace("\0", '', $value)))
                : $value;
        }

        if ($this->has('message') && is_string($this->input('message'))) {
            $message = str_replace(["\r\n", "\r", "\0"], ["\n", "\n", ''], $this->input('message'));
            $clean['message'] = trim(strip_tags($message));
        }

        if ($this->has('email') && is_string($this->input('email'))) {
            $clean['email'] = mb_strtolower(trim($this->input('email')));
        }

        $this->merge($clean);
    }

    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:150'],
            'email' => ['required', 'email', 'max:200'],
            'phone' => ['nullable', 'string', 'max:50'],
            'subject' => ['nullable', 'string', 'max:200'],
            'message' => ['required', 'string', 'max:5000'],

            // The browser-generated idempotency key. A retry after a dropped
            // response reuses it; the unique index resolves it to one row.
            'submission_token' => ['nullable', 'string', 'min:8', 'max:64', 'regex:/^[A-Za-z0-9._:-]+$/'],

            // Honeypot: visually hidden, never focusable. A real visitor never
            // fills it; a naive bot does, and gets a validation error.
            'website' => ['nullable', 'string', 'max:0'],
        ];
    }
}
