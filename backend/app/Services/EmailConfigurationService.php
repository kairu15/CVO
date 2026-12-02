<?php

namespace App\Services;

use App\Models\Setting;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Symfony\Component\Mailer\Transport\Smtp\EsmtpTransport;

/**
 * The office SMTP connection, stored in the existing settings store.
 *
 * The password is encrypted with the application key at rest and is NEVER
 * part of a normal read payload — the API reports `has_password` instead. The
 * service builds a dedicated `office_smtp` mailer at runtime, so the office
 * can switch from Gmail to another provider without a deploy or an .env edit.
 *
 * The office address itself stays in SettingsService (`office_email`): it is
 * the public contact address and the From/Reply-To for every office mail, so
 * duplicating it here would let the public page and the mailer disagree.
 */
class EmailConfigurationService
{
    public const MAILER = 'office_smtp';

    public const ENCRYPTION_TLS = 'tls';

    public const ENCRYPTION_SSL = 'ssl';

    public const ENCRYPTION_NONE = 'none';

    public const ENCRYPTIONS = [
        self::ENCRYPTION_TLS,
        self::ENCRYPTION_SSL,
        self::ENCRYPTION_NONE,
    ];

    /** @var list<string> */
    public const KEYS = [
        'smtp_host',
        'smtp_port',
        'smtp_encryption',
        'smtp_username',
        'smtp_password',
        'smtp_from_name',
        'smtp_enabled',
    ];

    private const CACHE_KEY = 'email.configuration';

    public function __construct(private readonly SettingsService $settings) {}

    /**
     * Safe configuration for the API/UI. There is deliberately no password
     * field and no encrypted value in this shape.
     *
     * @return array<string, mixed>
     */
    public function publicConfig(): array
    {
        $values = $this->values();
        $officeEmail = trim((string) ($this->settings->officeProfile()['office_email'] ?? ''));
        $officePlaceholder = self::isPlaceholderEmail($officeEmail);
        $usernamePlaceholder = trim($values['smtp_username']) !== ''
            && self::isPlaceholderEmail($values['smtp_username']);

        return [
            'office_email' => $officeEmail,
            'smtp_host' => $values['smtp_host'],
            'smtp_port' => (int) $values['smtp_port'],
            'smtp_encryption' => $values['smtp_encryption'],
            'smtp_username' => $values['smtp_username'],
            'smtp_from_name' => $values['smtp_from_name'],
            'smtp_enabled' => $values['smtp_enabled'] === '1',
            'has_password' => $values['smtp_password'] !== '',
            'configured' => $this->isConfigured(),
            // The shipped .env fallbacks are deliberately recognizable
            // sample values. The UI must say so instead of presenting them as
            // a real office account that can receive contact notifications.
            'office_email_placeholder' => $officePlaceholder,
            'smtp_username_placeholder' => $usernamePlaceholder,
            'requires_real_account' => $officePlaceholder || $usernamePlaceholder,
            'placeholder_fields' => array_values(array_filter([
                $officePlaceholder ? 'office_email' : null,
                $usernamePlaceholder ? 'smtp_username' : null,
            ])),
        ];
    }

    /**
     * Whether the system has enough information to attempt a delivery.
     * Authentication is optional for internal relays, so username/password
     * are not required — but a host and a real office address are.
     */
    public function isConfigured(): bool
    {
        $values = $this->values();

        return $values['smtp_enabled'] === '1'
            && trim($values['smtp_host']) !== ''
            && (int) $values['smtp_port'] > 0
            && $this->officeEmail() !== null;
    }

    public function enabled(): bool
    {
        return $this->values()['smtp_enabled'] === '1';
    }

    /**
     * The configured office address, or null when it is blank/placeholder.
     */
    public function officeEmail(): ?string
    {
        $email = trim((string) ($this->settings->officeProfile()['office_email'] ?? ''));

        return self::isPlaceholderEmail($email) ? null : $email;
    }

