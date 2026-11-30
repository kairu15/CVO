<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class StoredFile extends Model
{
    protected $fillable = [
        'disk', 'path', 'size_bytes', 'sha256', 'mime', 'subject_type', 'subject_id',
    ];
}
