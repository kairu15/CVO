<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Application Name
    |--------------------------------------------------------------------------
    |
    | This value is the name of your application, which will be used when the
    | framework needs to place the application's name in a notification or
    | other UI elements where an application name needs to be displayed.
    |
    */

    'name' => env('APP_NAME', 'Laravel'),

    /*
    |--------------------------------------------------------------------------
    | Application Environment
    |--------------------------------------------------------------------------
    |
    | This value determines the "environment" your application is currently
    | running in. This may determine how you prefer to configure various
    | services the application utilizes. Set this in your ".env" file.
    |
    */

    'env' => env('APP_ENV', 'production'),

    /*
    |--------------------------------------------------------------------------
    | Application Debug Mode
    |--------------------------------------------------------------------------
    |
    | When your application is in debug mode, detailed error messages with
    | stack traces will be shown on every error that occurs within your
    | application. If disabled, a simple generic error page is shown.
    |
    */

    'debug' => (bool) env('APP_DEBUG', false),

    /*
    |--------------------------------------------------------------------------
    | Application URL
    |--------------------------------------------------------------------------
    |
    | This URL is used by the console to properly generate URLs when using
    | the Artisan command line tool. You should set this to the root of
    | the application so that it's available within Artisan commands.
    |
    */

    'url' => env('APP_URL', 'http://localhost'),

    /*
    |--------------------------------------------------------------------------
    | Frontend URL
    |--------------------------------------------------------------------------
    |
    | The SPA origin. Emailed links (email verification, password reset and
    | account setup) are built against this. Laravel 13's framework default is
    | http://localhost:3000, which is not this app's Vite dev port, so it is
    | pinned here to the same default the compose stack uses.
    |
    */

    /*
    | FRONTEND_URL wins, but a loopback origin can never be right while
    | APP_URL is public: that combination emailed
    | http://localhost:5173/verify-email?token=… to recipients, a link only
    | the server itself can resolve, so every verification and password-reset
    | link looked broken on a phone or any other machine. Without
    | FRONTEND_URL the public APP_URL is used, and only a genuinely local
    | install keeps the Vite dev port.
    */

    'frontend_url' => (static function (): string {
        $loopback = ['', 'localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]'];
        $host = static fn (string $url): string => strtolower((string) parse_url($url, PHP_URL_HOST));

        $frontend = rtrim((string) env('FRONTEND_URL', ''), '/');
        $app = rtrim((string) env('APP_URL', ''), '/');
        $appIsPublic = ! in_array($host($app), $loopback, true);

        if ($frontend !== '' && ! (in_array($host($frontend), $loopback, true) && $appIsPublic)) {
            return $frontend;
        }

        return $appIsPublic ? $app : 'http://localhost:5173';
    })(),

    /*
    |--------------------------------------------------------------------------
    | Application Timezone
    |--------------------------------------------------------------------------
    |
    | Here you may specify the default timezone for your application, which
    | will be used by the PHP date and date-time functions. The timezone
    | is set to "UTC" by default as it is suitable for most use cases.
    |
    | Asia/Manila: this is a Philippine LGU system — "midnight" boundaries
    | (e.g. the registration "New" flag expiry) must mean Philippine
    | midnight, not UTC's 8 AM.
    |
    */

    'timezone' => env('APP_TIMEZONE', 'Asia/Manila'),

    /*
    |--------------------------------------------------------------------------
    | Application Locale Configuration
    |--------------------------------------------------------------------------
    |
    | The application locale determines the default locale that will be used
    | by Laravel's translation / localization methods. This option can be
    | set to any locale for which you plan to have translation strings.
    |
    */

    'locale' => env('APP_LOCALE', 'en'),

    'fallback_locale' => env('APP_FALLBACK_LOCALE', 'en'),

    'faker_locale' => env('APP_FAKER_LOCALE', 'en_US'),

    /*
    |--------------------------------------------------------------------------
    | Encryption Key
    |--------------------------------------------------------------------------
    |
    | This key is utilized by Laravel's encryption services and should be set
    | to a random, 32 character string to ensure that all encrypted values
    | are secure. You should do this prior to deploying the application.
    |
    */

    'cipher' => 'AES-256-CBC',

    'key' => env('APP_KEY'),

    'previous_keys' => [
        ...array_filter(
            explode(',', (string) env('APP_PREVIOUS_KEYS', ''))
        ),
    ],

    /*
    |--------------------------------------------------------------------------
    | Maintenance Mode Driver
    |--------------------------------------------------------------------------
    |
    | These configuration options determine the driver used to determine and
    | manage Laravel's "maintenance mode" status. The "cache" driver will
    | allow maintenance mode to be controlled across multiple machines.
    |
    | Supported drivers: "file", "cache", "array"
    |
    */

    'maintenance' => [
        'driver' => env('APP_MAINTENANCE_DRIVER', 'file'),
        'store' => env('APP_MAINTENANCE_STORE', 'database'),
    ],

];
