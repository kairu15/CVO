<?php

namespace App\Services;

use App\Mail\ContactMessageAcknowledgment;
use App\Mail\ContactMessageReceived;
use App\Mail\ContactMessageReplyMail;
use App\Mail\EmailConfigurationTest;
use App\Models\ContactMessage;
use App\Models\ContactMessageReply;
use App\Models\EmailDeliveryLog;
use Illuminate\Mail\Mailable;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use RuntimeException;

/**
 * Every outgoing office email goes through this service, so the delivery log
 * can never disagree with what was actually attempted.
 *
 * The callers deliberately do not wrap these methods in try/catch for the
 * PUBLIC contact endpoint: a failure is recorded and returned, not thrown, so
 * a message is still saved when SMTP is down. Staff-facing reply/test calls
 * inspect the returned log's status and surface it in the UI.
 */
class EmailDeliveryService
{
    public function __construct(private readonly EmailConfigurationService $configuration) {}

    public function sendOfficeNotification(ContactMessage $message): EmailDeliveryLog
    {
        $office = $this->configuration->officeEmail();
        $subject = 'CVO website inquiry'.($message->subject ? ': '.$message->subject : '');

        $log = $this->startLog(
            $message,
            null,
            EmailDeliveryLog::TYPE_OFFICE_NOTIFICATION,
            $office ?? 'Not configured',
            $subject,
        );

        if ($office === null) {
            return $this->fail($log, 'The office email is not configured. Set it in Settings → Email Configuration.');
        }

        if (! $this->configuration->enabled()) {
            return $this->fail($log, 'Email delivery is disabled in Settings → Email Configuration.');
        }

        return $this->attempt($log, new ContactMessageReceived($message), $office);
    }

    public function sendAcknowledgment(ContactMessage $message): EmailDeliveryLog
    {
        $office = $this->configuration->officeEmail();
        $subject = 'We received your message — City Veterinary Office';

        $log = $this->startLog(
            $message,
            null,
            EmailDeliveryLog::TYPE_VISITOR_ACKNOWLEDGMENT,
            $message->email,
            $subject,
        );

        if ($office === null) {
            return $this->fail($log, 'The office email is not configured.');
        }

        if (! $this->configuration->enabled()) {
            return $this->fail($log, 'Email delivery is disabled in Settings → Email Configuration.');
        }

        return $this->attempt(
            $log,
            new ContactMessageAcknowledgment($message, $office, $this->configuration->fromName()),
            $message->email,
        );
    }

    /**
     * Send a staff reply and update the reply's own status atomically with the
     * delivery log. A failure preserves the reply text and its error.
     */
    public function sendReply(ContactMessageReply $reply): EmailDeliveryLog
    {
        $message = $reply->contactMessage;
        $office = $this->configuration->officeEmail();

        $log = $this->startLog(
            $message,
            $reply,
            EmailDeliveryLog::TYPE_STAFF_REPLY,
            $message->email,
            $reply->subject,
        );

        if ($office === null || ! $this->configuration->enabled()) {
            $error = $office === null
                ? 'The office email is not configured.'
                : 'Email delivery is disabled in Settings → Email Configuration.';

            $reply->update([
                'status' => ContactMessageReply::STATUS_FAILED,
                'error' => $error,
            ]);

            return $this->fail($log, $error);
        }

        $log = $this->attempt(
            $log,
            new ContactMessageReplyMail(
                $message,
                $reply->subject,
                $reply->body,
                $office,
                $this->configuration->fromName(),
            ),
            $message->email,
        );

        $reply->update($log->status === EmailDeliveryLog::STATUS_SENT
            ? ['status' => ContactMessageReply::STATUS_SENT, 'sent_at' => now(), 'error' => null]
            : ['status' => ContactMessageReply::STATUS_FAILED, 'error' => $log->error]);

        return $log;
    }

