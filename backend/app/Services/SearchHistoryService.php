<?php

namespace App\Services;

use App\Models\User;

/**
 * A signed-in user's recent search terms, one list per search context.
 *
 * A "context" is the client's stable name for one search bar (for example
 * `beneficiaries`, `monitoring`, `audit-log`), so two unrelated pages never
 * share — or pollute — each other's history. Stored as a JSON column on the
 * account itself: it is the caller's own preference, exactly like the
 * notification switches, and never leaves the owner's own API response.
 *
 * Rules that keep the list useful instead of a log:
 *  - a repeat (case-insensitive) moves the term to the top instead of
 *    duplicating it;
 *  - blank / whitespace-only / over-long terms are dropped, not stored;
 *  - each context holds the most recent MAX_TERMS terms, and the number of
 *    contexts is capped so an unusual client cannot grow the row forever;
 *  - markup and control characters are stripped before anything is stored.
 */
class SearchHistoryService
{
    /** How many terms one search bar keeps. */
    public const MAX_TERMS = 8;

    /** How many distinct search bars one account may keep history for. */
    public const MAX_CONTEXTS = 20;

    public const MAX_TERM_LENGTH = 120;

    public const MAX_CONTEXT_LENGTH = 40;

    /**
     * The caller's history, every context.
     *
     * @return array<string, list<string>>
     */
    public function all(User $user): array
    {
        $history = is_array($user->search_history) ? $user->search_history : [];
        $clean = [];

        foreach ($history as $context => $terms) {
            $context = (string) $context;

            if (! self::validContext($context) || ! is_array($terms)) {
                continue;
            }

            $terms = $this->cleanTerms($terms);

            if ($terms !== []) {
                $clean[$context] = array_slice($terms, 0, self::MAX_TERMS);
            }
        }

        return array_slice($clean, 0, self::MAX_CONTEXTS, true);
    }

    /**
     * Record a search. A repeat moves to the top; nothing is stored for a
     * blank term. Returns the context's list after the change.
     *
     * @return list<string>
     */
    public function remember(User $user, string $context, string $term): array
    {
        $history = $this->all($user);
        $term = self::cleanTerm($term);

        if ($term === '' || ! self::validContext($context)) {
            return $history[$context] ?? [];
        }

        $needle = mb_strtolower($term);

        $terms = array_values(array_filter(
            $history[$context] ?? [],
            fn (string $existing): bool => mb_strtolower($existing) !== $needle,
        ));

        array_unshift($terms, $term);
        $terms = array_slice($terms, 0, self::MAX_TERMS);

        // The context moves to the front — the LRU marker that decides which
        // context is dropped once MAX_CONTEXTS is reached.
        unset($history[$context]);
        $history = [$context => $terms] + $history;
        $history = array_slice($history, 0, self::MAX_CONTEXTS, true);

        $this->persist($user, $history);

        return $terms;
    }

    /**
     * Remove one term, or the whole context when no term is given (the
     * per-search-bar "clear history"). Returns the remaining terms.
     *
     * @return list<string>
     */
    public function forget(User $user, string $context, ?string $term = null): array
    {
        $history = $this->all($user);

        if (! array_key_exists($context, $history)) {
            return [];
        }

        if ($term === null || trim($term) === '') {
            unset($history[$context]);
            $this->persist($user, $history);

            return [];
        }

        $needle = mb_strtolower(self::cleanTerm($term));

        $terms = array_values(array_filter(
            $history[$context],
            fn (string $existing): bool => mb_strtolower($existing) !== $needle,
        ));

        if ($terms === []) {
            unset($history[$context]);
        } else {
            $history[$context] = $terms;
        }

        $this->persist($user, $history);

        return $terms;
    }

    /** Clear every search bar's history for this account. */
    public function clear(User $user): void
    {
        $this->persist($user, []);
    }

    /** One definition of a valid context name, shared with the requests. */
    public static function validContext(string $context): bool
    {
        return $context !== ''
            && mb_strlen($context) <= self::MAX_CONTEXT_LENGTH
            && preg_match('/^[a-z0-9][a-z0-9._-]*$/i', $context) === 1;
    }

    /**
     * Normalize a term: no markup, no control characters, collapsed
     * whitespace, capped length. The single definition used by validation,
     * storage and the duplicate check.
     */
    public static function cleanTerm(string $term): string
    {
        $term = str_replace("\0", '', strip_tags($term));
        $term = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $term) ?? '';
        $term = trim(preg_replace('/\s+/u', ' ', $term) ?? '');

        return mb_substr($term, 0, self::MAX_TERM_LENGTH);
    }

    /** @param array<mixed> $terms @return list<string> */
    private function cleanTerms(array $terms): array
    {
        $clean = [];

        foreach ($terms as $term) {
            if (! is_string($term)) {
                continue;
            }

            $term = self::cleanTerm($term);

            if ($term !== '') {
                $clean[] = $term;
            }
        }

        return array_values(array_unique($clean, SORT_REGULAR));
    }

    /** @param array<string, list<string>> $history */
    private function persist(User $user, array $history): void
    {
        // An empty history stores NULL, so the column has exactly two
        // representations: no history, or a JSON object.
        $user->forceFill(['search_history' => $history === [] ? null : $history])->save();
    }
}
