<?php

namespace App\Services;

use App\Models\ContactMessage;
use App\Models\ContactMessageReply;
use App\Models\EmailDeliveryLog;
use App\Models\User;
use App\Support\Like;
use App\Support\Pagination;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;

/**
 * The administrative contact inbox: filters, read/archive state, reply
 * history, and retryable delivery logs. It deliberately has no delete path —
 * an inquiry is a record of what a member of the public told the office, so it
 * is archived, never erased.
 */
class ContactInboxService
{
    public const FILTER_INBOX = 'inbox';

    public const FILTER_UNREAD = 'unread';

    public const FILTER_READ = 'read';

    public const FILTER_ARCHIVED = 'archived';

    public const FILTER_ALL = 'all';

    /** @var list<string> */
    public const FILTERS = [
        self::FILTER_INBOX,
        self::FILTER_UNREAD,
        self::FILTER_READ,
        self::FILTER_ARCHIVED,
        self::FILTER_ALL,
    ];

    public function __construct(
        private readonly EmailDeliveryService $deliveries,
        private readonly AuditLogger $audit,
    ) {}

    /**
     * @param  array<string, mixed>  $filters
     * @return array{data: list<array<string, mixed>>, meta: array<string, mixed>}
     */
    public function paginate(array $filters): array
    {
        $status = (string) ($filters['status'] ?? self::FILTER_INBOX);

        if (! in_array($status, self::FILTERS, true)) {
            $status = self::FILTER_INBOX;
        }

        $query = ContactMessage::query()
            ->with('latestOfficeLog')
            ->withCount([
                'emailLogs as failed_deliveries' => fn (Builder $q) => $q->where('status', EmailDeliveryLog::STATUS_FAILED),
            ])
            ->orderByDesc('created_at')
            ->orderByDesc('id');

        $this->applyStatus($query, $status);

        $search = trim((string) ($filters['search'] ?? ''));

        if ($search !== '') {
            $pattern = Like::contains($search);

            $query->where(function (Builder $group) use ($pattern): void {
                $group->whereRaw('LOWER(name) LIKE ?', [$pattern])
                    ->orWhereRaw('LOWER(email) LIKE ?', [$pattern])
                    ->orWhereRaw("LOWER(COALESCE(subject, '')) LIKE ?", [$pattern])
                    ->orWhereRaw('LOWER(message) LIKE ?', [$pattern]);
            });
        }

        if (! empty($filters['from'])) {
            $query->whereDate('created_at', '>=', $filters['from']);
        }

        if (! empty($filters['to'])) {
            $query->whereDate('created_at', '<=', $filters['to']);
        }

        if (($filters['delivery'] ?? null) === 'failed') {
            $query->whereHas('emailLogs', fn (Builder $q) => $q->where('status', EmailDeliveryLog::STATUS_FAILED));
        }

        $paginator = $query->paginate(
            Pagination::perPage($filters['per_page'] ?? null),
            ['*'],
            'page',
            max(1, (int) ($filters['page'] ?? 1)),
        );

        return [
            'data' => collect($paginator->items())->map(fn (ContactMessage $message): array => $this->summary($message))->all(),
            'meta' => $this->meta($paginator),
        ];
    }

    public function counts(): array
    {
        $counts = ContactMessage::query()
            ->selectRaw("SUM(CASE WHEN status = 'unread' THEN 1 ELSE 0 END) AS unread")
            ->selectRaw("SUM(CASE WHEN status = 'read' THEN 1 ELSE 0 END) AS read_count")
            ->selectRaw("SUM(CASE WHEN status = 'archived' THEN 1 ELSE 0 END) AS archived")
            ->selectRaw("SUM(CASE WHEN status <> 'archived' THEN 1 ELSE 0 END) AS inbox")
            ->selectRaw('COUNT(*) AS total')
            ->first();

        return [
            'inbox' => (int) ($counts->inbox ?? 0),
            'unread' => (int) ($counts->unread ?? 0),
            'read' => (int) ($counts->read_count ?? 0),
            'archived' => (int) ($counts->archived ?? 0),
            'total' => (int) ($counts->total ?? 0),
        ];
    }

    /**
     * Open one message, marking it read as a side effect of being opened.
     *
     * @return array<string, mixed>
     */
    public function show(ContactMessage $message, User $actor): array
    {
        $wasUnread = $message->status === ContactMessage::STATUS_UNREAD;

        $message->markRead();
        $message->load(['replies.user', 'emailLogs']);

        if ($wasUnread) {
            $this->audit->log($actor, 'contact_message_read', $message, ['source' => 'inbox_open']);
        }

        return $this->detail($message);
    }

    public function setStatus(ContactMessage $message, string $status, User $actor): ContactMessage
    {
        $before = $message->status;

        match ($status) {
            ContactMessage::STATUS_UNREAD => $message->markUnread(),
            ContactMessage::STATUS_READ => $message->markRead(),
            ContactMessage::STATUS_ARCHIVED => $message->archive(),
            default => null,
        };

        if ($before !== $message->status) {
            $action = match ($status) {
                ContactMessage::STATUS_ARCHIVED => 'contact_message_archived',
                ContactMessage::STATUS_UNREAD => 'contact_message_unread',
                default => 'contact_message_read',
            };

            $this->audit->log($actor, $action, $message, [
                'from' => $before,
                'to' => $message->status,
            ]);
        }

        return $message->refresh();
    }

