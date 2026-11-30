<?php

namespace App\Support;

use App\Models\ActivityLog;

/**
 * Canonical hashing for the tamper-evident audit trail.
 *
 * Each row commits to its own content and the previous row's hash. The
 * canonical form is deliberately explicit (not `json_encode($model)`) so a
 * future column or cast cannot silently change old hashes. Sensitive values
 * are already masked by AuditLogger before they reach this class.
 *
 * The chain is only evidence, not prevention: someone with database access can
 * rewrite the whole chain. The latest head is copied into every encrypted
 * backup manifest (and optionally off-server), which is what makes a quiet
 * full-chain rewrite detectable.
 */
class AuditHashChain
{
    /** First-link marker; a null prev_hash is treated as this value. */
    public const GENESIS = 'cvo-audit-genesis-v1';

    /**
     * @param  array<string, mixed>  $row
     */
    public static function hash(array $row, ?string $previousHash): string
    {
        return hash('sha256', ($previousHash ?? self::GENESIS)."\n".self::payload($row));
    }

    /**
     * Stable, versioned payload. Arrays are key-sorted recursively; null and
     * empty strings stay distinct because the database does.
     *
     * @param  array<string, mixed>  $row
     */
    public static function payload(array $row): string
    {
        $values = [
            'v' => 1,
            'id' => isset($row['id']) ? (int) $row['id'] : null,
            'actor_id' => isset($row['actor_id']) ? (int) $row['actor_id'] : null,
            'actor_name' => $row['actor_name'] ?? null,
            'actor_email' => $row['actor_email'] ?? null,
            'actor_role' => $row['actor_role'] ?? null,
            'action' => $row['action'] ?? null,
            'target_type' => $row['target_type'] ?? null,
            'target_id' => isset($row['target_id']) ? (int) $row['target_id'] : null,
            'ip_address' => $row['ip_address'] ?? null,
            'user_agent' => $row['user_agent'] ?? null,
            'context' => self::normalize($row['context'] ?? null),
            'old_values' => self::normalize($row['old_values'] ?? null),
            'new_values' => self::normalize($row['new_values'] ?? null),
            'created_at' => self::timestamp($row['created_at'] ?? null),
        ];

        return json_encode($values, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }

    /**
     * @param  array<string, mixed>  $row
     */
    public static function fromModel(ActivityLog $log, ?string $previousHash): string
    {
        $row = $log->getAttributes();

        // json columns are cast to arrays by the model; use those values so the
        // hash matches the verifier reading the model rather than raw JSON text.
        $row['context'] = $log->context;
        $row['old_values'] = $log->old_values;
        $row['new_values'] = $log->new_values;

        return self::hash($row, $previousHash);
    }

    /**
     * @return array<string, mixed>|null
     */
    private static function normalize(mixed $value): mixed
    {
        if (is_string($value)) {
            $decoded = json_decode($value, true);
            if (json_last_error() === JSON_ERROR_NONE) {
                $value = $decoded;
            }
        }

        if (! is_array($value)) {
            return $value;
        }

        ksort($value);

        foreach ($value as $key => $item) {
            $value[$key] = self::normalize($item);
        }

        return $value;
    }

    private static function timestamp(mixed $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        if ($value instanceof \DateTimeInterface) {
            return $value->format('Y-m-d H:i:s');
        }

        return (string) $value;
    }
}
