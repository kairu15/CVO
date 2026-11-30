<?php

namespace App\Console\Commands;

use App\Services\Backup\IntegrityService;
use Illuminate\Console\Command;

class CheckIntegrity extends Command
{
    protected $signature = 'integrity:check {--baseline : Establish the initial upload ledger without reporting every existing file}';

    protected $description = 'Check the audit hash chain, upload ledger, row anomalies and release checksums';

    public function handle(IntegrityService $integrity): int
    {
        if ($this->option('baseline')) {
            $count = app(\App\Services\Backup\FileLedger::class)->baseline();
            $this->info("Baselined {$count} existing upload file(s).");
        }

        $result = $integrity->run(null);
        $this->line(json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

        return $result['critical'] > 0 ? self::FAILURE : self::SUCCESS;
    }
}
