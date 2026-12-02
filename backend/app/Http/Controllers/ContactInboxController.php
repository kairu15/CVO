<?php

namespace App\Http\Controllers;

use App\Http\Requests\ContactInboxRequest;
use App\Http\Requests\ReplyContactMessageRequest;
use App\Http\Requests\UpdateContactMessageStatusRequest;
use App\Models\ContactMessage;
use App\Models\EmailDeliveryLog;
use App\Services\ContactInboxService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Authorized staff inbox for public contact messages.
 *
 * Every route is gated by the `manage_contact_messages` capability at the
 * route AND in each FormRequest. There is deliberately no DELETE endpoint:
 * archiving is the strongest action available, so a message cannot be
 * destroyed through the API.
 */
class ContactInboxController extends Controller
{
    public function __construct(private readonly ContactInboxService $inbox) {}

    public function index(ContactInboxRequest $request): JsonResponse
    {
        return response()->json($this->inbox->paginate($request->validated()));
    }

    public function counts(): JsonResponse
    {
        return response()->json(['data' => $this->inbox->counts()]);
    }

    public function show(Request $request, ContactMessage $contactMessage): JsonResponse
    {
        return response()->json([
            'data' => $this->inbox->show($contactMessage, $request->user()),
        ]);
    }

    public function status(UpdateContactMessageStatusRequest $request, ContactMessage $contactMessage): JsonResponse
    {
        $message = $this->inbox->setStatus(
            $contactMessage,
            (string) $request->validated()['status'],
            $request->user(),
        );

        return response()->json([
            'data' => $this->inbox->summary($message),
        ]);
    }

    public function reply(ReplyContactMessageRequest $request, ContactMessage $contactMessage): JsonResponse
    {
        $result = $this->inbox->reply(
            $contactMessage,
            $request->user(),
            $request->validated(),
        );

        $reply = $result['reply'];
        $log = $result['log'];

        return response()->json([
            'data' => [
                'id' => $reply->id,
                'subject' => $reply->subject,
                'body' => $reply->body,
                'status' => $reply->status,
                'error' => $reply->error,
                'sent_at' => $reply->sent_at?->toIso8601String(),
                'delivery' => [
                    'id' => $log->id,
                    'status' => $log->status,
                    'error' => $log->error,
                ],
            ],
            'message' => $log->status === EmailDeliveryLog::STATUS_SENT
                ? 'Reply sent through the office mailbox.'
                : 'The reply was saved, but email delivery failed. You can retry it from the delivery history.',
        ], Response::HTTP_CREATED);
    }

    public function retry(Request $request, EmailDeliveryLog $emailDeliveryLog): JsonResponse
    {
        $log = $this->inbox->retry($emailDeliveryLog, $request->user());

        return response()->json([
            'data' => [
                'id' => $log->id,
                'status' => $log->status,
                'error' => $log->error,
                'attempt' => $log->attempt,
                'sent_at' => $log->sent_at?->toIso8601String(),
            ],
            'message' => $log->status === EmailDeliveryLog::STATUS_SENT
                ? 'Email delivered.'
                : 'The retry failed. Check the SMTP configuration and try again.',
        ]);
    }
}
