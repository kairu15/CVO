<?php

namespace App\Mail;

use App\Models\IntegrityFinding;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class IntegrityAlertMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(public readonly IntegrityFinding $finding) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'CVO integrity alert: '.$this->finding->title);
    }

    public function content(): Content
    {
        return new Content(
            text: 'emails.integrity-alert',
            with: [
                'title' => $this->finding->title,
                'detail' => $this->finding->detail,
                'severity' => $this->finding->severity,
                'detectedAt' => $this->finding->last_seen_at?->toDayDateTimeString(),
            ],
        );
    }
}
