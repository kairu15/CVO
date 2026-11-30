<?php

namespace App\Services\Backup;

use Illuminate\Support\Facades\DB;
use PDO;
use RuntimeException;
use Symfony\Component\Process\Process;

/**
 * Consistent logical database snapshots and restores.
 *
 * MySQL production uses `mysqldump --single-transaction --routines` with the
 * password in the child environment (MYSQL_PWD), never in argv or a log. Tests
 * and SQLite installations use a PHP dump so the same round-trip can be tested
 * without a MySQL binary.
 */
class DatabaseSnapshot
{
    public function driver(): string
    {
        return (string) DB::connection()->getDriverName();
    }

    /**
     * Stream a dump into $path. Plaintext lives only in the caller's 0600 temp
     * file and is removed by BackupService after encryption.
     */
    public function dumpTo(string $path): void
    {
        $handle = fopen($path, 'wb');
        if ($handle === false) {
            throw new RuntimeException('Unable to create the temporary database dump.');
        }

        try {
            if ($this->driver() === 'sqlite') {
                fwrite($handle, $this->sqliteDump());

                return;
            }

            if (! in_array($this->driver(), ['mysql', 'mariadb'], true)) {
                throw new RuntimeException('Unsupported database driver for backup: '.$this->driver());
            }

            try {
                $process = new Process($this->mysqldumpCommand(), null, [
                    'MYSQL_PWD' => (string) config('database.connections.mysql.password'),
                ]);
                $process->setTimeout(1800);
                $stderr = '';

                $process->run(function (string $type, string $buffer) use ($handle, &$stderr): void {
                    if ($type === Process::OUT) {
                        fwrite($handle, $buffer);
                    } else {
                        $stderr .= $buffer;
                    }
                });

                if (! $process->isSuccessful()) {
                    throw new RuntimeException('mysqldump failed: '.mb_substr(trim($stderr), 0, 500));
                }
            } catch (\Throwable $clientFailure) {
                // Alpine's MariaDB client cannot load MySQL 8's
                // caching_sha2_password plugin. A PHP PDO fallback keeps the
                // backup working without pretending the client succeeded.
                // The preferred path remains a working mysqldump/mariadb-dump.
                ftruncate($handle, 0);
                rewind($handle);
                $this->pdoMysqlDump($handle);
            }
        } finally {
            fclose($handle);
        }
    }

    /**
     * Restore a plain SQL dump into the configured database or a scratch one.
     */
    public function restoreFrom(string $path, ?string $database = null): void
    {
        if (! is_file($path)) {
            throw new RuntimeException('Database dump is missing.');
        }

        if ($this->driver() === 'sqlite') {
            $target = $database ?: (string) config('database.connections.sqlite.database');
            $pdo = new PDO('sqlite:'.$target);
            $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
            $sql = file_get_contents($path);
            if ($sql === false) {
                throw new RuntimeException('Unable to read the SQLite dump.');
            }
            $pdo->exec($sql);

            return;
        }

        $scratch = $database !== null;
        $database ??= (string) config('database.connections.mysql.database');
        try {
            $process = new Process($this->mysqlCommand($database, $scratch), null, [
                'MYSQL_PWD' => $scratch ? $this->scratchPassword() : (string) config('database.connections.mysql.password'),
            ]);
            $stream = fopen($path, 'rb');
            $process->setInput($stream);
            $process->setTimeout(1800);
            $process->run();

            if (! $process->isSuccessful()) {
                throw new RuntimeException('mysql restore failed: '.mb_substr(trim($process->getErrorOutput()), 0, 500));
            }
        } catch (\Throwable $clientFailure) {
            $this->pdoMysqlRestore($path, $database, $scratch);
        }
    }