    /**
     * Reserved/example domains and sample local-parts are NOT a mailbox the
     * office can receive mail at. Treat empty values as placeholder too, so a
     * cleared contact profile cannot be mistaken for a deliverable account.
     */
    public static function isPlaceholderEmail(?string $email): bool
    {
        $email = mb_strtolower(trim((string) $email));

        if ($email === '' || ! str_contains($email, '@')) {
            return true;
        }

        [$local, $domain] = explode('@', $email, 2);

        return in_array($domain, [
            'example.com',
            'example.org',
            'example.net',
            'example.gov.ph',
            'localhost',
        ], true)
            || str_starts_with($local, 'sample')
            || str_starts_with($local, 'example');
    }

    public function fromName(): string
    {
        $name = trim($this->values()['smtp_from_name']);

        return $name !== '' ? $name : 'City Veterinary Office';
    }

    /**
     * Persist a validated subset. A blank password means "keep the stored
     * one"; `clear_password` is the explicit way to remove it.
     *
     * @param  array<string, mixed>  $values
     */
    public function save(array $values): void
    {
        if (array_key_exists('office_email', $values)) {
            $this->settings->saveOfficeProfile(['office_email' => $values['office_email']]);
        }

        foreach (self::KEYS as $key) {
            if ($key === 'smtp_password') {
                continue;
            }

            if (! array_key_exists($key, $values)) {
                continue;
            }

            $value = is_bool($values[$key]) ? ($values[$key] ? '1' : '0') : $values[$key];

            Setting::updateOrCreate(
                ['key' => $key],
                ['value' => $value === null ? null : (string) $value],
            );
        }

        if (! empty($values['clear_password'])) {
            Setting::updateOrCreate(['key' => 'smtp_password'], ['value' => null]);
        } elseif (isset($values['smtp_password']) && trim((string) $values['smtp_password']) !== '') {
            Setting::updateOrCreate(
                ['key' => 'smtp_password'],
                ['value' => Crypt::encryptString((string) $values['smtp_password'])],
            );
        }

        Cache::forget(self::CACHE_KEY);
        Cache::forget('settings.values');
    }

    /**
     * Test a host/port/credentials combination WITHOUT saving it. Returns a
     * short sanitized error for the caller. This is a genuine SMTP handshake,
     * not a pretend success.
     *
     * @param  array<string, mixed>  $override
     * @return array{ok: bool, message: string}
     */
    public function verify(array $override = []): array
    {
        [$host, $port, $encryption, $username, $password] = $this->connection($override);

        if ($host === '' || $port < 1) {
            return ['ok' => false, 'message' => 'Enter the SMTP host and port first.'];
        }

        try {
            $transport = $this->transport($host, $port, $encryption, $username, $password);
            $transport->start();
            $transport->stop();

            return ['ok' => true, 'message' => 'SMTP connection verified.'];
        } catch (\Throwable $error) {
            return [
                'ok' => false,
                'message' => $this->safeError($error),
            ];
        }
    }

    /**
     * Install the saved configuration as the dedicated mailer and reset the
     * MailManager so a changed password/host takes effect immediately.
     *
     * @param  array<string, mixed>  $override
     */
    public function applyRuntimeConfig(array $override = []): void
    {
        [$host, $port, $encryption, $username, $password] = $this->connection($override);
        $officeEmail = trim((string) ($override['office_email'] ?? $this->officeEmail() ?? ''));

        config([
            'mail.mailers.'.self::MAILER => [
                'transport' => 'smtp',
                'scheme' => $encryption === self::ENCRYPTION_SSL ? 'smtps' : 'smtp',
                'host' => $host,
                'port' => $port,
                'username' => $username !== '' ? $username : null,
                'password' => $password !== '' ? $password : null,
                'timeout' => 15,
                'local_domain' => parse_url((string) config('app.url', 'http://localhost'), PHP_URL_HOST),
            ],
            'mail.from' => [
                'address' => $officeEmail,
                'name' => trim((string) ($override['smtp_from_name'] ?? $this->fromName())),
            ],
        ]);

        app('mail.manager')->forgetMailers();
    }

