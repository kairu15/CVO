<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class BackupUpload extends Model
{
    protected $fillable = [
        'upload_id', 'user_id', 'original_name', 'expected_bytes',
        'received_bytes', 'status', 'temp_path', 'error',
    ];
}
