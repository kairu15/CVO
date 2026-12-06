import { usePageMeta } from "../hooks/usePageMeta";

/**
 * Declarative wrapper around `usePageMeta`.
 *
 * Pages render `<PageMeta title=... description=... path=... />` so the route's
 * metadata lives next to the page it describes. The hook holds the DOM work.
 */
export function PageMeta(props) {
  usePageMeta(props);
  return null;
}
