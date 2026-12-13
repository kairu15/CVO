import { Icon } from "./Icons";
import { Select } from "./Select";

/**
 * The shared list footer: "Showing X of Y <noun>" on the left, and
 * Prev / Page X of Y / Next on the right.
 *
 * One component so every paginated table and list reads the same way, rather
 * than each page inventing its own footer. It renders nothing until there is
 * more than one page, so a short list carries no dead controls.
 *
 * @param {object} props
 * @param {{total?: number, current_page?: number, last_page?: number}} props.meta
 *   the paginator `meta` from the API envelope
 * @param {number} props.shown rows rendered on the current page
 * @param {string} [props.noun] singular row label ("record", "animal", …)
 * @param {string} [props.plural] plural override when appending "s" would be
 *   wrong ("beneficiaries", "notes" is fine, …)
 * @param {(page: number) => void} props.onPageChange
 * @param {number} [props.pageSize] current rows per page (optional selector)
 * @param {number[]} [props.pageSizeOptions] e.g. [25, 50]
 * @param {(size: number) => void} [props.onPageSizeChange]
 */
export function PaginationFooter({
  meta,
  shown,
  noun = "record",
  plural,
  onPageChange,
  pageSize,
  pageSizeOptions,
  onPageSizeChange,
}) {
  if (!meta || !meta.total) return null;

  // A single-page list normally carries no dead controls, but when the caller
  // offers a page-size selector that control is still useful.
  if ((!meta.last_page || meta.last_page <= 1) && !pageSizeOptions?.length) return null;

  const total = meta.total ?? shown;
  const page = meta.current_page ?? 1;
  const lastPage = meta.last_page ?? 1;
  const label = total === 1 ? noun : (plural ?? `${noun}s`);

  return (
    <div className="flex flex-col gap-3 border-t border-[var(--hr-line)] px-4 py-3 text-xs text-[var(--hr-muted)] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      <span className="min-w-0">
        Showing {shown} of {total} {label}
      </span>

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 sm:justify-start sm:gap-3">
        {pageSizeOptions?.length > 0 && onPageSizeChange && (
          <label className="flex items-center gap-1.5">
            <span className="sr-only">Rows per page</span>
            <Select
              wrapperClassName="cvo-select--auto"
              className="min-h-9 rounded-pill border border-[var(--hr-line)] bg-white px-2.5 py-1.5 text-xs font-medium text-[var(--hr-muted)] dark:bg-transparent"
              value={pageSize ?? pageSizeOptions[0]}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              aria-label="Rows per page"
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size} / page
                </option>
              ))}
            </Select>
          </label>
        )}
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          className="inline-flex min-h-9 items-center gap-1 rounded-pill border border-[var(--hr-line)] bg-white px-3.5 py-1.5 font-medium text-[var(--hr-muted)] transition hover:bg-[var(--hr-surface-subtle)] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-transparent"
        >
          <Icon name="chevron-down" className="h-3.5 w-3.5 rotate-90" />
          Prev
        </button>

        <span className="tabular-nums">
          Page {page} of {lastPage}
        </span>

        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= lastPage}
          className="inline-flex min-h-9 items-center gap-1 rounded-pill border border-[var(--hr-line)] bg-white px-3.5 py-1.5 font-semibold text-slate-800 transition hover:bg-[var(--hr-surface-subtle)] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-transparent dark:text-slate-900"
        >
          Next
          <Icon name="chevron-down" className="h-3.5 w-3.5 -rotate-90" />
        </button>
      </div>
    </div>
  );
}
