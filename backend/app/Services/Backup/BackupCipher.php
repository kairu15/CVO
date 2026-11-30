<?php

namespace App\Services\Backup;

use RuntimeException;

/**
 * Streamed AES-256-GCM encryption for backup parts.
 *
 * Format (all integers big-endian):
 *   CVOBAK1\n | 16-byte salt | 12-byte base nonce
 *   repeated: 4-byte ciphertext length | 16-byte tag | ciphertext
 *   terminator: 00000000 | 16-byte tag over the empty string
 *
 * The passphrase is stretched with PBKDF2-SHA256 (210,000 rounds), and every
 * 1 MiB chunk has its own nonce (base nonce + chunk counter) and authenticated
 * length/AAD. A wrong passphrase, flipped byte, truncation or reordered chunk
 * fails authentication. Streaming keeps large backups out of PHP memory.
 */
class BackupCipher
{
    public const MAGIC = "CVOBAK1\n";

    public const CHUNK_BYTES = 1048576;

    private const SALT_BYTES = 16;

    private const NONCE_BYTES = 12;

    private const TAG_BYTES = 16;

    private const ROUNDS = 210000;

    public function encryptFile(string $source, string $destination, string $passphrase): string
    {
        $this->assertPassphrase($passphrase);
        $this->assertReadable($source);

        $input = fopen($source, 'rb');
        $output = fopen($destination, 'wb');

        if ($input === false || $output === false) {
            throw new RuntimeException('Unable to open backup files for encryption.');
        }

        try {
            $salt = random_bytes(self::SALT_BYTES);
            $baseNonce = random_bytes(self::NONCE_BYTES);
            $key = $this->deriveKey($passphrase, $salt);

            fwrite($output, self::MAGIC);
            fwrite($output, $salt);
            fwrite($output, $baseNonce);

            $index = 0;
            while (! feof($input)) {
                $chunk = fread($input, self::CHUNK_BYTES);

                if ($chunk === false) {
                    throw new RuntimeException('Unable to read a backup part while encrypting.');
                }

                if ($chunk === '' && feof($input)) {
                    break;
                }

                $this->writeChunk($output, $key, $baseNonce, $index, $chunk, false);
                $index++;
            }

            // Explicit end marker, so truncation at a chunk boundary fails.
            $this->writeChunk($output, $key, $baseNonce, $index, '', true);
        } finally {
            fclose($input);
            fclose($output);
        }

        return hash_file('sha256', $destination) ?: throw new RuntimeException('Unable to checksum encrypted backup.');
    }

    public function decryptFile(string $source, string $destination, string $passphrase): void
    {
        $this->assertPassphrase($passphrase);
        $this->assertReadable($source);

        $input = fopen($source, 'rb');
        $output = fopen($destination, 'wb');

        if ($input === false || $output === false) {
            throw new RuntimeException('Unable to open encrypted backup files.');
        }

        try {
            if (fread($input, strlen(self::MAGIC)) !== self::MAGIC) {
                throw new RuntimeException('This is not a CVO encrypted backup.');
            }

            $salt = fread($input, self::SALT_BYTES);
            $baseNonce = fread($input, self::NONCE_BYTES);

            if (strlen($salt) !== self::SALT_BYTES || strlen($baseNonce) !== self::NONCE_BYTES) {
                throw new RuntimeException('The encrypted backup header is truncated.');
            }

            $key = $this->deriveKey($passphrase, $salt);
            $index = 0;
            $sawTerminator = false;

            while (true) {
                $lengthBytes = fread($input, 4);
                if (strlen($lengthBytes) !== 4) {
                    throw new RuntimeException('The encrypted backup is truncated.');
                }

                $length = unpack('N', $lengthBytes)[1];
                $tag = fread($input, self::TAG_BYTES);

                if (strlen($tag) !== self::TAG_BYTES) {
                    throw new RuntimeException('The encrypted backup is truncated.');
                }

                $ciphertext = $length > 0 ? fread($input, $length) : '';
                if ($length > 0 && strlen($ciphertext) !== $length) {
                    throw new RuntimeException('The encrypted backup is truncated.');
                }

                $plain = openssl_decrypt(
                    $ciphertext,
                    'aes-256-gcm',
                    $key,
                    OPENSSL_RAW_DATA,
                    $this->nonce($baseNonce, $index),
                    $tag,
                    $this->aad($index),
                );

                if ($plain === false) {
                    throw new RuntimeException('Backup authentication failed: wrong passphrase, corruption or tampering.');
                }

                if ($length === 0) {
                    $sawTerminator = true;
                    break;
                }

                fwrite($output, $plain);
                $index++;
            }

            // Read once more rather than trusting feof(): after a read that
            // exactly consumed the file, PHP may not have set EOF yet.
            if (! $sawTerminator || fread($input, 1) !== '') {
                throw new RuntimeException('The encrypted backup has trailing or missing data.');
            }
        } finally {
            fclose($input);
            fclose($output);
        }
    }

    public function checksum(string $path): string
    {
        return hash_file('sha256', $path) ?: throw new RuntimeException("Unable to checksum {$path}.");
    }

    public function isEncrypted(string $path): bool
    {
        $handle = @fopen($path, 'rb');
        if ($handle === false) {
            return false;
        }

        try {
            return fread($handle, strlen(self::MAGIC)) === self::MAGIC;
        } finally {
            fclose($handle);
        }
    }

    /**
     * @param  resource  $output
     */
    private function writeChunk($output, string $key, string $baseNonce, int $index, string $plain, bool $terminator): void
    {
        $tag = '';
        $ciphertext = openssl_encrypt(
            $plain,
            'aes-256-gcm',
            $key,
            OPENSSL_RAW_DATA,
            $this->nonce($baseNonce, $index),
            $tag,
            $this->aad($index),
            self::TAG_BYTES,
        );

        if ($ciphertext === false) {
            throw new RuntimeException('Unable to encrypt a backup chunk.');
        }

        fwrite($output, pack('N', strlen($ciphertext)));
        fwrite($output, $tag);
        fwrite($output, $ciphertext);

        if ($terminator && $ciphertext !== '') {
            throw new RuntimeException('Internal backup terminator error.');
        }
    }

    private function deriveKey(string $passphrase, string $salt): string
    {
        return hash_pbkdf2('sha256', $passphrase, $salt, self::ROUNDS, 32, true);
    }

    private function nonce(string $baseNonce, int $index): string
    {
        // 8 random bytes + 4-byte counter leaves the nonce unique per set/chunk.
        return substr($baseNonce, 0, 8).pack('N', $index);
    }

    private function aad(int $index): string
    {
        return 'cvo-backup-chunk-v1:'.$index;
    }

    private function assertPassphrase(string $passphrase): void
    {
        if (mb_strlen($passphrase) < 12) {
            throw new RuntimeException('BACKUP_PASSPHRASE must be at least 12 characters.');
        }
    }

    private function assertReadable(string $path): void
    {
        if (! is_file($path) || ! is_readable($path)) {
            throw new RuntimeException("Backup file is missing or unreadable: {$path}");
        }
    }
}
