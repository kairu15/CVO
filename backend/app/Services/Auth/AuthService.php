<?php

namespace App\Services\Auth;

use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\PersonalAccessToken;

class AuthService
{
    public function __construct(
        private readonly AccountLockout $lockout,
        private readonly AuditLogger $audit,
    ) {}

    /**
     * Validate credentials and return the matching user.
     *
     * The identifier may be either an email address or a username.
     *
     * Hardening (items 1, 2, 7): every attempt — success or failure — is
     * audited; failed attempts feed the per-account lockout; and a locked
     * account refuses authentication with 423 BEFORE any credential check.
     *
     * Error messages are DELIBERATELY specific about which half failed:
     * an unknown identifier says so, and a known identifier with the wrong
     * password says so. This trades away user-enumeration protection for a
     * clearer sign-in experience (product decision) — do not collapse the
     * two back into one generic message without revisiting that call.
     *
     * Stateless by design; the controller starts the session (SPA)
     * or issues a token (mobile) afterwards.
     *
     * @throws ValidationException
     */
    public function login(string $identifier, string $password): User
    {
        $identifier = Str::lower(trim($identifier));

        $user = User::query()
            ->where('email', $identifier)
            ->orWhere('username', $identifier)
            ->first();

        if (! $user) {
            // Unknown identifier: the failure is still audited (with no actor
            // — there is no account to attribute it to) but cannot count
            // toward any account's lockout.
            $this->audit->log(null, 'failed_login', User::class, [
                'identifier' => $identifier,
                'reason' => 'unknown_account',
            ]);

            // The audit row is the record of truth; this line is what the
            // Loki dashboard counts (no identifier: it may be a guess).
            Log::warning('auth.failed_login', ['reason' => 'unknown_account']);

            throw ValidationException::withMessages([
                'identifier' => __('No account found with that username or email.'),
            ]);
        }

        // Item 2: refuse BEFORE checking credentials, so a locked account
        // gives no oracle about password correctness during the cooldown.
        $this->lockout->assertNotLocked($user);

        if (! Hash::check($password, $user->password)) {
            $this->lockout->recordFailure($user);

            $this->audit->log($user, 'failed_login', User::class, [
                'reason' => 'bad_password',
            ]);

            Log::warning('auth.failed_login', [
                'reason' => 'bad_password',
                'user_id' => $user->getKey(),
            ]);

            // Keyed to `password` (not `identifier`) so the SPA shows the
            // message against the password input, which is the field that
            // actually needs fixing.
            throw ValidationException::withMessages([
                'password' => __('Incorrect password.'),
            ]);
        }

        $this->lockout->clear($user);

        // Email verification is a hard gate, checked AFTER the password so a
        // wrong password still reports the password. An unverified account
        // was created by an administrator but its owner has not proven they
        // can receive mail at the registered address — it may not sign in.
        if ($user->email_verified_at === null) {
            $this->audit->log($user, 'failed_login', User::class, [
                'reason' => 'email_unverified',
            ]);

            Log::warning('auth.failed_login', [
                'reason' => 'email_unverified',
                'user_id' => $user->getKey(),
            ]);

            throw ValidationException::withMessages([
                'identifier' => __('Verify your email address before signing in. Check your inbox for the verification link, or ask a CVO administrator to resend it.'),
            ]);
        }

        // The fact the User Management table shows per account ("last
        // login"), plus the presence stamp: signing in IS activity, so the
        // account reads Online immediately (see App\Support\Presence).
        // saveQuietly: this is bookkeeping, not a model event the rest of the
        // system should react to.
        $user->forceFill([
            'last_login_at' => now(),
            'last_seen_at' => now(),
        ])->saveQuietly();

        $this->audit->log($user, 'login', User::class);

        return $user;
    }

    /**
     * Issue a personal access token for the user (mobile clients).
     *
     * Item 1: every token carries an absolute `expires_at` (config
     * security.token_absolute); the idle window is enforced on every request
     * by IdleExpiringGuard. Audited as token_issued so the log shows device
     * sessions an account holds.
     */
    public function issueToken(User $user, string $deviceName): string
    {
        $expiresAt = now()->addMinutes(max(1, (int) config('security.token_absolute', 10080)));

        $token = $user->createToken($deviceName, ['*'], $expiresAt)->plainTextToken;

        $this->audit->log($user, 'token_issued', User::class, [
            'device_name' => $deviceName,
        ]);

        return $token;
    }

    /**
     * Revoke the current access token (if any) or log out the session.
     */
    public function logout(User $user, bool $hasSession): void
    {
        $this->markSignedOut($user);

        if ($user->currentAccessToken() instanceof PersonalAccessToken) {
            $user->currentAccessToken()->delete();

            $this->audit->log($user, 'logout', User::class, ['scope' => 'token']);

            return;
        }

        if ($hasSession) {
            Auth::guard('web')->logout();

            $this->audit->log($user, 'logout', User::class, ['scope' => 'session']);
        }
    }

    /**
     * "Log me out everywhere": revoke every personal access token and every
     * cookie session the account holds (item 1).
     *
     * Used by the dedicated logout-all endpoint AND automatically after a
     * password change or reset, so a stolen session/token does not survive a
     * credential change.
     *
     * @return int The number of tokens revoked (sessions are rows in the
     *             `sessions` table; they are deleted, not counted).
     */
    public function logoutEverywhere(User $user): int
    {
        // Presence: sign-out is immediate, not "when the 5-minute window
        // lapses". See markSignedOut().
        $this->markSignedOut($user);

        $revoked = $user->tokens()->delete();

        // Cookie sessions: the database session driver stores rows keyed by
        // session id with a user_id column (see the sessions migration).
        DB::table(config('session.table', 'sessions'))
            ->where('user_id', $user->id)
            ->delete();

        return (int) $revoked;
    }

    /**
     * Stamp the account as signed out.
     *
     * `last_seen_at` is deliberately NOT cleared: the table still wants to
     * say "Last seen 2 d ago" after a sign-out. Presence treats
     * `last_logout_at >= last_seen_at` as offline, so the split timestamps
     * carry both facts with one comparison (App\Support\Presence).
     *
     * saveQuietly: this is presence bookkeeping, not an account edit, so it
     * must not write an audit row or fire model events.
     */
    private function markSignedOut(User $user): void
    {
        $user->forceFill(['last_logout_at' => now()])->saveQuietly();
    }

    /**
     * Invalidate every OTHER session/token, keeping the caller's own alive
     * (item 1: password change). The device that just presented the current
     * password stays signed in; a stolen session on some other device does
     * not. Sanctum's AuthenticateSession middleware independently kills even
     * the current cookie session on password change — belt and braces.
     */
    public function revokeOtherSessions(User $user, ?string $currentSessionId, ?PersonalAccessToken $currentToken): void
    {
        $sessionQuery = DB::table(config('session.table', 'sessions'))
            ->where('user_id', $user->id);

        if ($currentSessionId !== null) {
            $sessionQuery->where('id', '!=', $currentSessionId);
        }

        $sessionQuery->delete();

        $tokenQuery = $user->tokens();

        if ($currentToken !== null) {
            $tokenQuery->where('id', '!=', $currentToken->id);
        }

        $tokenQuery->delete();
    }
}
