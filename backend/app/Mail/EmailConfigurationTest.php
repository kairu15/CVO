<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/** A real test message sent from the Email Configuration screen. */
class EmailConfigurationTest extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(public readonly string $officeName) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'CVO email configuration test');
    }

    public function content(): Content
    {
        return new Content(text: 'mail.email-configuration-test');
    }
}
