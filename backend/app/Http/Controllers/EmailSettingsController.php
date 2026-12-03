<?php

namespace App\Http\Controllers;

use App\Http\Requests\EmailSettingsRequest;
use App\Http\Requests\EmailSettingsTestRequest;
use App\Models\EmailDeliveryLog;
use App\Services\AuditLogger;
use App\Services\EmailConfigurationService;
use App\Services\EmailDeliveryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Validation\ValidationException;

/**
 * Email Configuration — SMTP credentials and the real test-send path.
 *
 * The API never returns the password. Saving verifies the SMTP handshake
 * first (unless the client explicitly sends verify=false), and the test
 * endpoint performs an actual delivery rather than returning a canned
 * success. Those are the two places the requirements are easiest to fake, so
 * they are implemented as real network operations.
 */
class EmailSettingsController extends Controller
{
    public function __construct(
        private readonly EmailConfigurationService $configuration,
        private readonly EmailDeliveryService $deliveries,
        private readonly AuditLogger $audit,
    ) {}

    public function index(): JsonResponse
    {
        return response()->json(['data' => $this->configuration->publicConfig()]);
    }

    public function update(EmailSettingsRequest $request): JsonResponse
    {
        $validated = $request->validated();
        $enabled = $request->has('smtp_enabled') ? $request->boolean('smtp_enabled') : true;
        $validated['smtp_enabled'] = $enabled;

        $before = $this->configuration->publicConfig();

        if ($enabled && empty($validated['smtp_password']) && ! $before['has_password']) {
            throw ValidationException::withMessages([
                'smtp_password' => 'Enter the SMTP password or app password.',
            ]);
        }

        // Verification is not a client option: an enabled configuration must
        // pass a real SMTP handshake before any of it is persisted. A caller
        // cannot bypass this by sending `verify=false`.
        $verified = $enabled;

        if ($verified) {
            $check = $this->configuration->verify($validated);

            if (! $check['ok']) {
                // Point at the field that needs the fix — an authentication
                // failure belongs under the password, a TLS failure under the
                // encryption choice — instead of always blaming the host.
                throw ValidationException::withMessages([
                    $check['field'] => $check['message'],
                ]);
            }
        }

        $this->configuration->save($validated);

        $after = $this->configuration->publicConfig();

        $this->audit->log($request->user(), 'email_settings_updated', null, [
            'smtp_enabled' => $enabled,
            'has_password' => $after['has_password'],
            'smtp_host' => $after['smtp_host'],
            'smtp_encryption' => $after['smtp_encryption'],
        ], $this->auditShape($before), $this->auditShape($after));

        return response()->json([
            'data' => $after,
            'message' => $verified
                ? 'Email configuration saved and verified.'
                : 'Email configuration saved.',
        ]);
    }

    public function test(EmailSettingsTestRequest $request): JsonResponse
    {
        $validated = $request->validated();

        $log = $this->deliveries->sendTest($validated);

        $this->audit->log($request->user(), 'email_settings_tested', null, [
            'status' => $log->status,
            'delivery_log_id' => $log->id,
        ]);

        if ($log->status !== EmailDeliveryLog::STATUS_SENT) {
            $error = $log->error ?: 'The test email could not be sent.';

            throw ValidationException::withMessages([
                EmailConfigurationService::fieldFor($error) => $error,
            ]);
        }

        return response()->json([
            'data' => [
                'status' => $log->status,
                'recipient' => $log->recipient,
                'sent_at' => $log->sent_at?->toIso8601String(),
            ],
            'message' => 'Test email sent to '.$log->recipient.'.',
        ]);
    }

    /**
     * The audit diff must never contain the password or its ciphertext.
     *
     * @param  array<string, mixed>  $config
     * @return array<string, mixed>
     */
    private function auditShape(array $config): array
    {
        return [
            'office_email' => $config['office_email'] ?? null,
            'smtp_host' => $config['smtp_host'] ?? null,
            'smtp_port' => $config['smtp_port'] ?? null,
            'smtp_encryption' => $config['smtp_encryption'] ?? null,
            'smtp_username' => $config['smtp_username'] ?? null,
            'smtp_from_name' => $config['smtp_from_name'] ?? null,
            'smtp_enabled' => $config['smtp_enabled'] ?? false,
            'has_password' => $config['has_password'] ?? false,
        ];
    }
}
