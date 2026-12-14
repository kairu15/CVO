<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * One structured log line per API request, plus a request id that ties every
 * other line written during that request to it.
 *
 * What is logged:
 *   - method, path (never the query string), status, duration in ms;
 *   - the authenticated user's id, when there is one;
 *   - a request id, also returned as the X-Request-ID response header.
 *
 * What is never logged: request bodies, headers, passwords, tokens, cookies
 * and file contents. Those never reach this middleware at all.
 *
 * Cost: one buffered file append after the response is built. Nothing here
 * talks to Loki or any network service — Grafana Alloy ships the file
 * (docs/logging.md) — so logging cannot slow a request down.
 *
 * Registration: prepended to the `api` group in bootstrap/app.php, so it is
 * the outermost API middleware and can time everything after it.
 */
class LogApiRequests
{
    /** Response header carrying the id (safe to show in a support ticket). */
    public const HEADER = 'X-Request-ID';

    /** An incoming id is only trusted when it is short and boring. */
    private const SAFE_ID = '/^[A-Za-z0-9._:-]{8,64}$/';

    public function handle(Request $request, Closure $next): Response
    {
        $requestId = $this->requestId($request);
        $startedAt = hrtime(true);

        $request->attributes->set('request_id', $requestId);

        // Every Log:: call made during this request inherits these fields.
        Log::withContext([
            'request_id' => $requestId,
            'method' => $request->getMethod(),
            'path' => '/'.ltrim($request->path(), '/'),
        ]);

        try {
            $response = $next($request);
        } catch (\Throwable $exception) {
            // The exception handler reports the exception itself (with the
            // same request id); this only records that the call failed.
            $this->write($request, 500, $startedAt);

            throw $exception;
        }

        $response->headers->set(self::HEADER, $requestId);

        $this->write($request, $response->getStatusCode(), $startedAt);

        return $response;
    }

    private function write(Request $request, int $status, int $startedAt): void
    {
        if (! config('logging.request_logs.enabled', true)) {
            return;
        }

        if ($this->shouldSkip($request)) {
            return;
        }

        $durationMs = round((hrtime(true) - $startedAt) / 1_000_000, 2);
        $slowMs = (int) config('logging.request_logs.slow_ms', 1000);

        $context = [
            'status' => $status,
            'duration_ms' => $durationMs,
            'user_id' => $request->user()?->getAuthIdentifier(),
        ];

        try {
            if ($status >= 500) {
                Log::error('request.failed', $context);
            } elseif ($status >= 400) {
                Log::warning('request.rejected', $context);
            } elseif ($durationMs >= $slowMs) {
                Log::warning('request.slow', $context);
            } else {
                Log::info('request.completed', $context);
            }
        } catch (\Throwable) {
            // Logging must never break the request it is describing.
        }
    }

    private function shouldSkip(Request $request): bool
    {
        foreach ((array) config('logging.request_logs.skip', []) as $pattern) {
            if ($request->is($pattern)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Reuse the caller's id (a proxy or the SPA may send one), otherwise make
     * one. Anything that does not look like an id is replaced, so a crafted
     * header cannot inject control characters into the log file.
     */
    private function requestId(Request $request): string
    {
        $incoming = (string) $request->header(self::HEADER, '');

        return preg_match(self::SAFE_ID, $incoming) === 1
            ? $incoming
            : (string) Str::uuid();
    }
}
