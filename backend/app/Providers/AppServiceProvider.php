<?php

namespace App\Providers;

use App\Services\EmailConfigurationService;
use Illuminate\Auth\Middleware\Authenticate;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\ServiceProvider;
use Illuminate\Validation\Rules\Password;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        //
    }

    public function boot(): void
    {
        Password::defaults(fn () => Password::min(8)->mixedCase()->numbers()->symbols());

        // API-only app: never redirect unauthenticated requests to a web
        // "login" route (which doesn't exist and would 500); always 401.
        Authenticate::redirectUsing(fn () => null);

        // Password reset links point at the SPA's reset page (item 3), not a
        // server-rendered route — this app has no web login form. The emailed
        // URL carries the raw token once; the broker stores only its hash.
        ResetPassword::createUrlUsing(function ($notifiable, string $token): string {
            // Read the config, not env(): with a cached config (every
            // production boot) env() is empty here, so these links silently
            // fell back to localhost:5173. app.frontend_url also refuses to
            // emit a loopback origin when APP_URL is public.
            $frontend = rtrim((string) config('app.frontend_url'), '/');

            return $frontend.'/reset-password?token='.$token.'&email='.urlencode($notifiable->email);
        });

        // One SMTP connection for the whole application. If the administrator
        // has saved an enabled office mailbox, apply it to the SAME default
        // mailer used by Forgot Password and staff email verification. With no
        // saved configuration the existing MAIL_* environment values remain
        // untouched. Migrations/tests can boot before `settings` exists, so a
        // failed lookup must never break application boot.
        try {
            if (Schema::hasTable('settings')) {
                app(EmailConfigurationService::class)->applySavedConfiguration();
            }
        } catch (\Throwable) {
            // Use the environment-backed mail configuration.
        }
    }
}
