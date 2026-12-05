<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Search history: saved per account, deduplicated, capped, sanitized, and
 * never visible to another account.
 */
class SearchHistoryTest extends TestCase
{
    use RefreshDatabase;

    private function user(string $role = 'admin'): User
    {
        return User::factory()->create(['role' => $role]);
    }

    private function remember(User $user, string $context, string $term)
    {
        return $this->actingAs($user, 'sanctum')
            ->postJson('/api/v1/search-history', ['context' => $context, 'term' => $term]);
    }

    public function test_a_search_is_saved_per_context_and_empty_searches_are_ignored(): void
    {
        $user = $this->user();

        $this->remember($user, 'beneficiaries', 'Nena')
            ->assertOk()
            ->assertJsonPath('data.context', 'beneficiaries')
            ->assertJsonPath('data.terms', ['Nena']);

        $this->remember($user, 'monitoring', 'Dawis')
            ->assertOk()
            ->assertJsonPath('data.terms', ['Dawis']);

        // Blank / whitespace-only input is not a search.
        $this->remember($user, 'beneficiaries', '   ')->assertStatus(422);
        $this->remember($user, 'beneficiaries', '<b></b>')->assertStatus(422);

        $response = $this->actingAs($user, 'sanctum')->getJson('/api/v1/search-history');

        $response->assertOk()->assertJsonPath('data', [
            'monitoring' => ['Dawis'],
            'beneficiaries' => ['Nena'],
        ]);
    }

    public function test_a_repeated_search_moves_to_the_top_instead_of_duplicating(): void
    {
        $user = $this->user();

        $this->remember($user, 'beneficiaries', 'Nena');
        $this->remember($user, 'beneficiaries', 'Dawis');
        $this->remember($user, 'beneficiaries', 'NENA');

        $response = $this->actingAs($user, 'sanctum')->getJson('/api/v1/search-history');

        $response->assertOk()->assertJsonPath('data.beneficiaries', ['NENA', 'Dawis']);
    }

    public function test_each_context_keeps_only_the_most_recent_terms(): void
    {
        $user = $this->user();

        for ($i = 1; $i <= 10; $i++) {
            $this->remember($user, 'audit-log', 'term-'.$i);
        }

        $response = $this->actingAs($user, 'sanctum')->getJson('/api/v1/search-history');

        $terms = $response->json('data.audit-log');

        $this->assertCount(8, $terms);
        $this->assertSame('term-10', $terms[0]);
        $this->assertSame('term-3', $terms[7]);
    }

    public function test_history_is_isolated_between_accounts(): void
    {
        $admin = $this->user('admin');
        $technician = $this->user('technician');

        $this->remember($admin, 'beneficiaries', 'Admin secret search');
        $this->remember($technician, 'beneficiaries', 'Technician search');

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/v1/search-history')
            ->assertOk()
            ->assertJsonPath('data.beneficiaries', ['Admin secret search']);

        $this->actingAs($technician, 'sanctum')
            ->getJson('/api/v1/search-history')
            ->assertOk()
            ->assertJsonPath('data.beneficiaries', ['Technician search']);
    }

    public function test_one_term_one_context_or_the_whole_history_can_be_removed(): void
    {
        $user = $this->user();

        $this->remember($user, 'beneficiaries', 'Nena');
        $this->remember($user, 'beneficiaries', 'Dawis');
        $this->remember($user, 'monitoring', 'Aling');

        $this->actingAs($user, 'sanctum')
            ->deleteJson('/api/v1/search-history', ['context' => 'beneficiaries', 'term' => 'Nena'])
            ->assertOk()
            ->assertJsonPath('data.terms', ['Dawis']);

        $this->actingAs($user, 'sanctum')
            ->deleteJson('/api/v1/search-history', ['context' => 'monitoring'])
            ->assertOk()
            ->assertJsonPath('data.terms', []);

        $this->actingAs($user, 'sanctum')
            ->deleteJson('/api/v1/search-history')
            ->assertOk();

        $this->actingAs($user, 'sanctum')
            ->getJson('/api/v1/search-history')
            ->assertOk()
            ->assertJsonPath('data', []);
    }

    public function test_a_term_cannot_be_removed_without_its_context(): void
    {
        $user = $this->user();

        $this->actingAs($user, 'sanctum')
            ->deleteJson('/api/v1/search-history', ['term' => 'Nena'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('context');
    }

    public function test_input_is_sanitized_and_capped(): void
    {
        $user = $this->user();

        $this->remember($user, 'BENEFICIARIES', '<b>  Nena   Reyes </b>')
            ->assertOk()
            ->assertJsonPath('data.context', 'beneficiaries')
            ->assertJsonPath('data.terms', ['Nena Reyes']);

        $long = $this->remember($user, 'beneficiaries', str_repeat('a', 300));

        $this->assertSame(120, mb_strlen($long->json('data.terms.0')));
    }

    public function test_an_unknown_context_name_is_rejected(): void
    {
        $user = $this->user();

        $this->remember($user, 'has spaces', 'Nena')
            ->assertStatus(422)
            ->assertJsonValidationErrors('context');
    }

    public function test_search_history_requires_authentication(): void
    {
        $this->getJson('/api/v1/search-history')->assertUnauthorized();
        $this->postJson('/api/v1/search-history', ['context' => 'beneficiaries', 'term' => 'x'])
            ->assertUnauthorized();
        $this->deleteJson('/api/v1/search-history')->assertUnauthorized();
    }

    public function test_guests_are_never_served_history(): void
    {
        $user = $this->user();
        $this->remember($user, 'beneficiaries', 'Private term');

        // A fresh, unauthenticated request must not see anything.
        $this->app['auth']->forgetGuards();

        $this->getJson('/api/v1/search-history')->assertUnauthorized();
    }
}
