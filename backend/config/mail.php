<?php

/*
|--------------------------------------------------------------------------
| SMTP credentials, read once and normalised
|--------------------------------------------------------------------------
|
| Gmail is the office's mail provider, and two details there are the usual
| reason an otherwise correct configuration still fails:
|
|   * An App password is DISPLAYED as four groups of four characters. The
|     spaced form is rejected ("535 ... Username and Password not
|     accepted"), so the spaces are stripped here.
|   * The From address must be the authenticated account itself, or Gmail
|     answers 550 for the whole message. A blank MAIL_FROM_ADDRESS (or a
|     sample/placeholder one) therefore falls back to MAIL_USERNAME.
|
*/

$smtpUsername = trim((string) env('MAIL_USERNAME', ''));
$smtpPassword = trim((string) env('MAIL_PASSWORD', ''));

if (preg_match('/^(?:[A-Za-z0-9]{4}\s+){3}[A-Za-z0-9]{4}$/', $smtpPassword) === 1) {
    $smtpPassword = (string) preg_replace('/\s+/', '', $smtpPassword);
}

// MAIL_SCHEME is the Laravel 11+ name; MAIL_ENCRYPTION is what older
// deployments (and most Gmail instructions) still use. Accept both, so
// MAIL_ENCRYPTION=tls on port 587 and MAIL_ENCRYPTION=ssl on port 465 behave
// as expected instead of quietly using plain SMTP.
$mailScheme = env('MAIL_SCHEME');

if (! $mailScheme) {
    $mailScheme = match (mb_strtolower(trim((string) env('MAIL_ENCRYPTION', '')))) {
        'ssl', 'smtps' => 'smtps',
        'tls', 'starttls' => 'smtp',
        default => null,
    };
}

$fromAddress = trim((string) env('MAIL_FROM_ADDRESS', ''));

if ($fromAddress === '' || preg_match('/@example\.(com|org|net|gov\.ph)$/i', $fromAddress) === 1) {
    if (str_contains($smtpUsername, '@')) {
        $fromAddress = $smtpUsername;
    }
}

if ($fromAddress === '') {
    $fromAddress = 'hello@example.com';
}

return [

    /*
    |--------------------------------------------------------------------------
    | Default Mailer
    |--------------------------------------------------------------------------
    |
    | This option controls the default mailer that is used to send all email
    | messages unless another mailer is explicitly specified when sending
    | the message. All additional mailers can be configured within the
    | "mailers" array. Examples of each type of mailer are provided.
    |
    */

    'default' => env('MAIL_MAILER', 'log'),

    /*
    |--------------------------------------------------------------------------
    | Mailer Configurations
    |--------------------------------------------------------------------------
    |
    | Here you may configure all of the mailers used by your application plus
    | their respective settings. Several examples have been configured for
    | you and you are free to add your own as your application requires.
    |
    | Laravel supports a variety of mail "transport" drivers that can be used
    | when delivering an email. You may specify which one you're using for
    | your mailers below. You may also add additional mailers if needed.
    |
    | Supported: "smtp", "sendmail", "mailgun", "ses", "ses-v2",
    |            "postmark", "resend", "log", "array",
    |            "failover", "roundrobin"
    |
    */

    'mailers' => [

        'smtp' => [
            'transport' => 'smtp',
            'scheme' => $mailScheme,
            'url' => env('MAIL_URL'),
            'host' => env('MAIL_HOST', '127.0.0.1'),
            'port' => env('MAIL_PORT', 2525),
            'username' => $smtpUsername !== '' ? $smtpUsername : null,
            'password' => $smtpPassword !== '' ? $smtpPassword : null,
            // Bounded on purpose: null waits for the platform default, which
            // turns a blocked outbound port into a minute of hanging requests
            // before it fails. 15s surfaces the real cause quickly.
            'timeout' => (int) env('MAIL_TIMEOUT', 15),
            'local_domain' => env('MAIL_EHLO_DOMAIN', parse_url((string) env('APP_URL', 'http://localhost'), PHP_URL_HOST)),
        ],

        'ses' => [
            'transport' => 'ses',
        ],

        'postmark' => [
            'transport' => 'postmark',
            // 'message_stream_id' => env('POSTMARK_MESSAGE_STREAM_ID'),
            // 'client' => [
            //     'timeout' => 5,
            // ],
        ],

        'resend' => [
            'transport' => 'resend',
        ],

        'sendmail' => [
            'transport' => 'sendmail',
            'path' => env('MAIL_SENDMAIL_PATH', '/usr/sbin/sendmail -bs -i'),
        ],

        'log' => [
            'transport' => 'log',
            'channel' => env('MAIL_LOG_CHANNEL'),
        ],

        'array' => [
            'transport' => 'array',
        ],

        'failover' => [
            'transport' => 'failover',
            'mailers' => [
                'smtp',
                'log',
            ],
            'retry_after' => 60,
        ],

        'roundrobin' => [
            'transport' => 'roundrobin',
            'mailers' => [
                'ses',
                'postmark',
            ],
            'retry_after' => 60,
        ],

    ],

    /*
    |--------------------------------------------------------------------------
    | Global "From" Address
    |--------------------------------------------------------------------------
    |
    | You may wish for all emails sent by your application to be sent from
    | the same address. Here you may specify a name and address that is
    | used globally for all emails that are sent by your application.
    |
    */

    'from' => [
        'address' => $fromAddress,
        'name' => env('MAIL_FROM_NAME', env('APP_NAME', 'Laravel')),
    ],

];
