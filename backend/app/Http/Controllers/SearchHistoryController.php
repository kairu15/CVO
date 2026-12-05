<?php

namespace App\Http\Controllers;

use App\Http\Requests\ClearSearchHistoryRequest;
use App\Http\Requests\StoreSearchHistoryRequest;
use App\Services\SearchHistoryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Search history — always the caller's own list.
 *
 * No route carries a user id: every operation acts on the authenticated
 * account, so one person's history cannot be read, edited or cleared by
 * another, and there is no public endpoint at all.
 */
class SearchHistoryController extends Controller
{
    public function __construct(private readonly SearchHistoryService $history) {}

    /** The caller's history, every search context. */
    public function index(Request $request): JsonResponse
    {
        return response()->json(['data' => $this->history->all($request->user())]);
    }

    /** Record a submitted search against one context. */
    public function store(StoreSearchHistoryRequest $request): JsonResponse
    {
        $validated = $request->validated();

        return response()->json([
            'data' => [
                'context' => $validated['context'],
                'terms' => $this->history->remember(
                    $request->user(),
                    $validated['context'],
                    $validated['term'],
                ),
            ],
        ]);
    }

    /**
     * Remove one term (`{context, term}`), one search bar's history
     * (`{context}`), or everything (no context).
     */
    public function destroy(ClearSearchHistoryRequest $request): JsonResponse
    {
        $validated = $request->validated();
        $context = $validated['context'] ?? null;

        if ($context === null) {
            $this->history->clear($request->user());

            return response()->json(['data' => (object) []]);
        }

        return response()->json([
            'data' => [
                'context' => $context,
                'terms' => $this->history->forget(
                    $request->user(),
                    $context,
                    $validated['term'] ?? null,
                ),
            ],
        ]);
    }
}