    /**
     * Build a real Symfony SMTP transport for a handshake/test send. Kept
     * separate from the named mailer so validation can test unsaved values.
     */
    public function transport(
        string $host,
        int $port,
        string $encryption,
        string $username,
        string $password,
    ): EsmtpTransport {
        $transport = new EsmtpTransport(
            $host,
            $port,
            $encryption === self::ENCRYPTION_SSL ? true : null,
        );

        // STARTTLS is opportunistic for the tls option and off for a plain
        // internal relay. Implicit TLS (ssl) is handled by the constructor.
        $transport->setAutoTls($encryption === self::ENCRYPTION_TLS);

        if ($username !== '') {
            $transport->setUsername($username);
            $transport->setPassword($password);
        }

        return $transport;
    }

    /**
     * @param  array<string, mixed>  $override
     * @return array{0: string, 1: int, 2: string, 3: string, 4: string}
     */
    private function connection(array $override): array
    {
        $values = $this->values();
        $password = $this->password($override);

        return [
            trim((string) ($override['smtp_host'] ?? $values['smtp_host'])),
            (int) ($override['smtp_port'] ?? $values['smtp_port']),
            (string) ($override['smtp_encryption'] ?? $values['smtp_encryption']),
            trim((string) ($override['smtp_username'] ?? $values['smtp_username'])),
            $password,
        ];
    }

    /**
     * Resolve the password for an override: an explicitly supplied password
     * wins, otherwise an explicit saved password, otherwise the environment
     * fallback (useful for a server-managed deployment).
     *
     * @param  array<string, mixed>  $override
     */
    private function password(array $override): string
    {
        if (isset($override['smtp_password']) && trim((string) $override['smtp_password']) !== '') {
            return (string) $override['smtp_password'];
        }

        $stored = $this->values()['smtp_password'];

        if ($stored !== '') {
            try {
                return Crypt::decryptString($stored);
            } catch (\Throwable) {
                // A rotated APP_KEY makes the old ciphertext unreadable. Treat
                // it as "no password" and let the UI ask for it again rather
                // than 500ing every public submission.
                return '';
            }
        }

        return trim((string) config('mail.mailers.smtp.password', ''));
    }

    /**
     * Saved values with environment fallbacks, cached like SettingsService.
     *
     * @return array<string, string>
     */
    private function values(): array
    {
        $rows = Cache::remember(self::CACHE_KEY, now()->addHours(12), fn () => Setting::query()
            ->whereIn('key', self::KEYS)
            ->pluck('value', 'key')
            ->all());

        $smtp = config('mail.mailers.smtp', []);
        $from = config('mail.from', []);
        $scheme = (string) ($smtp['scheme'] ?? '');

        $defaults = [
            'smtp_host' => (string) ($smtp['host'] ?? ''),
            'smtp_port' => (string) ($smtp['port'] ?? 587),
            // The framework already infers implicit TLS from port 465; this
            // is the equivalent choice expressed for the Settings UI.
            'smtp_encryption' => $scheme === 'smtps' || (int) ($smtp['port'] ?? 0) === 465
                ? self::ENCRYPTION_SSL
                : self::ENCRYPTION_TLS,
            'smtp_username' => (string) ($smtp['username'] ?? ''),
            'smtp_password' => '',
            'smtp_from_name' => (string) ($from['name'] ?? 'City Veterinary Office'),
            'smtp_enabled' => '1',
        ];

        $values = array_merge($defaults, $rows);

        if (! in_array($values['smtp_encryption'], self::ENCRYPTIONS, true)) {
            $values['smtp_encryption'] = self::ENCRYPTION_TLS;
        }

        return $values;
    }

    /**
     * Never leak a credential-bearing exception back to the UI. Host/port and
     * authentication failures are kept descriptive enough to fix.
     */
    private function safeError(\Throwable $error): string
    {
        $message = preg_replace('/\b(password|pass|credential)\b[^,;]*/i', '$1 [hidden]', $error->getMessage());

        return mb_substr(trim((string) $message) ?: 'Could not connect to the SMTP server.', 0, 300);
    }
}
