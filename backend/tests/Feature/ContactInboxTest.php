<?php

namespace Tests\Feature;

use App\Mail\ContactMessageAcknowledgment;
use App\Mail\ContactMessageReceived;
use App\Mail\ContactMessageReplyMail;
use App\Models\ActivityLog;
use App\Models\ContactMessage;
use App\Models\ContactMessageReply;
use App\Models\EmailDeliveryLog;
use App\Models\Setting;
use App\Models\User;
use App\Services\EmailConfigurationService;
use App\Services\SettingsService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class ContactInboxTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();
    }

    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    private function configureEmail(string $host = 'smtp.example.test', int $port = 587): void
    {
        app(SettingsService::class)->saveOfficeProfile(['office_email' => 'office@cityvets.org']);

        app(EmailConfigurationService::class)->save([
            'smtp_host' => $host,
            'smtp_port' => $port,
            'smtp_encryption' => 'tls',
            'smtp_username' => 'office@cityvets.org',
            'smtp_password' => 'app-password',
            'smtp_from_name' => 'City Veterinary Office',
            'smtp_enabled' => true,
        ]);
    }

    private function payload(array $overrides = []): array
    {
        return array_merge([
            'name' => 'Juan Dela Cruz',
            'email' => 'juan@example.com',
            'phone' => '0917 000 0000',
            'subject' => 'Dispersal application',
            'message' => 'I would like to apply for the livestock dispersal program.',
            'submission_token' => 'test-token-0001',
        ], $overrides);
    }

    private function message(array $overrides = []): ContactMessage
    {
        return ContactMessage::create(array_merge([
            'name' => 'Nena Reyes',
            'email' => 'nena@example.com',
            'subject' => 'Vaccination schedule',
            'message' => 'When is the next vaccination schedule in Dawis?',
            'status' => ContactMessage::STATUS_UNREAD,
        ], $overrides));
    }

    public function test_a_public_submission_is_stored_and_both_emails_are_logged_as_sent(): void
    {
        Mail::fake();
        $this->configureEmail();

        $response = $this->postJson('/api/v1/public/contact', $this->payload());

        $response->assertCreated();
        $message = ContactMessage::query()->firstOrFail();

        $this->assertSame(ContactMessage::STATUS_UNREAD, $message->status);
        $this->assertNotNull($message->submission_token);
        $this->assertDatabaseHas('email_delivery_logs', [
            'contact_message_id' => $message->id,
            'type' => EmailDeliveryLog::TYPE_OFFICE_NOTIFICATION,
            'status' => EmailDeliveryLog::STATUS_SENT,
        ]);
        $this->assertDatabaseHas('email_delivery_logs', [
            'contact_message_id' => $message->id,
            'type' => EmailDeliveryLog::TYPE_VISITOR_ACKNOWLEDGMENT,
            'status' => EmailDeliveryLog::STATUS_SENT,
        ]);

        Mail::assertSent(ContactMessageReceived::class, 1);
        Mail::assertSent(ContactMessageAcknowledgment::class, 1);
    }

    public function test_repeating_the_same_submission_token_does_not_create_a_duplicate_or_resend(): void
    {
        Mail::fake();
        $this->configureEmail();

        $this->postJson('/api/v1/public/contact', $this->payload())->assertCreated();
        $this->postJson('/api/v1/public/contact', $this->payload([
            'message' => 'A retry after a lost response must not duplicate this.',
        ]))->assertCreated();

        $this->assertDatabaseCount('contact_messages', 1);
        $this->assertDatabaseCount('email_delivery_logs', 2);
        Mail::assertSent(ContactMessageReceived::class, 1);
    }

    public function test_a_real_smtp_failure_preserves_the_message_and_records_failed_deliveries(): void
    {
        // No Mail::fake: 127.0.0.1:1 refuses the connection immediately. This
        // exercises the actual failure path rather than pretending success.
        $this->configureEmail('127.0.0.1', 1);

        $this->postJson('/api/v1/public/contact', $this->payload())->assertCreated();

        $message = ContactMessage::query()->firstOrFail();
        $this->assertDatabaseHas('contact_messages', ['id' => $message->id]);
        $this->assertSame(2, EmailDeliveryLog::query()
            ->where('contact_message_id', $message->id)
            ->where('status', EmailDeliveryLog::STATUS_FAILED)
            ->count());
    }

    public function test_a_honeypot_submission_is_rejected_and_not_stored(): void
    {
        $this->postJson('/api/v1/public/contact', $this->payload([
            'website' => 'https://spam.example',
        ]))->assertUnprocessable()->assertJsonValidationErrors(['website']);

        $this->assertDatabaseCount('contact_messages', 0);
    }

    public function test_the_inbox_list_surfaces_the_latest_office_delivery_status(): void
    {
        $admin = $this->admin();
        $message = $this->message();

        EmailDeliveryLog::create([
            'contact_message_id' => $message->id,
            'type' => EmailDeliveryLog::TYPE_VISITOR_ACKNOWLEDGMENT,
            'recipient' => $message->email,
            'status' => EmailDeliveryLog::STATUS_SENT,
            'attempt' => 1,
            'attempted_at' => now()->subMinute(),
            'sent_at' => now()->subMinute(),
        ]);

        EmailDeliveryLog::create([
            'contact_message_id' => $message->id,
            'type' => EmailDeliveryLog::TYPE_OFFICE_NOTIFICATION,
            'recipient' => 'office@cityvets.org',
            'status' => EmailDeliveryLog::STATUS_FAILED,
            'error' => 'Connection refused',
            'attempt' => 1,
            'attempted_at' => now(),
        ]);

        $this->actingAs($admin)
            ->getJson('/api/v1/admin/contact-messages')
            ->assertOk()
            ->assertJsonPath('data.0.delivery_status', EmailDeliveryLog::STATUS_FAILED)
            ->assertJsonPath('data.0.failed_deliveries', 1);
    }

    public function test_unauthorized_staff_cannot_read_or_reply(): void
    {
        $technician = User::factory()->create(['role' => 'technician']);
        $message = $this->message();

        $this->actingAs($technician)
            ->getJson('/api/v1/admin/contact-messages')
            ->assertForbidden();

        $this->actingAs($technician)
            ->postJson("/api/v1/admin/contact-messages/{$message->id}/reply", [
                'body' => 'You should not see this.',
            ])
            ->assertForbidden();
    }

    public function test_an_authorized_admin_can_filter_read_and_archive_a_message_with_audit_rows(): void
    {
        $admin = $this->admin();
        $unread = $this->message();
        $archived = $this->message(['status' => ContactMessage::STATUS_ARCHIVED, 'archived_at' => now()]);

        $this->actingAs($admin)
            ->getJson('/api/v1/admin/contact-messages?status=unread')
            ->assertOk()
            ->assertJsonPath('data.0.id', $unread->id)
            ->assertJsonPath('meta.unread', 1)
            ->assertJsonPath('meta.archived', 1);

        // Opening marks it read and audits the actor.
        $this->actingAs($admin)
            ->getJson("/api/v1/admin/contact-messages/{$unread->id}")
            ->assertOk()
            ->assertJsonPath('data.status', ContactMessage::STATUS_READ);

        $this->assertSame(ContactMessage::STATUS_READ, $unread->fresh()->status);
        $this->assertDatabaseHas('activity_logs', [
            'actor_id' => $admin->id,
            'action' => 'contact_message_read',
            'target_id' => $unread->id,
        ]);

        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/contact-messages/{$unread->id}/status", [
                'status' => ContactMessage::STATUS_ARCHIVED,
            ])
            ->assertOk()
            ->assertJsonPath('data.status', ContactMessage::STATUS_ARCHIVED);

        $this->assertDatabaseHas('activity_logs', [
            'actor_id' => $admin->id,
            'action' => 'contact_message_archived',
            'target_id' => $unread->id,
        ]);

        // There is deliberately no delete route to erase an inquiry.
        $this->assertNull(app('router')->getRoutes()->getByName('api.admin.contact-messages.destroy'));
        $this->assertDatabaseHas('contact_messages', ['id' => $archived->id]);
    }

    public function test_an_admin_reply_is_sent_and_kept_in_history(): void
    {
        Mail::fake();
        $this->configureEmail();
        $admin = $this->admin();
        $message = $this->message();

        $response = $this->actingAs($admin)
            ->postJson("/api/v1/admin/contact-messages/{$message->id}/reply", [
                'subject' => 'Re: Vaccination schedule',
                'body' => 'The next schedule is on Monday at the office.',
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', ContactMessageReply::STATUS_SENT);

        $replyId = $response->json('data.id');
        $this->assertDatabaseHas('contact_message_replies', [
            'id' => $replyId,
            'contact_message_id' => $message->id,
            'user_id' => $admin->id,
            'status' => ContactMessageReply::STATUS_SENT,
        ]);
        $this->assertSame(1, $message->fresh()->reply_count);

        Mail::assertSent(ContactMessageReplyMail::class, function (ContactMessageReplyMail $mail) use ($message) {
            return $mail->hasTo($message->email);
        });

        $this->actingAs($admin)
            ->getJson("/api/v1/admin/contact-messages/{$message->id}")
            ->assertOk()
            ->assertJsonPath('data.replies.0.id', $replyId)
            ->assertJsonPath('data.replies.0.body', 'The next schedule is on Monday at the office.');
    }

    public function test_a_failed_delivery_can_be_retried_without_hiding_the_failure(): void
    {
        Mail::fake();
        $this->configureEmail();
        $admin = $this->admin();
        $message = $this->message();

        $failed = EmailDeliveryLog::create([
            'contact_message_id' => $message->id,
            'type' => EmailDeliveryLog::TYPE_OFFICE_NOTIFICATION,
            'recipient' => 'office@cityvets.org',
            'subject' => 'CVO website inquiry',
            'status' => EmailDeliveryLog::STATUS_FAILED,
            'error' => 'Connection refused',
            'attempt' => 1,
            'attempted_at' => now()->subMinute(),
        ]);

        $response = $this->actingAs($admin)
            ->postJson("/api/v1/admin/email-delivery-logs/{$failed->id}/retry")
            ->assertOk()
            ->assertJsonPath('data.status', EmailDeliveryLog::STATUS_SENT);

        $this->assertDatabaseHas('email_delivery_logs', [
            'id' => $failed->id,
            'status' => EmailDeliveryLog::STATUS_FAILED,
        ]);
        $this->assertDatabaseHas('email_delivery_logs', [
            'id' => $response->json('data.id'),
            'status' => EmailDeliveryLog::STATUS_SENT,
            'attempt' => 2,
        ]);
        $this->assertDatabaseHas('activity_logs', [
            'actor_id' => $admin->id,
            'action' => 'contact_message_delivery_retried',
        ]);
    }

    public function test_email_settings_never_return_the_password_and_validate_before_saving(): void
    {
        $admin = $this->admin();
        $this->configureEmail();

        $this->actingAs($admin)
            ->getJson('/api/v1/admin/email-settings')
            ->assertOk()
            ->assertJsonPath('data.has_password', true)
            ->assertJsonMissingPath('data.smtp_password');

        // A real handshake against a refused port must fail before save.
        $this->actingAs($admin)
            ->patchJson('/api/v1/admin/email-settings', [
                'office_email' => 'office@cityvets.org',
                'smtp_host' => '127.0.0.1',
                'smtp_port' => 1,
                'smtp_encryption' => 'tls',
                'smtp_username' => 'office@cityvets.org',
                'smtp_password' => 'app-password',
                'smtp_from_name' => 'City Veterinary Office',
                'smtp_enabled' => true,
                'verify' => true,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['smtp_host']);

        $this->assertDatabaseMissing('settings', ['key' => 'smtp_host', 'value' => '127.0.0.1']);
    }

    public function test_saved_office_configuration_is_shared_with_the_default_mailer(): void
    {
        Mail::fake();
        $this->configureEmail('smtp.shared-mail.test', 587);

        app(EmailConfigurationService::class)->applySavedConfiguration();

        $this->assertSame(EmailConfigurationService::MAILER, config('mail.default'));
        $this->assertSame('smtp', config('mail.default'));
        $this->assertSame('smtp.shared-mail.test', config('mail.mailers.smtp.host'));
        $this->assertSame(587, config('mail.mailers.smtp.port'));
        $this->assertSame('office@cityvets.org', config('mail.from.address'));
    }

    public function test_example_and_sample_accounts_are_identified_as_not_real(): void
    {
        Setting::updateOrCreate(['key' => 'smtp_host'], ['value' => 'smtp.gmail.com']);
        Setting::updateOrCreate(['key' => 'smtp_port'], ['value' => '587']);
        Setting::updateOrCreate(['key' => 'smtp_encryption'], ['value' => 'tls']);
        Setting::updateOrCreate(['key' => 'smtp_username'], ['value' => 'samplekylleuser@gmail.com']);
        Setting::updateOrCreate(['key' => 'smtp_enabled'], ['value' => '1']);
        app(SettingsService::class)->saveOfficeProfile(['office_email' => 'cvo@example.gov.ph']);
        Cache::flush();

        $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/email-settings')
            ->assertOk()
            ->assertJsonPath('data.configured', false)
            ->assertJsonPath('data.requires_real_account', true)
            ->assertJsonPath('data.office_email_placeholder', true)
            ->assertJsonPath('data.smtp_username_placeholder', true)
            ->assertJsonPath('data.placeholder_fields', ['office_email', 'smtp_username']);
    }

    public function test_placeholder_accounts_cannot_be_saved_as_the_office_mailbox(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)
            ->patchJson('/api/v1/admin/email-settings', [
                'office_email' => 'cvo@example.gov.ph',
                'smtp_host' => 'smtp.gmail.com',
                'smtp_port' => 587,
                'smtp_encryption' => 'tls',
                'smtp_username' => 'cvo@cityvets.org',
                'smtp_password' => 'app-password',
                'smtp_from_name' => 'City Veterinary Office',
                'smtp_enabled' => true,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['office_email']);

        $this->actingAs($admin)
            ->patchJson('/api/v1/admin/email-settings', [
                'office_email' => 'cvo@cityvets.org',
                'smtp_host' => 'smtp.gmail.com',
                'smtp_port' => 587,
                'smtp_encryption' => 'tls',
                'smtp_username' => 'samplekylleuser@gmail.com',
                'smtp_password' => 'app-password',
                'smtp_from_name' => 'City Veterinary Office',
                'smtp_enabled' => true,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['smtp_username']);

        $this->assertDatabaseMissing('settings', ['key' => 'smtp_host', 'value' => 'smtp.gmail.com']);
    }

    public function test_the_test_email_endpoint_uses_the_real_delivery_path(): void
    {
        Mail::fake();
        $admin = $this->admin();
        $this->configureEmail();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/email-settings/test', [
                'office_email' => 'office@cityvets.org',
                'smtp_host' => 'smtp.example.test',
                'smtp_port' => 587,
                'smtp_encryption' => 'tls',
                'smtp_username' => 'office@cityvets.org',
                'smtp_from_name' => 'City Veterinary Office',
            ])
            ->assertOk()
            ->assertJsonPath('data.recipient', 'office@cityvets.org');

        $this->assertDatabaseHas('email_delivery_logs', [
            'type' => EmailDeliveryLog::TYPE_TEST,
            'status' => EmailDeliveryLog::STATUS_SENT,
        ]);
        $this->assertDatabaseHas('activity_logs', ['action' => 'email_settings_tested']);
    }
}
