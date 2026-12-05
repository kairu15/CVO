<?php

namespace App\Http\Requests;

use App\Services\SearchHistoryService;
use Illuminate\Foundation\Http\FormRequest;

/**
 * POST /api/v1/search-history — record one submitted search.
 *
 * Only the owner's history is touched (the controller acts on the
 * authenticated account), and the term is sanitized before validation so
 * markup and control characters never reach storage.
 */
class StoreSearchHistoryRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    protected function prepareForValidation(): void
    {
        if ($this->has('context') && is_string($this->input('context'))) {
            $this->merge(['context' => strtolower(trim($this->input('context')))]);
        }

        if ($this->has('term') && is_string($this->input('term'))) {
            $this->merge(['term' => SearchHistoryService::cleanTerm($this->input('term'))]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'context' => [
                'required',
                'string',
                'max:'.SearchHistoryService::MAX_CONTEXT_LENGTH,
                'regex:/^[a-z0-9][a-z0-9._-]*$/',
            ],
            'term' => [
                'required',
                'string',
                'max:'.SearchHistoryService::MAX_TERM_LENGTH,
                // A blank or whitespace-only submission is not a search and
                // must not create an empty entry.
                function (string $attribute, mixed $value, \Closure $fail): void {
                    if (SearchHistoryService::cleanTerm((string) $value) === '') {
                        $fail('Enter a search term before it can be saved.');
                    }
                },
            ],
        ];
    }
}
