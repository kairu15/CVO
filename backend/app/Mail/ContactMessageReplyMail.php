<?php

namespace App\Mail;

use App\Models\ContactMessage;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/** A staff reply sent through the configured office mailbox. */
class ContactMessageReplyMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly ContactMessage $contactMessage,
        public readonly string $replySubject,
        public readonly string $replyBody,
        public readonly string $officeEmail,
        public readonly string $officeName,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: $this->replySubject,
            replyTo: [$this->officeEmail],
        );
    }

    public function content(): Content
    {
        return new Content(text: 'mail.contact-reply');
    }
}
