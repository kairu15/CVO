<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class BackupSet extends Model
{
    public const TYPE_FULL = 'full';

    public const TYPE_DATABASE = 'database';

    public const TYPE_FILES = 'files';

    public const STATUS_PENDING = 'pending';

    public const STATUS_RUNNING = 'running';

    public const STATUS_COMPLETED = 'completed';

    public const STATUS_VERIFIED = 'verified';

    public const STATUS_FAILED = 'failed';

    public const STATUS_RESTORING = 'restoring';

    public const STATUS_RESTORED = 'restored';

    protected $fillable = [
        'set_id', 'type', 'status', 'disk', 'path', 'size_bytes', 'checksum',
        'encrypted', 'kept', 'manifest', 'uploaded_targets', 'trigger',
        'created_by', 'error', 'started_at', 'completed_at', 'verified_at',
    ];

    protected function casts(): array
    {
        return [
            'encrypted' => 'boolean',
            'kept' => 'boolean',
            'manifest' => 'array',
            'uploaded_targets' => 'array',
            'started_at' => 'datetime',
            'completed_at' => 'datetime',
            'verified_at' => 'datetime',
        ];
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by')->withTrashed();
    }
}
