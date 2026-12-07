<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One security-relevant event: who did what, to what, from where, when.
 *
 * Written exclusively through App\Services\AuditLogger — which only ever
 * INSERTs — and read through the admin-only activity log endpoint. There is
 * deliberately no update or delete path anywhere in the application.
 *
 * `old_values` / `new_values` hold ONLY the fields that changed, masked the
 * same way the UI masks them (App\Support\SensitiveMask): a create has no
 * old_values, a delete no new_values.
 *
 * `actor_role` is snapshotted at write time on purpose: role changes are
 * themselves audited events, so a historical row must not change meaning
 * after the fact.
 *
 * @property int $id
 * @property int|null $actor_id
 * @property string|null $actor_role
 * @property string $action
 * @property string|null $target_type
 * @property int|null $target_id
 * @property string|null $ip_address
 * @property string|null $user_agent
 * @property array<string, mixed>|null $context
 * @property array<string, mixed>|null $old_values
 * @property array<string, mixed>|null $new_values
 * @property Carbon $created_at
 */
class ActivityLog extends Model
{
    /**
     * Every action the application writes. The AuditLogger validates against
     * this list, so a typo fails loudly instead of writing an unqueryable row.
     *
     * @var list<string>
     */
    public const ACTIONS = [
        // Authentication lifecycle
        'login',
        'logout',
        'logout_all',
        'failed_login',
        'account_locked',
        'access_denied',
        'token_issued',

        // Password lifecycle
        'password_changed',
        'password_reset_requested',
        'password_reset_completed',

        // Authorization changes
        'role_changed',
        'technician_assigned',

        // Account lifecycle (admin User Management)
        'user_created',
        'user_invited',
        'user_updated',
        'user_deactivated',
        'user_reactivated',
        'user_deleted',
        'setup_link_resent',
        'verification_email_sent',
        'email_verified',
        'sessions_revoked',

        // System administration
        'settings_updated',
        'reference_data_updated',
        'permissions_updated',
        'email_settings_updated',
        'email_settings_tested',

        // Public contact inbox
        'contact_message_read',
        'contact_message_unread',
        'contact_message_archived',
        'contact_message_replied',
        'contact_message_delivery_retried',

        // Animal master list (Animal Type → Classification)
        'animal_type_created',
        'animal_type_updated',
        'animal_type_deleted',
        'animal_classification_created',
        'animal_classification_updated',
        'animal_classification_deleted',

        // Record CRUD (subject of item 7's coverage)
        'beneficiary_created',
        'beneficiary_updated',
        'beneficiary_deleted',
        'beneficiary_restored',
        'beneficiary_purged',
        'archive_purge_expired',
        'dispersal_created',
        'dispersal_updated',
        'dispersal_deleted',
        // Ownership chain — one animal whose owner changes over time. Each
        // service call (`AnimalDispersalService`) writes exactly ONE row here,
        // so a handover and its audit entry cannot disagree about what
        // happened.
        'animal_created',
        'animal_updated',
        'animal_deleted',
        'animal_photo_uploaded',
        'animal_photo_deleted',
        'dispersal_recorded',
        're_dispersal_recorded',
        'pass_on_recorded',
        'return_recorded',
        'dispersal_event_voided',
        'monitoring_created',
        'monitoring_updated',
        'monitoring_deleted',
        'monitoring_accepted',
        'monitoring_moa_updated',
        'field_visit_created',
        'field_visit_updated',
        'field_visit_deleted',
        'field_visit_photo_uploaded',
        'field_visit_photo_deleted',
        // Feature 1 — the server re-derived a visit's on-site verdict, and
        // the technician's justification for an off-site visit.
        'field_visit_verification',
        'field_visit_verification_note',
        'health_record_created',
        'health_record_updated',
        'health_record_deleted',
        'health_record_photo_uploaded',
        'vaccination_created',
        'vaccination_updated',
        'vaccination_deleted',
        'vaccination_rescheduled',
        'vaccination_photo_uploaded',
        'case_note_created',
        'case_note_updated',
        'case_note_deleted',
        'case_note_update_added',
        'case_note_photo_uploaded',

        // Generic model verbs — used by App\Models\Concerns\Auditable for
        // models with no bespoke action name (and for restores, which never
        // had one).
        'created',
        'updated',
        'deleted',
        'restored',

        // File uploads (item 8)
        'file_uploaded',
        'file_deleted',

        // Data in and data out (item 8 — system-wide audit trail)
        'exported',
        'imported',

        // Feature 3 — the spatial cluster scan and its human review.
        'cluster_alert_created',
        'cluster_alert_reviewed',

        // Backup, recovery and evidence integrity.
        'backup_created',
        'backup_verified',
        'backup_failed',
        'backup_uploaded',
        'backup_uploaded_remote',
        'backup_exported_usb',
        'backup_restored',
        'backup_deleted',
        'backup_settings_updated',
        'integrity_check',
        'integrity_reviewed',
    ];

    public const UPDATED_AT = null;

    protected $fillable = [
        'actor_id',
        'actor_name',
        'actor_email',
        'actor_role',
        'action',
        'target_type',
        'target_id',
        'ip_address',
        'user_agent',
        'context',
        'old_values',
        'new_values',
        'prev_hash',
        'row_hash',
    ];

    protected function casts(): array
    {
        return [
            'context' => 'array',
            'old_values' => 'array',
            'new_values' => 'array',
            'created_at' => 'datetime',
        ];
    }

    /**
     * Actor identity as it is today, including deactivated accounts. Rows
     * also carry the name/email/role snapshotted at write time, so a renamed
     * or deleted account never rewrites history.
     */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id')->withTrashed();
    }

    /**
     * Append-only is a property of the model, not just a convention in the
     * controller: there is no update or delete path anywhere in the app.
     * Database-level restrictions, where deployed, are an additional layer.
     */
    protected static function booted(): void
    {
        static::updating(function (): never {
            throw new \RuntimeException('Audit log rows are immutable.');
        });

        static::deleting(function (): never {
            throw new \RuntimeException('Audit log rows are immutable.');
        });
    }
}
