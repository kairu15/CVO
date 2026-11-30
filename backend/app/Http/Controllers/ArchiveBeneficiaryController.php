<?php

namespace App\Http\Controllers;

use App\Http\Requests\ArchiveBeneficiaryIndexRequest;
use App\Http\Requests\ArchivePurgeRequest;
use App\Http\Requests\ArchiveRestoreRequest;
use App\Http\Resources\ArchiveBeneficiaryResource;
use App\Models\Beneficiary;
use App\Services\BeneficiaryArchiveService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Symfony\Component\HttpFoundation\Response;

/**
 * The beneficiary Archive — a recycle bin only an administrator can see.
 *
 *   GET  /api/v1/archive/beneficiaries         list (search/barangay/date)
 *   GET  /api/v1/archive/beneficiaries/{id}    what restore/purge would touch
 *   POST /api/v1/archive/beneficiaries/restore  { ids }
 *   POST /api/v1/archive/beneficiaries/purge    { ids, count, confirmation, password }
 *
 * Every route is permission-guarded in routes/api.php AND policy-guarded here
 * (the policy also requires the admin role), so a technician cannot reach a
 * deleted household's data even if a grant is misconfigured.
 */
class ArchiveBeneficiaryController extends Controller
{
    public function __construct(private readonly BeneficiaryArchiveService $archive) {}

    public function index(ArchiveBeneficiaryIndexRequest $request): AnonymousResourceCollection
    {
        $this->authorize('archiveView', Beneficiary::class);

        $page = $this->archive->paginate($request->validated());

        // Laravel already adds the paginator's `meta` and `links`. Adding a
        // second `meta` through `additional()` makes every key collide and
        // become an array (`total: [979, 979]`), which the SPA then renders as
        // "979979" and breaks the pager. Only add the retention sibling here.
        return ArchiveBeneficiaryResource::collection($page)->additional([
            'retention_days' => $this->archive->retentionDays(),
        ]);
    }

    public function show(int $id): ArchiveBeneficiaryResource
    {
        $this->authorize('archiveView', Beneficiary::class);

        return (new ArchiveBeneficiaryResource($this->archive->find($id)))
            ->additional(['retention_days' => $this->archive->retentionDays()]);
    }

    public function restore(ArchiveRestoreRequest $request): JsonResponse
    {
        $this->authorize('archiveRestore', Beneficiary::class);

        $result = $this->archive->restore($request->user(), $request->validated('ids'));

        if ($result['done'] === 0 && $result['failed'] !== []) {
            return response()->json([
                'message' => $result['failed'][0]['reason'],
                'done' => 0,
                'failed' => $result['failed'],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        return response()->json($result);
    }

    public function purge(ArchivePurgeRequest $request): JsonResponse
    {
        $this->authorize('archivePurge', Beneficiary::class);

        $result = $this->archive->purge($request->user(), $request->validated('ids'));

        if ($result['done'] === 0 && $result['failed'] !== []) {
            return response()->json([
                'message' => $result['failed'][0]['reason'],
                'done' => 0,
                'failed' => $result['failed'],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        return response()->json($result);
    }
}
