<?php

namespace App\Jobs;

use App\Models\User;
use App\Services\Backup\IntegrityService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Middleware\WithoutOverlapping;
use Illuminate\Queue\SerializesModels;

class IntegrityCheckJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public int $timeout = 900;

    public function __construct(public readonly ?int $actorId = null) {}

    public function middleware(): array
    {
        return [(new WithoutOverlapping('cvo-integrity-check'))->expireAfter(900)];
    }

    public function handle(IntegrityService $integrity): void
    {
        $integrity->run($this->actorId ? User::find($this->actorId) : null);
    }
}
