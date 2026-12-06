import { useEffect, useRef, useState } from "react";

/**
 * Mount `children` only once the wrapper approaches the viewport.
 *
 * Used for heavy, below-the-fold embeds (notably the contact map, which shares
 * MapLibre's ~1 MB chunk with the landing snapshot). Rendering the lazy import
 * on first paint pulls that chunk onto the landing page's critical path even
 * though the visitor may never scroll to it.
 *
 * `fallback` should match the children's dimensions so nothing shifts when the
 * real content mounts. Without IntersectionObserver the children mount
 * immediately — the optimisation degrades to the old behaviour.
 *
 * @param {object} props
 * @param {import("react").ReactNode} props.children
 * @param {import("react").ReactNode} [props.fallback]
 * @param {string} [props.rootMargin] how early to start loading
 */
export function DeferUntilVisible({
  children,
  fallback = null,
  rootMargin = "300px",
}) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(
    () => typeof IntersectionObserver === "undefined",
  );

  useEffect(() => {
    if (visible) return undefined;

    const node = ref.current;
    if (!node) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [visible, rootMargin]);

  return (
    <div ref={ref}>
      {visible ? children : fallback}
    </div>
  );
}
