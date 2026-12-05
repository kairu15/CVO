<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Database\Factories\UserFactory;
use App\Models\Concerns\Auditable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

#[Fillable(['name', 'username', 'email', 'phone', 'address', 'password', 'role', 'notification_preferences', 'avatar_path', 'created_by'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, HasApiTokens, Notifiable, SoftDeletes, Auditable;

    /**
     * Accounts have bespoke action names for the moments the trail singles
     * out (an invite is not a plain create; a role change is an update; the
     * deactivate/reactivate pair maps to soft delete/restore), so the trait's
     * generic resolution is overridden here.
     */
    protected function auditActionFor(string $event, array $oldValues, array $newValues): ?string
    {
        if ($event === 'updated'
            && ($oldValues['role'] ?? null) !== ($newValues['role'] ?? null)) {
            return 'role_changed';
        }

        return match ($event) {
            'deleted' => 'user_deactivated',
            'restored' => 'user_reactivated',
            default => $this->resolveAuditAction($event, $oldValues, $newValues),
        };
    }

    /**
     * The account-activity modal reads previous/new role straight off the
     * row, exactly as it did when the service wrote them by hand.
     *
     * @param  array<string, mixed>  $oldValues
     * @param  array<string, mixed>  $newValues
     * @return array<string, mixed>
     */
    protected function auditContextFor(string $event, array $oldValues, array $newValues): array
    {
        if ($event === 'updated'
            && ($oldValues['role'] ?? null) !== ($newValues['role'] ?? null)) {
            return [
                'previous_role' => $oldValues['role'] ?? null,
                'new_role' => $newValues['role'] ?? null,
            ];
        }

        if ($event === 'created') {
            return ['role' => $this->role];
        }

        return [];
    }

    /**
     * Every role the CVO system recognises.
     *
     * There is no `farmer` role: beneficiaries are program records the admin
     * manages, not login accounts. Every account is a staff account, created
     * by an administrator — new rows always carry an explicit role, so there
     * is deliberately no default. There is no separate `doctor` role either:
     * the technician covers the field work AND the clinical record-keeping
     * (health records, case notes, vaccination oversight).
     *
     * @var list<string>
     */
    public const ROLES = ['admin', 'technician'];

    /**
     * Roles an administrator may assign from the User Management screen.
     *
     * @var list<string>
     */
    public const STAFF_ROLES = ['admin', 'technician'];

    /**
     * Presence resolved for this instance ahead of time (a whole page is
     * primed in two queries by App\Support\Presence::prime). Transient: null
     * means "not resolved yet, ask the rule".
     */
    public ?bool $presenceCache = null;

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'last_login_at' => 'datetime',
            'last_seen_at' => 'datetime',
            'last_logout_at' => 'datetime',
            'notification_preferences' => 'array',
            // Per-account recent search terms, one list per search bar.
            // See App\Services\SearchHistoryService.
            'search_history' => 'array',
            'password' => 'hashed',
        ];
    }

    /**
     * Is this account signed in and active right now?
     *
     * The rule itself lives in App\Support\Presence — this is only the
     * model-side door to it, so no caller can invent a second definition.
     * Account status (active/deactivated) is separate: a deactivated account
     * is never online.
     */
    public function isOnline(): bool
    {
        return $this->presenceCache ?? \App\Support\Presence::isOnline($this);
    }

    /**
     * Accounts that are online right now (the SQL half of the same rule).
     *
     * @param  \Illuminate\Database\Eloquent\Builder<User>  $query
     */
    public function scopeOnline(\Illuminate\Database\Eloquent\Builder $query): void
    {
        \App\Support\Presence::onlineConstraints($query);
    }

    /**
     * @param  \Illuminate\Database\Eloquent\Builder<User>  $query
     */
    public function scopeOffline(\Illuminate\Database\Eloquent\Builder $query): void
    {
        \App\Support\Presence::offlineConstraints($query);
    }

    /**
     * The administrator who created this account (User Management's invite
     * trail). Null for seeded accounts and any row predating the trail;
     * withTrashed because the creator may already be deactivated — the fact
     * survives them.
     */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by')->withTrashed();
    }

    /**
     * The single live email-verification token, if one has been issued.
     * Eager-loadable so the Users table does not run one query per row.
     */
    public function emailVerificationToken(): HasOne
    {
        return $this->hasOne(EmailVerificationToken::class);
    }

    /**
     * verified / pending / expired — derived from the verification stamp and
     * the live token, never a second status column that could drift.
     */
    public function verificationStatus(): string
    {
        if ($this->email_verified_at !== null) {
            return 'verified';
        }

        $token = $this->relationLoaded('emailVerificationToken')
            ? $this->emailVerificationToken
            : $this->emailVerificationToken()->first();

        return $token !== null && $token->expires_at->isFuture() ? 'pending' : 'expired';
    }

    public function projects(): HasMany
    {
        return $this->hasMany(Project::class);
    }

    /**
     * The permission keys granted to this account's role.
     *
     * @return list<string>
     */
    public function permissions(): array
    {
        return Permission::keysForRole($this->role);
    }

    /**
     * Whether this account's role holds a capability. The single gate the
     * Policies, middleware and FormRequests use — backed by the
     * role_permissions matrix an administrator edits, rather than role
     * string comparisons scattered through the code.
     *
     * Row-level SCOPE (all / assigned / own) is NOT decided here: a grant
     * says what a role may do in principle, the Policies still decide which
     * rows.
     */
    public function hasPermission(string $key): bool
    {
        return in_array($key, $this->permissions(), true);
    }

    /**
     * URL of the profile photo, or null when the account has none (the UI
     * falls back to initials).
     *
     * Item 8: avatars live on the private `secure` disk and are served
     * through short-lived signed URLs, not a guessable public path.
     * Root-relative (App\Support\SecureMedia) so the browser resolves them
     * against its own origin — the SPA may be reached through a tunnel or
     * staging domain where an APP_URL-absolute URL would never load.
     */
    protected function avatarUrl(): \Illuminate\Database\Eloquent\Casts\Attribute
    {
        return \Illuminate\Database\Eloquent\Casts\Attribute::get(
            fn () => $this->avatar_path !== null
                ? \App\Support\SecureMedia::temporaryUrl(
                    $this->avatar_path,
                    now()->addMinutes((int) config('security.signed_url_minutes', 30)),
                )
                : null,
        );
    }

    /**
     * Password reset links point at the SPA's reset page, which completes
     * the flow via POST /api/v1/reset-password (item 3). The emailed URL
     * carries the raw token once; the broker stores only its hash.
     */
    public function sendPasswordResetNotification($token): void
    {
        $this->notify(new \Illuminate\Auth\Notifications\ResetPassword($token));
    }

    /**
     * Beneficiaries this account is assigned to monitor (technician role).
     */
    public function assignedBeneficiaries(): HasMany
    {
        return $this->hasMany(Beneficiary::class, 'technician_id');
    }

    /**
     * Whether this account wants a notification category. A missing key means
     * on, so rolling this out never silently stops an existing user's alerts;
     * only an explicit false suppresses delivery.
     */
    public function wantsNotificationCategory(string $category): bool
    {
        return (bool) (($this->notification_preferences ?? [])[$category] ?? true);
    }

    /**
     * Clinical health records this account authored (technician role).
     */
    public function authoredHealthRecords(): HasMany
    {
        return $this->hasMany(HealthRecord::class, 'doctor_id');
    }

    /**
     * Case notes this account wrote (technician role).
     */
    public function authoredCaseNotes(): HasMany
    {
        return $this->hasMany(CaseNote::class, 'doctor_id');
    }
}
