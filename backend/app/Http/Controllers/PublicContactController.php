<?php

namespace App\Http\Controllers;

use App\Http\Requests\StoreContactMessageRequest;
use App\Models\ContactMessage;
use App\Services\EmailDeliveryService;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/**
 * The public contact form (`POST /public/contact`).
 *
 * Every valid submission is STORED before any email is attempted. The record
 * survives a mailer outage, and the inbox is the office's source of truth.
 * Delivery failures are logged and retryable — they never fail this request.
 *
 * Duplicate protection is a browser-generated submission token plus a unique
 * index. A retry after a lost response returns the same confirmation without
 * creating a second inquiry, and without sending a second set of emails.
 */
class PublicContactController extends Controller
{
    public function __construct(private readonly EmailDeliveryService $deliveries) {}

    public function store(StoreContactMessageRequest $request): JsonResponse
    {
        $validated = $request->validated();
        unset($validated['website']);

        $token = $validated['submission_token']
            ?? hash('sha256', implode('|', [
                mb_strtolower($validated['email']),
                $validated['subject'] ?? '',
                $validated['message'],
                (string) $request->ip(),
                (string) floor(time() / 600),
            ]));

        unset($validated['submission_token']);

        $existing = ContactMessage::query()->where('submission_token', $token)->first();

        if ($existing !== null) {
            return $this->confirmation($existing, duplicate: true);
        }

        try {
            $message = DB::transaction(fn (): ContactMessage => ContactMessage::create([
                ...$validated,
                'submission_token' => $token,
                'ip_hash' => hash_hmac('sha256', (string) $request->ip(), (string) config('app.key')),
                'status' => ContactMessage::STATUS_UNREAD,
            ]));
        } catch (QueryException $error) {
            // Two tabs (or a retry racing the original) can pass the lookup
            // together; the unique index decides, and the loser answers with
            // the winner's confirmation instead of a 500.
            $winner = ContactMessage::query()->where('submission_token', $token)->first();

            if ($winner !== null) {
                return $this->confirmation($winner, duplicate: true);
            }

            throw $error;
        }

        // Deliberately outside the transaction and never wrapped in a throw:
        // a failed SMTP attempt returns a failed log, not an exception that
        // could roll back the saved message.
        $this->deliveries->sendOfficeNotification($message);
        $this->deliveries->sendAcknowledgment($message);

        return $this->confirmation($message, duplicate: false);
    }

    /**
     * The same confirmation for a new message and an idempotent retry. It says
     * the message was received; it does not claim an email was delivered,
     * because SMTP may have failed and the inbox still holds the message.
     */
    private function confirmation(ContactMessage $message, bool $duplicate): JsonResponse
    {
        return response()->json([
            'data' => [
                'message' => 'Thank you — your message has been received. The office will get back to you through the contact details you provided.',
                'reference' => 'CVO-'.str_pad((string) $message->id, 6, '0', STR_PAD_LEFT),
                'duplicate' => $duplicate,
            ],
        ], Response::HTTP_CREATED);
    }
}
