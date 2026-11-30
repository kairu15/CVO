<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class IntegrityState extends Model
{
    protected $primaryKey = 'key';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = ['key', 'value', 'checked_at'];

    protected function casts(): array
    {
        return ['value' => 'array', 'checked_at' => 'datetime'];
    }
}
