<?php

namespace Tests\Feature;

use App\Models\Animal;
use App\Models\AnimalOwnershipEvent;
use App\Models\Beneficiary;
use App\Models\Permission;
use App\Models\User;
use App\Support\Barangays;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * Animal photographs: one private image per animal identity, a separate
 * thumbnail, replacement/removal that never touches the animal row, and the
 * permission and payload contracts the map/profile screens read.
 */
class AnimalPhotoTest extends TestCase
{
    use RefreshDatabase;

    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    private function image(string $name = 'animal.jpg', int $width = 800, int $height = 600): UploadedFile
    {
        return UploadedFile::fake()->image($name, $width, $height);
    }

    private function upload(User $actor, Animal $animal, ?UploadedFile $file = null)
    {
        return $this->actingAs($actor)->post(
            "/api/v1/animals/{$animal->id}/photo",
            ['image' => $file ?? $this->image()],
            ['Accept' => 'application/json'],
        );
    }

    public function test_an_authorized_staff_member_can_upload_a_photo(): void
    {
        Storage::fake('secure');
        $animal = Animal::factory()->create();

        $response = $this->upload($this->admin(), $animal);

        $response->assertCreated()
            ->assertJsonPath('data.id', $animal->id)
            ->assertJsonPath('data.has_photo', true);

        $animal->refresh();

        $this->assertNotNull($animal->photo_path);
        $this->assertNotNull($animal->photo_thumb_path);
        $this->assertNotSame($animal->photo_path, $animal->photo_thumb_path);
        $this->assertSame(800, $animal->photo_width);
        $this->assertSame(600, $animal->photo_height);
        $this->assertNotNull($animal->photo_updated_at);

        Storage::disk('secure')->assertExists($animal->photo_path);
        Storage::disk('secure')->assertExists($animal->photo_thumb_path);

        // The public payload carries URLs, never the internal storage paths.
        $this->assertStringContainsString("/api/v1/animals/{$animal->id}/photo", $response->json('data.photo_url'));
        $this->assertStringContainsString('/photo/thumbnail', $response->json('data.photo_thumbnail_url'));
        $response->assertJsonMissingPath('data.photo_path');
        $response->assertJsonMissingPath('data.photo_thumb_path');
    }

    public function test_replacing_a_photo_removes_the_previous_files_but_keeps_the_animal(): void
    {
        Storage::fake('secure');
        $animal = Animal::factory()->create();

        $this->upload($this->admin(), $animal)->assertCreated();
        $animal->refresh();

        $oldMaster = $animal->photo_path;
        $oldThumb = $animal->photo_thumb_path;

        $this->upload($this->admin(), $animal, $this->image('replacement.png', 640, 480))
            ->assertCreated();

        $animal->refresh();

        $this->assertNotSame($oldMaster, $animal->photo_path);
        $this->assertNotSame($oldThumb, $animal->photo_thumb_path);
        $this->assertTrue(Animal::query()->whereKey($animal->id)->exists());

        Storage::disk('secure')->assertMissing($oldMaster);
        Storage::disk('secure')->assertMissing($oldThumb);
        Storage::disk('secure')->assertExists($animal->photo_path);
    }

    public function test_removing_a_photo_deletes_the_files_and_leaves_the_animal_record(): void
    {
        Storage::fake('secure');
        $animal = Animal::factory()->create();

        $this->upload($this->admin(), $animal)->assertCreated();
        $animal->refresh();

        $master = $animal->photo_path;
        $thumb = $animal->photo_thumb_path;

        $this->actingAs($this->admin())
            ->deleteJson("/api/v1/animals/{$animal->id}/photo")
            ->assertNoContent();

        $animal->refresh();

        $this->assertTrue(Animal::query()->whereKey($animal->id)->exists());
        $this->assertNull($animal->photo_path);
        $this->assertNull($animal->photo_thumb_path);
        $this->assertFalse($animal->hasPhoto());

        Storage::disk('secure')->assertMissing($master);
        Storage::disk('secure')->assertMissing($thumb);
    }

