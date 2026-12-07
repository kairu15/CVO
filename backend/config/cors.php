<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Cross-Origin Resource Sharing (CORS) Configuration
    |--------------------------------------------------------------------------
    |
    | Restricted to known frontend origins — never use '*' in production.
    | Origins are configured via the CORS_ALLOWED_ORIGINS env variable.
    |
    */

    'paths' => ['api/*', 'sanctum/csrf-cookie'],

    'allowed_methods' => ['*'],

    'allowed_origins' => array_map(
        'trim',
        explode(',', env('CORS_ALLOWED_ORIGINS', 'http://localhost:5173')),
    ),

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['*'],

    // The SPA saves exports through an object URL, so it needs to read the
    // server's filename to keep the report name the admin typed. Without this
    // the browser hides the header and every file falls back to a generic name.
    'exposed_headers' => ['Content-Disposition'],

    'max_age' => 0,

    'supports_credentials' => true,

];