    /**
     * Retry ONE failed delivery. The original failed row is kept; the retry is
     * a new row with an incremented attempt number, which leaves an honest
     * history instead of rewriting the failure away.
     */
    public function retry(EmailDeliveryLog $log): EmailDeliveryLog
    {
        $message = $log->contactMessage;

        if ($message === null) {
            throw new RuntimeException('This delivery attempt is no longer linked to a message.');
        }

        if ($log->type === EmailDeliveryLog::TYPE_STAFF_REPLY) {
            $reply = $log->reply;

            if ($reply === null) {
                throw new RuntimeException('The reply linked to this delivery attempt no longer exists.');
            }

            return $this->sendReply($reply);
        }

        if ($log->type === EmailDeliveryLog::TYPE_OFFICE_NOTIFICATION) {
            return $this->sendOfficeNotification($message);
        }

        if ($log->type === EmailDeliveryLog::TYPE_VISITOR_ACKNOWLEDGMENT) {
            return $this->sendAcknowledgment($message);
        }

        throw new RuntimeException('This delivery attempt cannot be retried.');
    }

    /**
     * Send a real test email using the form values, without saving them.
     *
     * @param  array<string, mixed>  $override
     */
    public function sendTest(array $override): EmailDeliveryLog
    {
        $office = trim((string) ($override['office_email'] ?? $this->configuration->officeEmail() ?? ''));
        $recipient = trim((string) ($override['test_recipient'] ?? '')) ?: $office;

        $log = $this->startLog(
            null,
            null,
            EmailDeliveryLog::TYPE_TEST,
            $recipient !== '' ? $recipient : 'Not configured',
            'CVO email configuration test',
        );

        if ($recipient === '') {
            return $this->fail($log, 'Enter the office email address that should receive the test.');
        }

        try {
            $this->configuration->applyRuntimeConfig($override);
            // Same sending path as Forgot Password: the default mailer, with
            // the shared SMTP configuration applied above.
            Mail::to($recipient)
                ->send(new EmailConfigurationTest($this->configuration->fromName()));

            return $this->markSent($log);
        } catch (\Throwable $error) {
            // The administrator sees one actionable sentence; the full
            // transport message is redacted and logged here instead.
            Log::warning('Test email delivery failed.', [
                'delivery_log_id' => $log->id,
                'error' => EmailConfigurationService::redact($error->getMessage()),
            ]);

            return $this->fail($log, EmailConfigurationService::friendlyError($error->getMessage()));
        }
    }

    private function startLog(
        ?ContactMessage $message,
        ?ContactMessageReply $reply,
        string $type,
        string $recipient,
        ?string $subject,
    ): EmailDeliveryLog {
        $attempt = 1;

        if ($message !== null) {
            $attempt = 1 + EmailDeliveryLog::query()
                ->where('contact_message_id', $message->id)
                ->where('type', $type)
                ->count();
        }

        return EmailDeliveryLog::create([
            'contact_message_id' => $message?->id,
            'contact_message_reply_id' => $reply?->id,
            'type' => $type,
            'recipient' => $recipient,
            'subject' => $subject,
            'status' => EmailDeliveryLog::STATUS_SENDING,
            'attempt' => $attempt,
            'attempted_at' => now(),
        ]);
    }

    private function attempt(EmailDeliveryLog $log, Mailable $mailable, string $recipient): EmailDeliveryLog
    {
        try {
            // Re-read the saved config for EVERY attempt: an admin may have
            // corrected the password in another tab since the last failure.
            $this->configuration->applyRuntimeConfig();

            // Same sending path as Forgot Password: the default mailer, with
            // the shared SMTP configuration applied above.
            Mail::to($recipient)->send($mailable);

            return $this->markSent($log);
        } catch (\Throwable $error) {
            Log::warning('Office email delivery failed.', [
                'delivery_log_id' => $log->id,
                'contact_message_id' => $log->contact_message_id,
                'type' => $log->type,
                'error' => EmailConfigurationService::redact($error->getMessage()),
            ]);

            // The inbox shows a short reason with the retry button; the full
            // transport text stays in the log above, never with credentials.
            return $this->fail($log, EmailConfigurationService::friendlyError($error->getMessage()));
        }
    }

    private function markSent(EmailDeliveryLog $log): EmailDeliveryLog
    {
        $log->update([
            'status' => EmailDeliveryLog::STATUS_SENT,
            'error' => null,
            'sent_at' => now(),
        ]);

        return $log->refresh();
    }

    private function fail(EmailDeliveryLog $log, string|\Throwable $error): EmailDeliveryLog
    {
        $message = $error instanceof \Throwable ? $error->getMessage() : $error;

        $log->update([
            'status' => EmailDeliveryLog::STATUS_FAILED,
            'error' => mb_substr(trim($message) ?: 'Unknown delivery error.', 0, 2000),
        ]);

        return $log->refresh();
    }
}