    public function test_upload_rejects_files_that_are_not_real_images(): void
    {
        Storage::fake('secure');
        $animal = Animal::factory()->create();

        $fake = UploadedFile::fake()->createWithContent('payload.jpg', '<?php echo "not an image";');

        $this->upload($this->admin(), $animal, $fake)
            ->assertUnprocessable()
            ->assertJsonValidationErrors('image');

        $this->assertNull($animal->refresh()->photo_path);
    }

    public function test_upload_is_refused_without_the_dispersal_capability(): void
    {
        Storage::fake('secure');
        $animal = Animal::factory()->create();
        $technician = User::factory()->create(['role' => 'technician']);

        $permissionId = DB::table('permissions')->where('key', 'manage_dispersal')->value('id');
        DB::table('role_permissions')
            ->where('role', 'technician')
            ->where('permission_id', $permissionId)
            ->delete();
        Permission::flushRoleCache();

        $this->upload($technician, $animal)->assertForbidden();

        $this->assertNull($animal->refresh()->photo_path);
    }

    public function test_photo_endpoints_require_authentication(): void
    {
        Storage::fake('secure');
        $animal = Animal::factory()->create();

        $this->getJson("/api/v1/animals/{$animal->id}")->assertUnauthorized();
        $this->get("/api/v1/animals/{$animal->id}/photo/thumbnail")->assertUnauthorized();
    }

    public function test_profile_returns_the_animal_owner_location_and_permitted_health(): void
    {
        $this->seed(\Database\Seeders\BarangaySeeder::class);

        $barangay = \App\Models\Barangay::query()->where('name', Barangays::all()[0])->firstOrFail();

        $owner = Beneficiary::factory()->create([
            'address' => $barangay->name,
            'barangay_id' => $barangay->id,
            'latitude' => 9.3671,
            'longitude' => 122.8123,
            'location_source' => 'device_gps',
        ]);

        $animal = Animal::factory()->ownedBy($owner)->create();
        AnimalOwnershipEvent::factory()->forAnimal($animal)->to($owner)->create();

        $response = $this->actingAs($this->admin())
            ->getJson("/api/v1/animals/{$animal->id}")
            ->assertOk();

        $response->assertJsonPath('data.id', $animal->id)
            ->assertJsonPath('data.owner.id', $owner->id)
            ->assertJsonPath('data.barangay', $barangay->name)
            ->assertJsonPath('data.location.latitude', 9.3671)
            ->assertJsonPath('data.location.source', 'device_gps')
            ->assertJsonPath('data.photo_url', null)
            ->assertJsonPath('data.health.latest_record', null);
    }

    public function test_map_pin_carries_the_thumbnail_and_identity_fields(): void
    {
        Storage::fake('secure');
        $this->seed(\Database\Seeders\BarangaySeeder::class);

        $barangay = \App\Models\Barangay::query()->where('name', Barangays::all()[0])->firstOrFail();

        $owner = Beneficiary::factory()->create([
            'address' => $barangay->name,
            'barangay_id' => $barangay->id,
            'latitude' => 9.3671,
            'longitude' => 122.8123,
            'location_source' => 'device_gps',
        ]);

        $animal = Animal::factory()->ownedBy($owner)->create(['sex' => 'F']);
        AnimalOwnershipEvent::factory()->forAnimal($animal)->to($owner)->create(['event_date' => now()->toDateString()]);

        $this->upload($this->admin(), $animal)->assertCreated();

        $pins = $this->actingAs($this->admin())
            ->getJson('/api/v1/map/pins?'.http_build_query([
                'date' => now()->toDateString(),
                'mode' => 'on',
            ]))
            ->assertOk()
            ->json('data.pins');

        $pin = collect($pins)->firstWhere('animal_id', $animal->id);

        $this->assertNotNull($pin);
        $this->assertSame('F', $pin['animal_sex']);
        $this->assertStringContainsString('/photo/thumbnail', $pin['photo_thumbnail_url']);
    }
}
