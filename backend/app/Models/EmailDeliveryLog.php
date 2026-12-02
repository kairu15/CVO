<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One real email delivery attempt. A row is written BEFORE the transport is
 * called and updated with the outcome, so a process that dies mid-send still
 * leaves evidence that an attempt happened.
 *
 * @property int $id
 * @property int|null $contact_message_id
 * @property int|null $contact_message_reply_id
 * @property string $type
 * @property string $recipient
 * @property string|null $subject
 * @property string $status
 * @property string|null $error
 * @property int $attempt
 * @property Carbon $attempted_at
 * @property Carbon|null $sent_at
 */
class EmailDeliveryLog extends Model
{
    public const TYPE_OFFICE_NOTIFICATION = 'office_notification';

    public const TYPE_VISITOR_ACKNOWLEDGMENT = 'visitor_acknowledgment';

    public const TYPE_STAFF_REPLY = 'staff_reply';

    public const TYPE_TEST = 'test';

    public const STATUS_SENDING = 'sending';

    public const STATUS_SENT = 'sent';

    public const STATUS_FAILED = 'failed';

    protected $fillable = [
        'contact_message_id',
        'contact_message_reply_id',
        'type',
        'recipient',
        'subject',
        'status',
        'error',
        'attempt',
        'attempted_at',
        'sent_at',
    ];

    protected function casts(): array
    {
        return [
            'attempted_at' => 'datetime',
            'sent_at' => 'datetime',
        ];
    }

    public function contactMessage(): BelongsTo
    {
        return $this->belongsTo(ContactMessage::class);
    }

    public function reply(): BelongsTo
    {
        return $this->belongsTo(ContactMessageReply::class, 'contact_message_reply_id');
    }
}
