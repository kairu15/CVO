<?php

namespace App\Http\Requests;

use App\Services\SearchHistoryService;
use Illuminate\Foundation\Http\FormRequest;

/**
 * DELETE /api/v1/search-history — remove one term, one context's terms, or
 * the whole history.
 *
 * No context clears everything (the account's "clear all"). A term requires
 * a context: a term is only meaningful inside the search bar that produced
 * it.
 */
class ClearSearchHistoryRequest extends FormRequest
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
                'nullable',
                'required_with:term',
                'string',
                'max:'.SearchHistoryService::MAX_CONTEXT_LENGTH,
                'regex:/^[a-z0-9][a-z0-9._-]*$/',
            ],
            'term' => [
                'nullable',
                'string',
                'max:'.SearchHistoryService::MAX_TERM_LENGTH,
            ],
        ];
    }

    public function messages(): array
    {
        return [
            'context.required_with' => 'A search term can only be removed from its own search bar.',
        ];
    }
}
