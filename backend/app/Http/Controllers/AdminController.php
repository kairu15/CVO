<?php

namespace App\Http\Controllers;

use App\Http\Requests\AdminBeneficiariesRequest;
use App\Http\Requests\AdminExcelExportRequest;
use App\Http\Requests\AdminExcelImportRequest;
use App\Http\Requests\AdminUserLifecycleRequest;
use App\Http\Requests\AdminUserStoreRequest;
use App\Http\Requests\AdminUserUpdateRequest;
use App\Http\Requests\AdminUsersRequest;
use App\Http\Requests\AssignRoleRequest;
use App\Http\Requests\AssignTechnicianRequest;
use App\Http\Requests\BulkAssignTechnicianRequest;
use App\Http\Requests\BulkDeactivateUsersRequest;
use App\Http\Requests\BulkReactivateUsersRequest;
use App\Http\Resources\BeneficiaryResource;
use App\Http\Resources\UserResource;
use App\Models\ActivityLog;
use App\Models\Beneficiary;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\BeneficiaryDirectoryService;
use App\Services\BeneficiaryService;
use App\Services\MonitoringExcelService;
use App\Services\UserAccountService;
use App\Services\UserRoleService;
use App\Support\Like;
use App\Support\Pagination;
use App\Support\Presence;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Password;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Admin-only account and assignment management.
 */
class AdminController extends Controller
{
    public function __construct(
        private readonly MonitoringExcelService $excel,
        private readonly UserRoleService $roles,
        private readonly UserAccountService $accounts,
        private readonly BeneficiaryService $beneficiaries,
        private readonly BeneficiaryDirectoryService $directory,
        private readonly AuditLogger $audit,
    ) {}

    /**
     * List users, optionally filtered by role — e.g.
     * /api/v1/admin/users?role=technician for the Technicians screen.
     *
     * `status` picks which account states are included: `active` (default),
     * `deactivated`, or `all`. Deactivated accounts are soft-deleted rows, so
     * the scope is chosen with onlyTrashed/withTrashed rather than a column.
     */
    public function users(AdminUsersRequest $request): AnonymousResourceCollection
    {
        $validated = $request->validated();

        $users = $this->userQuery($validated)
            ->paginate(Pagination::perPage($validated['per_page'] ?? null));

        // Presence for the whole page in two queries — the resource then reads
        // the primed answer instead of checking each row's credentials.
        Presence::prime($users->getCollection());

        // "N online" follows every filter EXCEPT presence itself, so the
        // number stays meaningful while looking at "Offline only".
        $withoutPresence = $validated;
        unset($withoutPresence['presence']);

        return UserResource::collection($users)->additional([
            'summary' => [
                'total' => $users->total(),
                'online' => $this->userQuery($withoutPresence)->online()->count(),
            ],
        ]);
    }

