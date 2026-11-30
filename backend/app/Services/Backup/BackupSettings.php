<?php

namespace App\Services\Backup;

use App\Models\Setting;

/**
 * Admin-editable backup policy, with environment/config fallbacks.
 *
 * The passphrase is deliberately NOT part of this table or class. It remains
 * environment-only and is never echoed back; the UI sees only "set"/"not set".
 */
class BackupSettings
{
    public const KEYS = [
        'backup_schedule_enabled',
        'backup_keep_daily',
        'backup_keep_weekly',
        'backup_keep_monthly',
        'backup_disks',
        'backup_full_cron',
        'backup_database_cron',
    ];

    /**
     * @return array<string, mixed>
     */
    public function values(): array
    {
        $saved = [];
        try {
            $saved = Setting::query()->whereIn('key', self::KEYS)->pluck('value', 'key')->all();
        } catch (\Throwable) {
            // During an early migration the settings table may not exist yet.
        }

        $disks = $saved['backup_disks'] ?? implode(',', (array) config('cvo.backup.disks', ['local']));
        if (is_string($disks)) {
            $disks = json_decode($disks, true) ?: explode(',', $disks);
        }

        return [
            'schedule_enabled' => filter_var($saved['backup_schedule_enabled'] ?? config('cvo.backup.schedule_enabled', true), FILTER_VALIDATE_BOOL),
            'keep_daily' => max(1, (int) ($saved['backup_keep_daily'] ?? config('cvo.backup.retention.daily', 7))),
            'keep_weekly' => max(0, (int) ($saved['backup_keep_weekly'] ?? config('cvo.backup.retention.weekly', 4))),
            'keep_monthly' => max(0, (int) ($saved['backup_keep_monthly'] ?? config('cvo.backup.retention.monthly', 12))),
            'disks' => array_values(array_unique(array_merge(['local'], array_map('trim', (array) $disks)))),
            'full_cron' => (string) (($saved['backup_full_cron'] ?? '') ?: config('cvo.backup.full_cron', '0 2 * * *')),
            'database_cron' => (string) (($saved['backup_database_cron'] ?? '') ?: config('cvo.backup.database_cron', '0 */6 * * *')),
        ];
    }

    public function enabled(): bool
    {
        return (bool) $this->values()['schedule_enabled'];
    }

    /**
     * @return array{daily:int,weekly:int,monthly:int,floor:int}
     */
    public function retention(): array
    {
        $values = $this->values();

        return [
            'daily' => $values['keep_daily'],
            'weekly' => $values['keep_weekly'],
            'monthly' => $values['keep_monthly'],
            'floor' => (int) config('cvo.backup.retention.floor', 3),
        ];
    }

    /**
     * @return list<string>
     */
    public function disks(): array
    {
        return $this->values()['disks'];
    }

    /**
     * @param  array<string, mixed>  $values
     */
    public function save(array $values): void
    {
        foreach (self::KEYS as $key) {
            if (! array_key_exists($key, $values)) {
                continue;
            }

            $value = is_array($values[$key])
                ? json_encode(array_values($values[$key]))
                : ((bool) $values[$key] ? '1' : '0');
            if (is_int($values[$key])) {
                $value = (string) $values[$key];
            }
            if (is_string($values[$key])) {
                $value = $values[$key];
            }
            Setting::updateOrCreate(['key' => $key], ['value' => $value]);
        }
    }
}
