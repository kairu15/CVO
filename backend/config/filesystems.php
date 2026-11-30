<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Default Filesystem Disk
    |--------------------------------------------------------------------------
    |
    | Here you may specify the default filesystem disk that should be used
    | by the framework. The "local" disk, as well as a variety of cloud
    | based disks are available to your application for file storage.
    |
    */

    'default' => env('FILESYSTEM_DISK', 'local'),

    /*
    |--------------------------------------------------------------------------
    | Filesystem Disks
    |--------------------------------------------------------------------------
    |
    | Below you may configure as many filesystem disks as necessary, and you
    | may even configure multiple disks for the same driver. Examples for
    | most supported storage drivers are configured here for reference.
    |
    | Supported drivers: "local", "ftp", "sftp", "s3"
    |
    */

    'disks' => [

        'local' => [
            'driver' => 'local',
            'root' => storage_path('app/private'),
            'serve' => true,
            'throw' => false,
            'report' => false,
        ],

        'public' => [
            'driver' => 'local',
            'root' => storage_path('app/public'),
            'url' => rtrim(env('APP_URL', 'http://localhost'), '/').'/storage',
            'visibility' => 'public',
            'throw' => false,
            'report' => false,
        ],

        /*
         * Secure uploads (item 8): user images live OUTSIDE the public
         * webroot on this private disk. `serve => true` registers the
         * framework's storage route for this disk — but with 'private'
         * visibility, Illuminate\Filesystem\ServeFile only releases a file
         * to a request carrying a valid SIGNED URL, so access is granted
         * exclusively through short-lived signed URLs generated per request
         * in the API resources. root is storage/app/private/secure — never
         * linked into public/ by storage:link.
         */
        'secure' => [
            'driver' => 'local',
            'root' => storage_path('app/private/secure'),
            'serve' => true,
            'url' => rtrim(env('APP_URL', 'http://localhost:8005'), '/').'/secure-files',
            'visibility' => 'private',
            'throw' => false,
            'report' => false,
        ],

        /*
         * Encrypted backup sets. On production this path is its own named
         * volume (backup_storage), deliberately separate from db_data so a
         * database restore cannot overwrite the backups it may need.
         */
        'backups' => [
            'driver' => 'local',
            'root' => storage_path('app/backups'),
            'throw' => true,
        ],

        's3' => [
            'driver' => 's3',
            'key' => env('AWS_ACCESS_KEY_ID'),
            'secret' => env('AWS_SECRET_ACCESS_KEY'),
            'region' => env('AWS_DEFAULT_REGION'),
            'bucket' => env('AWS_BUCKET'),
            'url' => env('AWS_URL'),
            'endpoint' => env('AWS_ENDPOINT'),
            'use_path_style_endpoint' => env('AWS_USE_PATH_STYLE_ENDPOINT', false),
            'throw' => false,
            'report' => false,
        ],

    ],

    /*
    |--------------------------------------------------------------------------
    | Symbolic Links
    |--------------------------------------------------------------------------
    |
    | Here you may configure the symbolic links that will be created when the
    | `storage:link` Artisan command is executed. The array keys should be
    | the locations of the links and the values should be their targets.
    |
    */

    'links' => [
        public_path('storage') => storage_path('app/public'),
    ],

];
