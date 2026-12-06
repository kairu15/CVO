<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Security headers on every response (item 9).
 *
 * - Content-Security-Policy: applied to HTML responses only. The API serves
 *   JSON, where a CSP is dead weight, and a CSP on a JSON endpoint can break
 *   nothing but also protect nothing. The SPA build should carry the same
 *   policy from its own web server in production — see the summary note.
 * - X-Content-Type-Options: nosniff everywhere — cheap and strictly good.
 * - X-Frame-Options: DENY everywhere; the app is never legitimate framing
 *   content (clickjacking).
 * - Strict-Transport-Security: production only — sending it over localhost
 *   HTTP would make the browser refuse the app.
 * - Cache-Control: no-store on every API response. The SPA's back/forward
 *   cache would otherwise resurrect a protected dashboard out of history
 *   after a logout, and an HTTP-cached 200 could survive a session the
 *   server has already invalidated. Nothing under /api is safely cacheable
 *   by the browser, so no-store is the honest default.
 *
 * Values live in config/security.php (env-overridable) so deployment can
 * tune them without a code change.
 */
class SecurityHeaders
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', (string) config('security.headers.x_frame_options', 'DENY'));

        if ($request->is('api/*')) {
            // `private` keeps any intermediate proxy from sharing the row with
            // another user; `no-store` is what defeats the bfcache/history.
            $response->headers->set('Cache-Control', 'no-store, private');
            $response->headers->set('Pragma', 'no-cache');
        }

        if ($this->shouldSendHsts($request)) {
            $response->headers->set(
                'Strict-Transport-Security',
                'max-age='.(int) config('security.headers.hsts_max_age', 31536000).'; includeSubDomains',
            );
        }

        if ($this->isHtml($response)) {
            $response->headers->set('Content-Security-Policy', (string) config('security.headers.csp'));
        }

        return $response;
    }

    /**
     * HSTS only in production (or when explicitly forced) AND only over
     * HTTPS. Never sent on plain HTTP — including localhost development —
     * where the browser would otherwise refuse to load the app.
     *
     * Behind a TLS-terminating proxy Laravel may see HTTP unless the proxy is
     * trusted, so the forwarded scheme is accepted too.
     */
    private function shouldSendHsts(Request $request): bool
    {
        if (config('security.headers.hsts_enabled') === false) {
            return false;
        }

        $enabled = app()->environment('production')
            || config('security.headers.hsts_enabled') === true;

        if (! $enabled) {
            return false;
        }

        return $request->isSecure()
            || strtolower((string) $request->header('X-Forwarded-Proto')) === 'https';
    }

    /**
     * HTML responses (the framework's error pages, the welcome view) get the
     * CSP; JSON API responses do not need one.
     */
    private function isHtml(Response $response): bool
    {
        $type = (string) $response->headers->get('Content-Type');

        return str_contains($type, 'text/html');
    }
}