    /**
     * Create the reply row and attempt delivery. The row survives a failed
     * send, so the written reply and its error are both visible in history.
     *
     * @param  array{subject?: string|null, body: string}  $values
     * @return array{reply: ContactMessageReply, log: EmailDeliveryLog}
     */
    public function reply(ContactMessage $message, User $actor, array $values): array
    {
        $subject = trim((string) ($values['subject'] ?? ''));

        if ($subject === '') {
            $subject = 'Re: '.($message->subject ?: 'Your message to the City Veterinary Office');
        }

        $reply = DB::transaction(function () use ($message, $actor, $subject, $values): ContactMessageReply {
            $reply = $message->replies()->create([
                'user_id' => $actor->id,
                'subject' => mb_substr($subject, 0, 255),
                'body' => $values['body'],
                'status' => ContactMessageReply::STATUS_SENDING,
            ]);

            $message->recordReply();

            return $reply;
        });

        $log = $this->deliveries->sendReply($reply);

        $this->audit->log($actor, 'contact_message_replied', $message, [
            'reply_id' => $reply->id,
            'delivery_status' => $log->status,
        ]);

        return ['reply' => $reply->refresh(), 'log' => $log];
    }

    /**
     * Retry a failed delivery and audit the administrative action. A test
     * delivery is not retryable here because it is not tied to a message.
     */
    public function retry(EmailDeliveryLog $log, User $actor): EmailDeliveryLog
    {
        if ($log->status !== EmailDeliveryLog::STATUS_FAILED) {
            abort(422, 'Only a failed delivery can be retried.');
        }

        if (! in_array($log->type, [
            EmailDeliveryLog::TYPE_OFFICE_NOTIFICATION,
            EmailDeliveryLog::TYPE_VISITOR_ACKNOWLEDGMENT,
            EmailDeliveryLog::TYPE_STAFF_REPLY,
        ], true)) {
            abort(422, 'This delivery cannot be retried.');
        }

        $retry = $this->deliveries->retry($log);

        $this->audit->log($actor, 'contact_message_delivery_retried', $log->contactMessage, [
            'delivery_log_id' => $log->id,
            'retry_log_id' => $retry->id,
            'type' => $log->type,
            'status' => $retry->status,
        ]);

        return $retry;
    }

    /**
     * @return array<string, mixed>
     */
    public function summary(ContactMessage $message): array
    {
        return [
            'id' => $message->id,
            'name' => $message->name,
            'email' => $message->email,
            'phone' => $message->phone,
            'subject' => $message->subject ?: 'No subject',
            'preview' => mb_substr(trim(preg_replace('/\s+/', ' ', $message->message)), 0, 180),
            'status' => $message->status,
            'reply_count' => (int) $message->reply_count,
            'created_at' => $message->created_at->toIso8601String(),
            'last_replied_at' => $message->last_replied_at?->toIso8601String(),
            'delivery_status' => $message->latestOfficeLog?->status,
            'failed_deliveries' => (int) ($message->failed_deliveries ?? 0),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function detail(ContactMessage $message): array
    {
        return [
            ...$this->summary($message),
            'message' => $message->message,
            'read_at' => $message->read_at?->toIso8601String(),
            'archived_at' => $message->archived_at?->toIso8601String(),
            'replies' => $message->replies->map(fn (ContactMessageReply $reply): array => [
                'id' => $reply->id,
                'subject' => $reply->subject,
                'body' => $reply->body,
                'status' => $reply->status,
                'error' => $reply->error,
                'sent_at' => $reply->sent_at?->toIso8601String(),
                'created_at' => $reply->created_at->toIso8601String(),
                'sent_by' => $reply->user?->name,
            ])->all(),
            'deliveries' => $message->emailLogs->map(fn (EmailDeliveryLog $log): array => [
                'id' => $log->id,
                'type' => $log->type,
                'recipient' => $log->recipient,
                'subject' => $log->subject,
                'status' => $log->status,
                'error' => $log->error,
                'attempt' => $log->attempt,
                'attempted_at' => $log->attempted_at->toIso8601String(),
                'sent_at' => $log->sent_at?->toIso8601String(),
                'retryable' => $log->status === EmailDeliveryLog::STATUS_FAILED
                    && in_array($log->type, [
                        EmailDeliveryLog::TYPE_OFFICE_NOTIFICATION,
                        EmailDeliveryLog::TYPE_VISITOR_ACKNOWLEDGMENT,
                        EmailDeliveryLog::TYPE_STAFF_REPLY,
                    ], true),
            ])->all(),
        ];
    }

    private function applyStatus(Builder $query, string $status): void
    {
        match ($status) {
            self::FILTER_UNREAD => $query->where('status', ContactMessage::STATUS_UNREAD),
            self::FILTER_READ => $query->where('status', ContactMessage::STATUS_READ),
            self::FILTER_ARCHIVED => $query->where('status', ContactMessage::STATUS_ARCHIVED),
            self::FILTER_ALL => null,
            default => $query->where('status', '!=', ContactMessage::STATUS_ARCHIVED),
        };
    }

    /**
     * @return array<string, mixed>
     */
    private function meta(LengthAwarePaginator $paginator): array
    {
        $counts = $this->counts();

        return [
            ...$counts,
            // `total` drives the shared pagination footer, so it is the
            // CURRENT FILTER's count; `all` keeps the unfiltered total that
            // the counts endpoint also reports.
            'total' => $paginator->total(),
            'all' => $counts['total'],
            'current_page' => $paginator->currentPage(),
            'last_page' => $paginator->lastPage(),
            'per_page' => $paginator->perPage(),
            'total_filtered' => $paginator->total(),
        ];
    }
}