    /**
     * Restore into a throwaway schema/file and compare manifest row counts.
     * Nothing in the live schema is touched.
     *
     * @param  array<string, int>  $expected
     * @return array{ok: bool, counts: array<string, int>, message: string}
     */
    public function restoreTest(string $path, array $expected): array
    {
        if ($this->driver() === 'sqlite') {
            $scratch = tempnam(sys_get_temp_dir(), 'cvo-verify-');
            if ($scratch === false) {
                throw new RuntimeException('Unable to create a scratch SQLite database.');
            }

            try {
                $this->restoreFrom($path, $scratch);
                $counts = $this->countsForSqlite($scratch);
            } finally {
                @unlink($scratch);
            }
            return $this->compare($expected, $counts);
        }

        $scratch = (string) config('cvo.backup.scratch_database_prefix').bin2hex(random_bytes(5));
        $pdo = $this->serverPdo();

        try {
            $pdo->exec('CREATE DATABASE `'.$scratch.'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        } catch (\Throwable $e) {
            throw new RuntimeException('Restore test needs CREATE DATABASE permission: '.$e->getMessage());
        }

        try {
            $this->restoreFrom($path, $scratch);
            $counts = [];
            foreach ($pdo->query('SHOW TABLES FROM `'.$scratch.'`')->fetchAll(PDO::FETCH_COLUMN) as $table) {
                $counts[$table] = (int) $pdo->query('SELECT COUNT(*) FROM `'.$scratch.'`.`'.$table.'`')->fetchColumn();
            }
        } finally {
            $pdo->exec('DROP DATABASE IF EXISTS `'.$scratch.'`');
        }

        return $this->compare($expected, $counts);
    }

    /**
     * @return array<string, int>
     */
    public function rowCounts(): array
    {
        $counts = [];

        foreach ($this->tables() as $table) {
            $counts[$table] = (int) DB::table($table)->count();
        }

        return $counts;
    }

    public function migrationBatch(): ?int
    {
        try {
            return DB::table('migrations')->max('batch');
        } catch (\Throwable) {
            return null;
        }
    }

    public function latestAuditHash(): ?string
    {
        try {
            return DB::table('activity_logs')->orderByDesc('id')->value('row_hash');
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * @return list<string>
     */
    private function tables(): array
    {
        if ($this->driver() === 'sqlite') {
            return DB::table('sqlite_master')
                ->where('type', 'table')
                ->where('name', 'not like', 'sqlite_%')
                ->orderBy('name')
                ->pluck('name')
                ->all();
        }

        return array_map(
            fn (object $row): string => (string) array_values((array) $row)[0],
            DB::select('SHOW TABLES'),
        );
    }

    /**
     * @param  array<string, int>  $expected
     * @param  array<string, int>  $counts
     * @return array{ok: bool, counts: array<string, int>, message: string}
     */
    private function compare(array $expected, array $counts): array
    {
        $mismatches = [];
        foreach ($expected as $table => $count) {
            if (($counts[$table] ?? -1) !== $count) {
                $mismatches[] = "{$table}: expected {$count}, got ".($counts[$table] ?? 'missing');
            }
        }

        return [
            'ok' => $mismatches === [],
            'counts' => $counts,
            'message' => $mismatches === [] ? 'Row counts match the manifest.' : implode('; ', $mismatches),
        ];
    }

    /**
     * PHP fallback for hosts whose MySQL client lacks caching_sha2_password.
     * It emits ordinary SQL (schema + data) that both the PDO restore path and
     * a MySQL client can read. Stored routines are covered by the preferred
     * mysqldump path; this fallback deliberately concentrates on the CVO
     * tables the application actually owns.
     *
     * @param  resource  $handle
     */
    private function pdoMysqlDump($handle): void
    {
        $pdo = $this->pdoMysqlConnection((string) config('database.connections.mysql.database'));
        $pdo->exec('SET NAMES utf8mb4');
        fwrite($handle, "SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\n");

        $tables = $pdo->query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")
            ->fetchAll(PDO::FETCH_COLUMN);

        foreach ($tables as $table) {
            $quotedTable = '`'.str_replace('`', '``', (string) $table).'`';
            $create = $pdo->query('SHOW CREATE TABLE '.$quotedTable)->fetch(PDO::FETCH_NUM);
            if (! is_array($create) || ! isset($create[1])) {
                continue;
            }

            fwrite($handle, 'DROP TABLE IF EXISTS '.$quotedTable.";\n".$create[1].";\n");

            $statement = $pdo->query('SELECT * FROM '.$quotedTable);
            while ($row = $statement->fetch(PDO::FETCH_ASSOC)) {
                $columns = implode(',', array_map(
                    fn (string $column): string => '`'.str_replace('`', '``', $column).'`',
                    array_keys($row),
                ));
                $values = implode(',', array_map(function (mixed $value) use ($pdo): string {
                    if ($value === null) {
                        return 'NULL';
                    }
                    if (is_bool($value)) {
                        return $value ? '1' : '0';
                    }
                    if (is_int($value) || is_float($value)) {
                        return (string) $value;
                    }

                    return $pdo->quote((string) $value);
                }, array_values($row)));

                fwrite($handle, 'INSERT INTO '.$quotedTable.' ('.$columns.') VALUES ('.$values.");\n");
            }
        }

        fwrite($handle, "SET FOREIGN_KEY_CHECKS=1;\n");
    }

    private function pdoMysqlRestore(string $path, string $database, bool $scratch = false): void
    {
        $sql = file_get_contents($path);
        if ($sql === false) {
            throw new RuntimeException('Unable to read the database dump.');
        }

        $pdo = $this->pdoMysqlConnection($database, $scratch);
        $pdo->exec('SET FOREIGN_KEY_CHECKS=0');

        try {
            $pdo->exec($sql);
        } catch (\Throwable $multiStatementFailure) {
            // Some PDO builds reject multi-statement exec. Execute the
            // generated dump one statement at a time, remembering quoted text.
            foreach ($this->sqlStatements($sql) as $statement) {
                if (trim($statement) !== '') {
                    $pdo->exec($statement);
                }
            }
        } finally {
            $pdo->exec('SET FOREIGN_KEY_CHECKS=1');
        }
    }

    /**
     * @return list<string>
     */
    private function sqlStatements(string $sql): array
    {
        $statements = [];
        $current = '';
        $quote = null;
        $length = strlen($sql);

        for ($i = 0; $i < $length; $i++) {
            $char = $sql[$i];
            $current .= $char;

            if ($quote !== null) {
                if ($char === chr(92) && $i + 1 < $length) {
                    $current .= $sql[++$i];
                } elseif ($char === $quote) {
                    $quote = null;
                }
                continue;
            }

            if (ord($char) === 39 || ord($char) === 34 || ord($char) === 96) {
                $quote = $char;
            } elseif ($char === ';') {
                $statements[] = trim($current);
                $current = '';
            }
        }

        if (trim($current) !== '') {
            $statements[] = trim($current);
        }

        return $statements;
    }

    private function pdoMysqlConnection(string $database, bool $scratch = false): PDO
    {
        $connection = config('database.connections.mysql');
        $username = $scratch && config('cvo.backup.scratch_username')
            ? (string) config('cvo.backup.scratch_username')
            : (string) $connection['username'];
        $password = $scratch && config('cvo.backup.scratch_username')
            ? (string) config('cvo.backup.scratch_password')
            : (string) $connection['password'];
        $dsn = sprintf(
            'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
            $connection['host'],
            $connection['port'],
            $database,
        );

        return new PDO($dsn, $username, $password, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        ]);
    }

    /**
     * @return list<string>
     */
    private function mysqldumpCommand(): array
    {
        $connection = config('database.connections.mysql');
        $binary = (string) config('cvo.backup.dump_binary');

        if ($binary === '') {
            foreach (['mysqldump', 'mariadb-dump'] as $candidate) {
                if ($this->binaryExists($candidate)) {
                    $binary = $candidate;
                    break;
                }
            }
        }

        if ($binary === '') {
            throw new RuntimeException('mysqldump/mariadb-dump was not found. Install a MySQL client in the backend image.');
        }

        return [
            $binary,
            '--single-transaction',
            '--routines',
            '--skip-lock-tables',
            '--no-tablespaces',
            '--default-character-set=utf8mb4',
            '--host='.(string) $connection['host'],
            '--port='.(string) $connection['port'],
            '--user='.(string) $connection['username'],
            (string) $connection['database'],
        ];
    }

    /**
     * @return list<string>
     */
    private function mysqlCommand(string $database, bool $scratch = false): array
    {
        $connection = config('database.connections.mysql');
        $username = $scratch && config('cvo.backup.scratch_username')
            ? (string) config('cvo.backup.scratch_username')
            : (string) $connection['username'];
        $binary = (string) config('cvo.backup.mysql_binary');

        if ($binary === '') {
            foreach (['mysql', 'mariadb'] as $candidate) {
                if ($this->binaryExists($candidate)) {
                    $binary = $candidate;
                    break;
                }
            }
        }

        if ($binary === '') {
            throw new RuntimeException('mysql/mariadb client was not found. Install it in the backend image.');
        }

        return [
            $binary,
            '--host='.(string) $connection['host'],
            '--port='.(string) $connection['port'],
            '--user='.$username,
            '--default-character-set=utf8mb4',
            $database,
        ];
    }

    private function binaryExists(string $binary): bool
    {
        $process = Process::fromShellCommandline(
            DIRECTORY_SEPARATOR === '\\' ? 'where '.escapeshellarg($binary) : 'command -v '.escapeshellarg($binary),
        );
        $process->run();

        return $process->isSuccessful();
    }

    private function serverPdo(): PDO
    {
        $connection = config('database.connections.mysql');
        $username = config('cvo.backup.scratch_username')
            ? (string) config('cvo.backup.scratch_username')
            : (string) $connection['username'];
        $password = config('cvo.backup.scratch_username')
            ? (string) config('cvo.backup.scratch_password')
            : (string) $connection['password'];
        $dsn = sprintf(
            'mysql:host=%s;port=%s;charset=utf8mb4',
            $connection['host'],
            $connection['port'],
        );

        return new PDO($dsn, $username, $password, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        ]);
    }

    private function scratchPassword(): string
    {
        return config('cvo.backup.scratch_username')
            ? (string) config('cvo.backup.scratch_password')
            : (string) config('database.connections.mysql.password');
    }

    /**
     * @return array<string, int>
     */
    private function countsForSqlite(string $path): array
    {
        $pdo = new PDO('sqlite:'.$path);
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $tables = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")->fetchAll(PDO::FETCH_COLUMN);
        $counts = [];

        foreach ($tables as $table) {
            $counts[$table] = (int) $pdo->query('SELECT COUNT(*) FROM "'.$table.'"')->fetchColumn();
        }

        return $counts;
    }

    private function sqliteDump(): string
    {
        $pdo = DB::connection()->getPdo();
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

        $sql = "PRAGMA foreign_keys=OFF;\nBEGIN;\n";
        $schema = $pdo->query("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2 ELSE 3 END, name")->fetchAll(PDO::FETCH_ASSOC);
        $indexes = [];

        foreach ($schema as $row) {
            if ($row['type'] === 'table') {
                $sql .= "DROP TABLE IF EXISTS \"{$row['name']}\";\n{$row['sql']};\n";
            } elseif ($row['type'] === 'index') {
                $indexes[] = $row['sql'];
            }
        }

        foreach ($this->tables() as $table) {
            $rows = $pdo->query('SELECT * FROM "'.$table.'"')->fetchAll(PDO::FETCH_ASSOC);
            foreach ($rows as $row) {
                $columns = array_map(fn (string $column): string => '"'.str_replace('"', '""', $column).'"', array_keys($row));
                $values = array_map(
                    fn (mixed $value): string => $value === null ? 'NULL' : $pdo->quote((string) $value),
                    array_values($row),
                );
                $sql .= 'INSERT INTO "'.$table.'" ('.implode(',', $columns).') VALUES ('.implode(',', $values).");\n";
            }
        }

        foreach ($indexes as $index) {
            $sql .= $index.";\n";
        }

        return $sql."COMMIT;\n";
    }
}
