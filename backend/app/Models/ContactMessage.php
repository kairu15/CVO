<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Carbon;

/**
 * One public contact-form submission and its inbox state.
 *
 * The row is written before any email is attempted: the inbox is the source
 * of truth, and an SMTP outage must never lose a visitor's inquiry. Delivery
 * outcomes live in EmailDeliveryLog rows so staff can see what failed and
 * retry it without fabricating a second message.
 *
 * @property int $id
 * @property string $name
 * @property string $email
 * @property string|null $phone
 * @property string|null $subject
 * @property string $message
 * @property Carbon|null $handled_at
 * @property string $status
 * @property Carbon|null $read_at
 * @property Carbon|null $archived_at
 * @property Carbon|null $last_replied_at
 * @property int $reply_count
 * @property string|null $submission_token
 * @property string|null $ip_hash
 * @property Carbon $created_at
 */
class ContactMessage extends Model
{
    public const STATUS_UNREAD = 'unread';

    public const STATUS_READ = 'read';

    public const STATUS_ARCHIVED = 'archived';

    public const STATUSES = [
        self::STATUS_UNREAD,
        self::STATUS_READ,
        self::STATUS_ARCHIVED,
    ];

    protected $fillable = [
        'name',
        'email',
        'phone',
        'subject',
        'message',
        'handled_at',
        'status',
        'read_at',
        'archived_at',
        'last_replied_at',
        'reply_count',
        'submission_token',
        'ip_hash',
    ];

    protected function casts(): array
    {
        return [
            'handled_at' => 'datetime',
            'read_at' => 'datetime',
            'archived_at' => 'datetime',
            'last_replied_at' => 'datetime',
        ];
    }

    public function replies(): HasMany
    {
        return $this->hasMany(ContactMessageReply::class)->latest('id');
    }

    public function emailLogs(): HasMany
    {
        return $this->hasMany(EmailDeliveryLog::class)->latest('id');
    }

    /** The most recent attempt to notify the office — the list's delivery chip. */
    public function latestOfficeLog(): HasOne
    {
        // Do NOT combine `ofMany()` with this type constraint: Laravel
        // constructs that eager-load SQL with contradictory
        // `contact_message_id is null / is not null` predicates, which made
        // the relation null even when a failed office notification existed.
        // A plain ordered hasOne picks the newest row per message during
        // eager loading and matches the lazy relation exactly.
        return $this->hasOne(EmailDeliveryLog::class)
            ->where('type', EmailDeliveryLog::TYPE_OFFICE_NOTIFICATION)
            ->orderByDesc('id');
    }

    /** Messages still in the working inbox (unread + read). */
    public function scopeActive($query)
    {
        return $query->where('status', '!=', self::STATUS_ARCHIVED);
    }

    public function markRead(): void
    {
        if ($this->archived_at !== null) {
            return;
        }

        $this->forceFill([
            'status' => self::STATUS_READ,
            'read_at' => $this->read_at ?? now(),
            'handled_at' => $this->handled_at ?? now(),
        ])->save();
    }

    public function markUnread(): void
    {
        if ($this->archived_at !== null) {
            return;
        }

        $this->forceFill([
            'status' => self::STATUS_UNREAD,
            'read_at' => null,
        ])->save();
    }

    public function archive(): void
    {
        $this->forceFill([
            'status' => self::STATUS_ARCHIVED,
            'archived_at' => now(),
            'read_at' => $this->read_at ?? now(),
        ])->save();
    }

    public function unarchive(): void
    {
        $this->forceFill([
            'status' => self::STATUS_READ,
            'archived_at' => null,
            'read_at' => $this->read_at ?? now(),
        ])->save();
    }

    public function recordReply(): void
    {
        $this->forceFill([
            'reply_count' => $this->reply_count + 1,
            'last_replied_at' => now(),
            'status' => self::STATUS_READ,
            'read_at' => $this->read_at ?? now(),
            'handled_at' => $this->handled_at ?? now(),
        ])->save();
    }
}