    /**
     * The filtered account list as a CSV — the access-review artefact.
     * Same filters and sort as the table; the audit row records the filter
     * set, never the rows themselves.
     */
    public function exportUsers(AdminUsersRequest $request): StreamedResponse
    {
        $validated = $request->validated();

        $this->audit->log($request->user(), 'exported', null, [
            'resource' => 'user_accounts',
            'filters' => $validated,
        ]);

        $filename = 'user-accounts-'.now()->format('Ymd-His').'.csv';

        return response()->streamDownload(function () use ($validated): void {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF");

            fputcsv($out, [
                'Name', 'Username', 'Email', 'Role', 'Status', 'Email verification',
                'Added', 'Last sign-in', 'Deactivated', 'Created by',
            ]);

            foreach ($this->userQuery($validated)->lazy(200) as $user) {
                fputcsv($out, [
                    $user->name,
                    $user->username,
                    $user->email,
                    $user->role,
                    $user->deleted_at === null ? 'Active' : 'Deactivated',
                    $user->email_verified_at !== null
                        ? 'Verified'
                        : ($user->verificationStatus() === 'pending' ? 'Pending verification' : 'Verification expired'),
                    $user->created_at?->toDateString(),
                    $user->last_login_at?->toDateTimeString(),
                    $user->deleted_at?->toDateTimeString(),
                    $user->creator?->name,
                ]);
            }

            fclose($out);
        }, $filename, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    /**
     * Re-issue the email verification link for a pending account. The new
     * token replaces the old one, so any earlier link stops working. Returns
     * whether the mail transport accepted the message, so the admin can retry
     * when Gmail is unavailable.
     */
    public function resendVerificationEmail(AdminUserLifecycleRequest $request, int $id): JsonResponse
    {
        $target = User::withTrashed()->findOrFail($id);
        $result = $this->accounts->resendVerificationEmail($request->user(), $target);

        // The transport's own reason (bad App password, blocked port, wrong
        // host) is carried through to the admin: "check the mail
        // configuration" alone is not something anyone can act on.
        $message = $result['email_sent']
            ? 'A new verification email has been sent to '.$target->email.'.'
            : 'The verification email could not be sent. '
                .($result['error'] ?? 'Check the mail configuration and try again.');

        return response()->json([
            'message' => $message,
            'data' => $result,
        ]);
    }

    /**
     * Re-issue a one-time setup link for an invited account that has never
     * signed in. The URL is returned as well as emailed: mail delivery is
     * best effort, and onboarding must not depend on SMTP.
     */
    public function resendSetupLink(AdminUserLifecycleRequest $request, int $id): JsonResponse
    {
        $target = User::withTrashed()->findOrFail($id);

        return response()->json([
            'data' => ['setup_url' => $this->accounts->resendSetupLink($request->user(), $target)],
        ]);
    }

    /**
     * Email an active account's owner a password-reset link. The broker's
     * throttle is surfaced instead of silently swallowed.
     */
    public function sendPasswordReset(AdminUserLifecycleRequest $request, int $id): JsonResponse
    {
        $target = User::withTrashed()->findOrFail($id);
        $status = $this->accounts->sendPasswordReset($request->user(), $target);

        if ($status === Password::RESET_LINK_SENT) {
            return response()->json([
                'message' => 'A password reset link has been sent to '.$target->email.'.',
            ]);
        }

        if ($status === Password::RESET_THROTTLED) {
            return response()->json([
                'message' => 'A reset link was requested recently. Try again in a minute.',
            ], 429);
        }

        return response()->json([
            'message' => 'A reset link could not be sent for that account.',
        ], 422);
    }

    /**
     * End every session/token an account holds without deactivating it.
     */
    public function revokeSessions(AdminUserLifecycleRequest $request, int $id): JsonResponse
    {
        $target = User::findOrFail($id);

        return response()->json([
            'data' => ['revoked' => $this->accounts->revokeSessions($request->user(), $target)],
        ]);
    }

    /**
     * Reactivate several dormant accounts in one request.
     */
    public function bulkReactivateUsers(BulkReactivateUsersRequest $request): JsonResponse
    {
        $result = $this->accounts->reactivateMany($request->user(), $request->validated()['ids']);

        return response()->json(['data' => $result]);
    }

    /**
     * Create a staff account (admin/technician). Staff is the ONLY
     * kind of account: beneficiaries are entered on the admin Beneficiaries
     * screen and never authenticate — see UserAccountService.
     */
    public function storeUser(AdminUserStoreRequest $request): JsonResponse
    {
        $result = $this->accounts->create($request->user(), $request->validated());

        // A passwordless (invited) account carries its one-time setup link in
        // the response: email delivery depends on the configured mailer, and
        // the office must never be blocked onboarding by missing SMTP — the
        // link can be handed over directly until a mail service goes live.
        return (new UserResource($result['user']))
            ->additional([
                'setup_url' => $result['setup_url'],
                // Whether the branded verification email left the building,
                // its expiry, and the account's pending state. The account
                // exists either way; the admin can resend from the table.
                'verification' => $result['verification'],
            ])
            ->response()
            ->setStatusCode(Response::HTTP_CREATED);
    }

    /**
     * Edit an account's name/email, and its role when one is sent.
     */
    public function updateUser(AdminUserUpdateRequest $request, int $id): UserResource
    {
        // withTrashed, like reactivateUser: a deactivated account is a
        // soft-deleted row, and correcting it (an email that changed while the
        // person was away) must not answer 404.
        $user = User::withTrashed()->findOrFail($id);

        return new UserResource(
            $this->accounts->update($request->user(), $user, $request->validated()),
        );
    }

    /**
     * Deactivate an account (soft delete + end its sessions). Reversible via
     * reactivateUser, and the right answer for any account that has worked.
     */
    public function deactivateUser(AdminUserLifecycleRequest $request, int $id): UserResource
    {
        $user = User::findOrFail($id);

        return new UserResource($this->accounts->deactivate($request->user(), $user));
    }

    /**
     * Permanently delete an account — irreversible, and only for rows that
     * never accumulated records (a mistyped invite, an abandoned test
     * account). The service refuses an account that still holds records and
     * points the admin at deactivation instead. `withTrashed` because a row
     * that was deactivated first is exactly what an admin would then delete.
     */
    public function permanentlyDeleteUser(AdminUserLifecycleRequest $request, int $id): JsonResponse
    {
        $user = User::withTrashed()->findOrFail($id);

        $deleted = $this->accounts->purge($request->user(), $user);

        return response()->json([
            'message' => $deleted['name'].' has been permanently deleted.',
            'data' => $deleted,
        ]);
    }

    /**
     * Reactivate a deactivated account. `withTrashed` is required: the row is
     * soft-deleted, so the default scope cannot see it to restore it.
     */
    public function reactivateUser(AdminUserLifecycleRequest $request, int $id): UserResource
    {
        $user = User::withTrashed()->findOrFail($id);

        return new UserResource($this->accounts->reactivate($request->user(), $user));
    }

    /**
     * Deactivate several accounts in one request. Resolves to
     * { updated, failed_ids } — per-row outcomes, not a batch that dies at the
     * first refusal (the actor's own account is the expected refusal).
     */
    public function bulkDeactivateUsers(BulkDeactivateUsersRequest $request): JsonResponse
    {
        $result = $this->accounts->deactivateMany($request->user(), $request->validated()['ids']);

        return response()->json(['data' => $result]);
    }

    /**
     * One account's activity trail for the User Management detail modal:
     * events performed BY the account (sign-ins, sign-outs, password changes)
     * and events ABOUT the account (created, invited, edited, role changed,
     * deactivated, reactivated) — one append-only read of the audit log, no
     * second write path to keep in sync.
     */
    /**
     * Events the account performed itself — its own sign-ins and password
     * work. (Anything the account does to a RECORD is already attributed to
     * it in the activity-log screen; this modal cares about the account.)
     */
    private const OWNED_ACTIVITY_ACTIONS = [
        'login',
        'logout',
        'logout_all',
        'failed_login',
        'token_issued',
        'password_changed',
        'password_reset_requested',
        'password_reset_completed',
    ];

    public function userActivity(AdminUserLifecycleRequest $request, int $id): JsonResponse
    {
        $user = User::withTrashed()->with(['creator:id,name', 'emailVerificationToken'])->findOrFail($id);

        $activity = ActivityLog::query()
            ->with('actor:id,name')
            ->where(function ($query) use ($user): void {
                // Events ABOUT the account: the audit row targets it
                // (created, invited, edited, role changed, deactivated...).
                $query->where('target_type', class_basename(User::class))
                    ->where('target_id', $user->id);
            })
            ->orWhere(function ($query) use ($user): void {
                // Events BY the account: its own sign-ins and password work.
                $query->where('actor_id', $user->id)
                    ->whereIn('action', self::OWNED_ACTIVITY_ACTIONS);
            })
            ->latest('created_at')
            ->limit(50)
            ->get();

        $failed = ActivityLog::query()
            ->where('actor_id', $user->id)
            ->where('action', 'failed_login')
            ->where('created_at', '>=', now()->subDays(7));

        return response()->json(['data' => [
            'user' => new UserResource($user),
            'activity' => $activity,
            'security' => [
                'failed_logins_7d' => (clone $failed)->count(),
                'last_failed_login_at' => (clone $failed)->max('created_at'),
            ],
        ]]);
    }

    /**
     * Set a user's role. Admin-only, and an administrator cannot change their
     * own role — see UserRoleService for why that guard is not optional.
     */
    public function assignRole(AssignRoleRequest $request, int $id): UserResource
    {
        $user = User::findOrFail($id);

        return new UserResource(
            $this->roles->assignRole($request->user(), $user, $request->validated('role')),
        );
    }

    /**
     * Assign/reassign (or detach with null) a technician on a beneficiary.
     */
    public function assignTechnician(AssignTechnicianRequest $request, int $id): JsonResponse
    {
        $beneficiary = Beneficiary::findOrFail($id);

        // Delegates to the service so the change is appended to the
        // technician_assignments audit trail (who assigned whom, when,
        // and what it replaced).
        $beneficiary = $this->beneficiaries->assignTechnician(
            $beneficiary,
            $request->validated('technician_id'),
            $request->user(),
        );

        return response()->json([
            'data' => [
                'id' => $beneficiary->id,
                'technician_id' => $beneficiary->technician_id,
            ],
        ]);
    }

    /**
     * Assign/reassign (or detach with null) a technician on many beneficiaries
     * in one transaction. Responds with the applied count and the ids that
     * could not be applied (unknown/already-deleted rows), so the UI can
     * surface partial failures per row.
     */
    public function bulkAssignTechnician(BulkAssignTechnicianRequest $request): JsonResponse
    {
        $validated = $request->validated();

        $existing = Beneficiary::query()->whereIn('id', $validated['ids'])->get();

        // One audit row per actually-updated beneficiary, so the history
        // reflects each assignment individually.
        $updated = 0;
        foreach ($existing as $beneficiary) {
            $this->beneficiaries->assignTechnician(
                $beneficiary,
                $validated['technician_id'] ?? null,
                $request->user(),
            );
            $updated++;
        }

        $existingIds = $existing->pluck('id');

        $failedIds = collect($validated['ids'])
            ->map(fn ($id) => (int) $id)
            ->reject(fn ($id) => $existingIds->contains($id))
            ->values();

        return response()->json([
            'data' => [
                'updated' => $updated,
                'failed_ids' => $failedIds,
            ],
        ]);
    }

    /**
     * Beneficiaries grouped for bulk assignment: every beneficiary with its
     * current technician, paginated. Filters run server-side before
     * pagination, and `group_totals` reports the TRUE household count behind
     * each barangay header rather than the rows on this page.
     */
    public function beneficiaries(AdminBeneficiariesRequest $request): AnonymousResourceCollection
    {
        $filters = $this->directoryFilters($request);

        return BeneficiaryResource::collection(
            $this->directory->listFor(
                $request->user(),
                $filters,
                $request->validated('per_page'),
            ),
        )->additional(['group_totals' => $this->directory->groupTotalsFor($request->user(), $filters)]);
    }

    /** The directory's KPI strip — one aggregate request, program-wide. */
    public function beneficiarySummary(AdminBeneficiariesRequest $request): JsonResponse
    {
        return response()->json([
            'data' => $this->directory->summaryFor($request->user()),
        ]);
    }

    /**
     * Every id matching the active filters — the payload behind "select all N
     * matching", so a whole barangay is one bulk request.
     */
    public function beneficiaryIds(AdminBeneficiariesRequest $request): JsonResponse
    {
        $ids = $this->directory->idsFor($request->user(), $this->directoryFilters($request));

        return response()->json(['data' => $ids, 'total' => count($ids)]);
    }

    /**
     * The filtered directory as a CSV for field assignment (UTF-8 BOM so
     * Excel opens the barangay names correctly).
     */
    public function exportBeneficiaries(AdminBeneficiariesRequest $request): StreamedResponse
    {
        $filters = $this->directoryFilters($request);

        $this->audit->log($request->user(), 'exported', null, [
            'resource' => 'beneficiary_directory',
            'filters' => $filters,
        ]);

        $filename = 'beneficiaries-'.now()->format('Ymd-His').'.csv';

        return response()->streamDownload(function () use ($request, $filters): void {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF");

            fputcsv($out, [
                'Name of Farmer', 'RSBSA #', 'Ear Tag #', 'Barangay', 'Animal Type',
                'Classification', 'Sex', 'Technician', 'MOA', 'Enrolled', 'Last Visit', 'Visits',
            ]);

            foreach ($this->directory->rowsFor($request->user(), $filters) as $beneficiary) {
                fputcsv($out, [
                    $beneficiary->name_of_farmer,
                    $beneficiary->rsbsa_number,
                    $beneficiary->ear_tag_number,
                    $beneficiary->address,
                    $beneficiary->animalType?->name ?? $beneficiary->animal_type,
                    $beneficiary->animalClassification?->name,
                    $beneficiary->sex,
                    $beneficiary->technician?->name,
                    $beneficiary->moa_signed === null
                        ? 'Not on file'
                        : ($beneficiary->moa_signed ? 'Signed' : 'Not signed'),
                    $beneficiary->created_at?->toDateString(),
                    // Contact of either kind — a logged trip counts even
                    // when it produced no animal observation.
                    collect([
                        $beneficiary->monitoring_records_max_date_monitored,
                        $beneficiary->field_visits_max_visited_on,
                    ])->filter()->max() ?? '',
                    (int) $beneficiary->monitoring_records_count,
                ]);
            }

            fclose($out);
        }, $filename, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    /**
     * The account-list query shared by the paginated table and the CSV export.
     * Retired `farmer` rows are program history, not dormant accounts: they
     * never appear — under any status filter — so no screen can edit or
     * reactivate one back into a login.
     *
     * @param  array<string, mixed>  $validated
     * @return \Illuminate\Database\Eloquent\Builder<User>
     */
    private function userQuery(array $validated)
    {
        $status = $validated['status'] ?? 'active';
        $sort = $validated['sort'] ?? 'name';
        $dir = $validated['dir'] ?? 'asc';

        return User::query()
            ->with(['creator:id,name', 'emailVerificationToken'])
            ->whereIn('role', User::STAFF_ROLES)
            ->when($status === 'deactivated', fn ($q) => $q->onlyTrashed())
            ->when($status === 'all', fn ($q) => $q->withTrashed())
            ->when($validated['role'] ?? null, fn ($q, $role) => $q->where('role', $role))
            ->when($validated['search'] ?? null, function ($q, $search): void {
                $pattern = Like::contains($search);

                $q->where(function ($q) use ($pattern): void {
                    $q->where('name', 'like', $pattern)
                        ->orWhere('email', 'like', $pattern)
                        ->orWhere('username', 'like', $pattern);
                });
            })
            ->when($validated['never_signed_in'] ?? false, fn ($q) => $q->whereNull('last_login_at'))
            // Presence is a separate axis from `status`: this narrows to
            // accounts that are (or are not) signed in right now, using the
            // one shared rule in App\Support\Presence.
            ->when(($validated['presence'] ?? null) === 'online', fn ($q) => $q->online())
            ->when(($validated['presence'] ?? null) === 'offline', fn ($q) => $q->offline())
            ->orderBy($sort, $dir)
            ->orderBy('id');
    }

    /**
     * The validated filter set in the shape the directory service expects.
     *
     * @return array<string, mixed>
     */
    private function directoryFilters(AdminBeneficiariesRequest $request): array
    {
        return array_filter([
            'search' => $request->validated('search'),
            'barangay' => $request->validated('barangay'),
            'animal_type' => $request->validated('animal_type'),
            'animal_type_id' => $request->validated('animal_type_id'),
            'classification_id' => $request->validated('classification_id'),
            'assignment' => $request->validated('assignment'),
            'monitoring' => $request->validated('monitoring'),
            'missing' => $request->validated('missing'),
        ], fn ($value) => $value !== null && $value !== '');
    }

    /**
     * Import an uploaded "Livestock Monthly Monitoring Report" workbook —
     * either the consolidated monthly file or the per-barangay individual one.
     * Every sheet is parsed; rows become beneficiaries + monitoring records.
     */
    public function importMonitoringExcel(AdminExcelImportRequest $request): JsonResponse
    {
        // One transaction around parse + write + audit: a committed import
        // always has its row, a rolled-back one leaves none.
        $summary = DB::transaction(function () use ($request): array {
            $summary = $this->excel->import($request->file('file'), $request->user());

            // Data IN — the counts the confirmation screen shows, so the trail
            // says how much entered the system in this one file.
            $this->audit->log($request->user(), 'imported', null, [
                'resource' => 'monitoring_workbook',
                'file' => mb_substr((string) $request->file('file')->getClientOriginalName(), 0, 120),
                'sheets' => (int) ($summary['sheets'] ?? 0),
                'rows_read' => (int) ($summary['rows_read'] ?? 0),
                'records_created' => (int) ($summary['records_created'] ?? 0),
                'records_skipped' => (int) ($summary['records_skipped'] ?? 0),
                'beneficiaries_created' => (int) ($summary['beneficiaries_created'] ?? 0),
                'errors' => count($summary['errors'] ?? []),
            ]);

            return $summary;
        });

        return response()->json(['data' => $summary]);
    }

    /**
     * Export monitoring records as the standard monthly report workbook —
     * one sheet per month, mirroring the CVO Excel template.
     */
    public function exportMonitoringExcel(AdminExcelExportRequest $request): StreamedResponse
    {
        $classificationId = $request->validated('classification_id');

        // Data OUT — what was handed out and under which filters.
        $this->audit->log($request->user(), 'exported', null, [
            'resource' => 'monitoring_workbook',
            'filters' => array_filter([
                'month' => $request->validated('month'),
                'animal_type' => $request->validated('animal_type'),
                'classification' => $classificationId !== null
                    ? \App\Models\AnimalClassification::query()->find($classificationId)?->name
                    : null,
            ], static fn (?string $value): bool => $value !== null),
        ]);

        return $this->excel->downloadResponse(
            $request->validated('month') ?? null,
            $request->validated('animal_type') ?? null,
            $classificationId !== null ? (int) $classificationId : null,
            $classificationId !== null
                ? \App\Models\AnimalClassification::query()->find($classificationId)?->name
                : null,
        );
    }
}
