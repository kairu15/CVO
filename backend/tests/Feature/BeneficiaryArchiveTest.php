<?php

namespace Tests\Feature;

use App\Models\Animal;
use App\Models\AnimalOwnershipEvent;
use App\Models\Beneficiary;
use App\Models\CaseNote;
use App\Models\DispersalEvent;
use App\Models\FieldVisit;
use App\Models\FieldVisitPhoto;
use App\Models\HealthRecord;
use App\Models\MonitoringRecord;
use App\Models\Permission;
use App\Models\TechnicianAssignment;
use App\Models\User;
use App\Models\Vaccination;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * The Archive end to end: one batch per household, exact-batch restore,
 * collision refusal, verified purge of rows + files + retained audit entry,
 * permission gates, confirmation gating and the retention command.
 */
class BeneficiaryArchiveTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    private User $technician;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::factory()->create(['role' => 'admin']);
        $this->technician = User::factory()->create(['role' => 'technician']);
    }

    /**
     * One household with every restorable kind of row.
     *
     * @return array<string, mixed>
     */
    private function cluster(): array
    {
        $beneficiary = Beneficiary::factory()->create([
            'name_of_farmer' => 'Archive Farmer',
            'address' => 'Ali-is',
            'rsbsa_number' => 'RSBSA-'.uniqid(),
            'ear_tag_number' => 'BTAG-'.uniqid(),
        ]);

        $record = MonitoringRecord::factory()
            ->for($beneficiary, 'beneficiary')
            ->by($this->technician)
            ->create();

        $visit = FieldVisit::factory()
            ->forBeneficiary($beneficiary)
            ->by($this->technician)
            ->create();

        $photoPath = 'visit-photos/'.Str::uuid().'.jpg';
        $photo = FieldVisitPhoto::create([
            'field_visit_id' => $visit->id,
            'technician_id' => $this->technician->id,
            'image_path' => $photoPath,
            'capture_date' => now()->toDateString(),
            'capture_time' => now()->toTimeString(),
            'timezone_offset' => 'UTC+08:00',
            'capture_year' => now()->year,
            'capture_month' => now()->month,
            'capture_day' => now()->day,
            'capture_hour' => now()->hour,
            'capture_minute' => now()->minute,
            'capture_second' => now()->second,
        ]);

        $health = HealthRecord::factory()
            ->forBeneficiary($beneficiary)
            ->by($this->technician)
            ->create(['photo_path' => 'health/'.Str::uuid().'.jpg']);

        $note = CaseNote::factory()
            ->forBeneficiary($beneficiary)
            ->by($this->technician)
            ->create(['photo_path' => 'cases/'.Str::uuid().'.jpg']);

        $vaccination = Vaccination::factory()
            ->forBeneficiary($beneficiary)
            ->by($this->technician)
            ->create();

        $assignment = TechnicianAssignment::create([
            'beneficiary_id' => $beneficiary->id,
            'technician_id' => $this->technician->id,
            'assigned_by' => $this->admin->id,
            'assigned_at' => now(),
        ]);

        $dispersal = DispersalEvent::factory()->initial($beneficiary)->create();

        $planId = DB::table('field_visit_plans')->insertGetId([
            'beneficiary_id' => $beneficiary->id,
            'technician_id' => $this->technician->id,
            'planned_for' => now()->addWeek()->toDateString(),
            'purpose' => 'Monitoring',
            'status' => 'pending',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $overrideId = DB::table('vaccination_schedule_overrides')->insertGetId([
            'beneficiary_id' => $beneficiary->id,
            'next_due_on' => now()->addMonths(6)->toDateString(),
            'reason' => 'Test override',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $animal = Animal::factory()->ownedBy($beneficiary)->create([
            'ear_tag_number' => 'TAG-'.Str::random(8),
        ]);

        $event = AnimalOwnershipEvent::factory()
            ->forAnimal($animal)
            ->to($beneficiary)
            ->create();

        return compact(
            'beneficiary', 'record', 'visit', 'photo', 'photoPath', 'health',
            'note', 'vaccination', 'assignment', 'dispersal', 'planId',
            'overrideId', 'animal', 'event',
        );
    }

    private function archive(array $data): void
    {
        $this->actingAs($this->admin)
            ->deleteJson("/api/v1/beneficiaries/{$data['beneficiary']->id}")
            ->assertNoContent();
    }

    public function test_delete_stamps_one_batch_on_the_whole_cluster_and_its_animals(): void
    {
        $data = $this->cluster();

        $this->archive($data);

        $batch = $data['beneficiary']->fresh()->deletion_batch;
        $this->assertNotNull($batch);

        foreach (['beneficiaries', 'monitoring_records', 'health_records', 'case_notes', 'field_visits', 'field_visit_photos', 'technician_assignments', 'dispersal_events', 'vaccinations', 'field_visit_plans', 'vaccination_schedule_overrides', 'animals'] as $table) {
            $this->assertGreaterThan(
                0,
                DB::table($table)->where('deletion_batch', $batch)->whereNotNull('deleted_at')->count(),
                "{$table} did not share the deletion batch",
            );
        }

        $this->assertSame(
            $this->admin->id,
            (int) $data['beneficiary']->fresh()->deleted_by,
        );

        // Ownership history is NOT rewritten: the animal is merely archived.
        $this->assertDatabaseHas('animals', [
            'id' => $data['animal']->id,
            'deletion_batch' => $batch,
        ]);
        $this->assertSame($data['beneficiary']->id, $data['animal']->fresh()->current_owner_id);
        $this->assertDatabaseHas('animal_ownership_events', ['id' => $data['event']->id]);
    }

    public function test_the_archive_index_returns_scalar_pagination_meta(): void
    {
        $data = $this->cluster();
        $this->archive($data);

        $response = $this->actingAs($this->admin)
            ->getJson('/api/v1/archive/beneficiaries?per_page=1')
            ->assertOk();

        $this->assertSame(1, $response->json('meta.total'));
        $this->assertSame(1, $response->json('meta.current_page'));
        $this->assertSame(1, $response->json('meta.last_page'));
        $this->assertSame(1, $response->json('meta.per_page'));
        $this->assertSame(90, $response->json('retention_days'));
    }

    public function test_restore_brings_back_only_the_batch_not_an_earlier_separate_delete(): void
    {
        $data = $this->cluster();

        // Deleted by the administrator BEFORE the household: its own event,
        // no batch, and it must stay in the Archive.
        $earlier = MonitoringRecord::factory()
            ->for($data['beneficiary'], 'beneficiary')
            ->by($this->technician)
            ->create();
        $earlier->delete();

        $this->archive($data);

        $response = $this->actingAs($this->admin)
            ->postJson('/api/v1/archive/beneficiaries/restore', [
                'ids' => [$data['beneficiary']->id],
            ])
            ->assertOk();

        $this->assertSame(1, $response->json('done'));

        $this->assertDatabaseHas('beneficiaries', ['id' => $data['beneficiary']->id, 'deleted_at' => null, 'deletion_batch' => null]);
        $this->assertDatabaseHas('monitoring_records', ['id' => $data['record']->id, 'deleted_at' => null]);
        $this->assertSoftDeleted('monitoring_records', ['id' => $earlier->id]);
        $this->assertDatabaseHas('field_visits', ['id' => $data['visit']->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('field_visit_photos', ['id' => $data['photo']->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('health_records', ['id' => $data['health']->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('case_notes', ['id' => $data['note']->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('vaccinations', ['id' => $data['vaccination']->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('technician_assignments', ['id' => $data['assignment']->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('dispersal_events', ['id' => $data['dispersal']->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('field_visit_plans', ['id' => $data['planId'], 'deleted_at' => null]);
        $this->assertDatabaseHas('vaccination_schedule_overrides', ['id' => $data['overrideId'], 'deleted_at' => null]);
        $this->assertDatabaseHas('animals', ['id' => $data['animal']->id, 'deleted_at' => null]);

        $this->assertDatabaseHas('activity_logs', [
            'action' => 'beneficiary_restored',
            'target_id' => $data['beneficiary']->id,
        ]);
    }

    public function test_restore_is_refused_on_an_rsbsa_collision(): void
    {
        $data = $this->cluster();
        $rsbsa = $data['beneficiary']->rsbsa_number;

        $this->archive($data);

        Beneficiary::factory()->create(['rsbsa_number' => $rsbsa]);

        $this->actingAs($this->admin)
            ->postJson('/api/v1/archive/beneficiaries/restore', [
                'ids' => [$data['beneficiary']->id],
            ])
            ->assertUnprocessable()
            ->assertJsonPath('done', 0);

        $this->assertSoftDeleted('beneficiaries', ['id' => $data['beneficiary']->id]);
    }

    public function test_restore_is_refused_on_an_ear_tag_collision(): void
    {
        $data = $this->cluster();
        $tag = $data['beneficiary']->ear_tag_number;

        $this->archive($data);

        Beneficiary::factory()->create(['ear_tag_number' => $tag]);

        $this->actingAs($this->admin)
            ->postJson('/api/v1/archive/beneficiaries/restore', [
                'ids' => [$data['beneficiary']->id],
            ])
            ->assertUnprocessable()
            ->assertJsonPath('done', 0);

        $this->assertSoftDeleted('beneficiaries', ['id' => $data['beneficiary']->id]);
    }

    public function test_archived_households_disappear_from_public_and_admin_analytics_until_restored(): void
    {
        $data = $this->cluster();

        $barangayId = DB::table('barangays')->insertGetId([
            'name' => 'Archive Test Barangay',
            'latitude' => 9.36,
            'longitude' => 122.80,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $data['beneficiary']->forceFill(['barangay_id' => $barangayId])->save();

        // The event model freezes descriptive columns after insert (history is
        // append-only), so seed the barangay through the query builder.
        DB::table('animal_ownership_events')
            ->where('id', $data['event']->id)
            ->update(['to_barangay_id' => $barangayId]);

        $public = app(\App\Services\PublicMapService::class);
        $before = $public->summary();
        $this->assertGreaterThan(0, $before['totals']['animals_dispersed']);

        $this->archive($data);

        $after = $public->summary();
        $this->assertSame(0, $after['totals']['animals_dispersed']);

        $this->getJson('/api/v1/public/transparency')
            ->assertOk()
            ->assertJsonPath('data.totals.animals_dispersed', 0);

        // Cache keys include the archive fingerprint, so the restore below
        // must not serve the archived (zero) snapshot.
        $this->actingAs($this->admin)
            ->postJson('/api/v1/archive/beneficiaries/restore', ['ids' => [$data['beneficiary']->id]])
            ->assertOk();

        $restored = $public->summary();
        $this->assertSame($before['totals']['animals_dispersed'], $restored['totals']['animals_dispersed']);
    }

    public function test_purge_erases_every_row_and_file_but_keeps_the_audit_entry(): void
    {
        Storage::fake('secure');
        Storage::disk('secure')->put('health/photo.jpg', 'image');

        $data = $this->cluster();
        Storage::disk('secure')->put($data['photoPath'], 'image');
        $data['health']->forceFill(['photo_path' => 'health/photo.jpg'])->save();

        // An animal that already moved on to another household: its chain
        // must survive a purge, with this household detached from the leg.
        $other = Beneficiary::factory()->create();
        $movedAnimal = Animal::factory()->ownedBy($other)->create();
        $movedEvent = AnimalOwnershipEvent::factory()
            ->forAnimal($movedAnimal)
            ->from($data['beneficiary'])
            ->to($other)
            ->create();

        $this->archive($data);

        $this->actingAs($this->admin)
            ->postJson('/api/v1/archive/beneficiaries/purge', [
                'ids' => [$data['beneficiary']->id],
                'count' => 1,
                'confirmation' => 'DELETE',
                'password' => 'password',
            ])
            ->assertOk()
            ->assertJsonPath('done', 1);

        $ids = [
            'beneficiaries' => $data['beneficiary']->id,
            'monitoring_records' => $data['record']->id,
            'health_records' => $data['health']->id,
            'case_notes' => $data['note']->id,
            'field_visits' => $data['visit']->id,
            'field_visit_photos' => $data['photo']->id,
            'technician_assignments' => $data['assignment']->id,
            'dispersal_events' => $data['dispersal']->id,
            'vaccinations' => $data['vaccination']->id,
            'field_visit_plans' => $data['planId'],
            'vaccination_schedule_overrides' => $data['overrideId'],
            'animals' => $data['animal']->id,
        ];

        foreach ($ids as $table => $id) {
            $this->assertDatabaseMissing($table, ['id' => $id]);
        }

        Storage::disk('secure')->assertMissing($data['photoPath']);
        Storage::disk('secure')->assertMissing('health/photo.jpg');

        // The animal the household still held was erased with it, so its own
        // chain row cascaded away.
        $this->assertDatabaseMissing('animal_ownership_events', ['id' => $data['event']->id]);

        // The animal that moved on survives, and its event is DETACHED from
        // the purged household rather than deleted.
        $this->assertDatabaseHas('animals', ['id' => $movedAnimal->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('animal_ownership_events', [
            'id' => $movedEvent->id,
            'from_beneficiary_id' => null,
            'to_beneficiary_id' => $other->id,
        ]);

        $log = DB::table('activity_logs')->where('action', 'beneficiary_purged')->first();
        $this->assertNotNull($log);
        $this->assertSame($data['beneficiary']->name_of_farmer, json_decode($log->context, true)['name']);
        $this->assertStringNotContainsString('RSBSA-', (string) $log->context);
    }

    public function test_a_non_archived_household_cannot_be_purged(): void
    {
        $beneficiary = Beneficiary::factory()->create();

        $this->actingAs($this->admin)
            ->postJson('/api/v1/archive/beneficiaries/purge', [
                'ids' => [$beneficiary->id],
                'count' => 1,
                'confirmation' => 'DELETE',
                'password' => 'password',
            ])
            ->assertUnprocessable()
            ->assertJsonPath('done', 0);

        $this->assertDatabaseHas('beneficiaries', ['id' => $beneficiary->id, 'deleted_at' => null]);
    }

    public function test_archive_is_admin_only_even_if_a_permission_is_granted(): void
    {
        $this->actingAs($this->technician)
            ->getJson('/api/v1/archive/beneficiaries')
            ->assertForbidden();

        DB::table('role_permissions')->insert(
            DB::table('permissions')->where('key', 'beneficiaries.archive.view')->first()
                ? [
                    'role' => 'technician',
                    'permission_id' => DB::table('permissions')->where('key', 'beneficiaries.archive.view')->value('id'),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]
                : [],
        );
        Permission::flushRoleCache();

        $this->actingAs($this->technician)
            ->getJson('/api/v1/archive/beneficiaries')
            ->assertForbidden();

        $archived = Beneficiary::factory()->create();
        $archived->delete();

        $this->actingAs($this->technician)
            ->postJson('/api/v1/archive/beneficiaries/restore', ['ids' => [$archived->id]])
            ->assertForbidden();

        $this->actingAs($this->technician)
            ->postJson('/api/v1/archive/beneficiaries/purge', [
                'ids' => [$archived->id],
                'count' => 1,
                'confirmation' => 'DELETE',
                'password' => 'password',
            ])
            ->assertForbidden();
    }

    public function test_purge_requires_the_word_delete_the_count_and_the_password(): void
    {
        $data = $this->cluster();
        $this->archive($data);

        $this->actingAs($this->admin)
            ->postJson('/api/v1/archive/beneficiaries/purge', [
                'ids' => [$data['beneficiary']->id],
                'count' => 1,
                'confirmation' => 'delete',
                'password' => 'password',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('confirmation');

        $this->actingAs($this->admin)
            ->postJson('/api/v1/archive/beneficiaries/purge', [
                'ids' => [$data['beneficiary']->id],
                'count' => 2,
                'confirmation' => 'DELETE',
                'password' => 'password',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('count');

        $this->actingAs($this->admin)
            ->postJson('/api/v1/archive/beneficiaries/purge', [
                'ids' => [$data['beneficiary']->id],
                'count' => 1,
                'confirmation' => 'DELETE',
                'password' => 'wrong-password',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('password');

        $this->assertSoftDeleted('beneficiaries', ['id' => $data['beneficiary']->id]);
    }

    public function test_bulk_purge_reports_a_partial_failure(): void
    {
        $archived = $this->cluster();
        $this->archive($archived);

        $live = Beneficiary::factory()->create();

        $this->actingAs($this->admin)
            ->postJson('/api/v1/archive/beneficiaries/purge', [
                'ids' => [$archived['beneficiary']->id, $live->id],
                'count' => 2,
                'confirmation' => 'DELETE',
                'password' => 'password',
            ])
            ->assertOk()
            ->assertJsonPath('done', 1)
            ->assertJsonCount(1, 'failed')
            ->assertJsonPath('failed.0.id', $live->id);

        $this->assertDatabaseMissing('beneficiaries', ['id' => $archived['beneficiary']->id]);
        $this->assertDatabaseHas('beneficiaries', ['id' => $live->id, 'deleted_at' => null]);
    }

    public function test_retention_command_respects_days_and_dry_run(): void
    {
        config(['cvo.archive_retention_days' => 90]);

        $beneficiary = Beneficiary::factory()->create();
        $beneficiary->delete();

        DB::table('beneficiaries')->where('id', $beneficiary->id)->update([
            'deleted_at' => now()->subDays(120),
            'deletion_batch' => (string) Str::uuid(),
            'deleted_by' => $this->admin->id,
        ]);

        $this->artisan('archive:purge-expired', ['--dry-run' => true])
            ->expectsOutputToContain('Would purge 1')
            ->assertSuccessful();

        $this->assertSoftDeleted('beneficiaries', ['id' => $beneficiary->id]);

        $this->artisan('archive:purge-expired')->assertSuccessful();

        $this->assertDatabaseMissing('beneficiaries', ['id' => $beneficiary->id]);
        $this->assertDatabaseHas('activity_logs', ['action' => 'archive_purge_expired']);
    }
}
