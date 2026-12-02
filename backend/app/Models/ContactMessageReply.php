<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One reply a staff member sent to a public contact message.
 *
 * A failed reply is kept (with its error) rather than discarded: the text a
 * staff member wrote is still work product, it stays visible in the history,
 * and the delivery log gives them a retry path.
 *
 * @property int $id
 * @property int $contact_message_id
 * @property int|null $user_id
 * @property string $subject
 * @property string $body
 * @property string $status
 * @property string|null $error
 * @property Carbon|null $sent_at
 */
class ContactMessageReply extends Model
{
    public const STATUS_SENDING = 'sending';

    public const STATUS_SENT = 'sent';

    public const STATUS_FAILED = 'failed';

    protected $fillable = [
        'contact_message_id',
        'user_id',
        'subject',
        'body',
        'status',
        'error',
        'sent_at',
    ];

    protected function casts(): array
    {
        return [
            'sent_at' => 'datetime',
        ];
    }

    public function contactMessage(): BelongsTo
    {
        return $this->belongsTo(ContactMessage::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class)->withTrashed();
    }
}
