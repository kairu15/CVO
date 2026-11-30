<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * A scheduled backup, verification, restore or scratch restore test failed.
 * Sent to administrators so a silent 03:00 failure does not wait until the
 * next manual visit to the admin page.
 */
class BackupFailureMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly string $backupLabel,
        public readonly string $reason,
        public readonly string $failedAt,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'CVO backup failure: '.$this->backupLabel);
    }

    public function content(): Content
    {
        return new Content(
            text: 'emails.backup-failure',
            with: [
                'backupLabel' => $this->backupLabel,
                'reason' => $this->reason,
                'failedAt' => $this->failedAt,
            ],
        );
    }
}
