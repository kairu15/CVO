<?php

namespace App\Mail;

use App\Models\ContactMessage;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * The visitor's automatic "we received your message" acknowledgment.
 * Plain text: the reply is generated from anonymous input and gives no script
 * a surface to render.
 */
class ContactMessageAcknowledgment extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly ContactMessage $contactMessage,
        public readonly string $officeEmail,
        public readonly string $officeName,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: 'We received your message — City Veterinary Office',
            replyTo: [$this->officeEmail],
        );
    }

    public function content(): Content
    {
        return new Content(text: 'mail.contact-acknowledgment');
    }
}
