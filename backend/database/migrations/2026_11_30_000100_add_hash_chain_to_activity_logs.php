<?php

use App\Support\AuditHashChain;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('activity_logs', function (Blueprint $table): void {
            $table->string('prev_hash', 64)->nullable()->after('new_values');
            $table->string('row_hash', 64)->nullable()->after('prev_hash');
        });

        // Add a chain over history WITHOUT changing any historical content.
        // Existing rows keep their ids, timestamps and values; only the two
        // integrity columns are populated. The first row links to a published
        // genesis marker, which is also what an empty log starts from.
        $previous = null;
        DB::table('activity_logs')->orderBy('id')->chunkById(500, function ($rows) use (&$previous): void {
            foreach ($rows as $row) {
                $values = (array) $row;
                $hash = AuditHashChain::hash($values, $previous);

                DB::table('activity_logs')->where('id', $row->id)->update([
                    'prev_hash' => $previous,
                    'row_hash' => $hash,
                ]);

                $previous = $hash;
            }
        });
    }

    public function down(): void
    {
        Schema::table('activity_logs', function (Blueprint $table): void {
            $table->dropColumn(['prev_hash', 'row_hash']);
        });
    }
};
