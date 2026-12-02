Hello {{ $contactMessage->name }},

Thank you for contacting the {{ $officeName }}. We received your message
about "{{ $contactMessage->subject ?: 'your inquiry' }}" and the office will
get back to you through the contact details you provided.

Please keep this email as confirmation. If you need to add information, reply
to this message or contact us at {{ $officeEmail }}.

— {{ $officeName }}
