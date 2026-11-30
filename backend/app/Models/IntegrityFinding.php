<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class IntegrityFinding extends Model
{
    public const SEVERITIES = ['info', 'warning', 'critical'];

    protected $fillable = [
        'fingerprint', 'check_name', 'severity', 'title', 'detail', 'context',
        'occurrences', 'first_seen_at', 'last_seen_at', 'reviewed_at', 'reviewed_by',
    ];

    protected function casts(): array
    {
        return [
            'context' => 'array',
            'first_seen_at' => 'datetime',
            'last_seen_at' => 'datetime',
            'reviewed_at' => 'datetime',
        ];
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by')->withTrashed();
    }
}
