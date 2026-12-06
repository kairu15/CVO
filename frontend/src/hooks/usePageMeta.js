import { useEffect } from "react";
import { site } from "../config/site";

/**
 * Set the document title, description, canonical URL, Open Graph/Twitter tags
 * and robots directive for the current route.
 *
 * The app is a single-page application, so index.html's head is reused for
 * every route. Without this effect the tab title, search snippet and link
 * preview would be identical everywhere; with it, each page describes itself
 * and client-side navigation updates the tags in place (no duplicates).
 *
 * @param {object} options
 * @param {string} options.title unique page title
 * @param {string} options.description unique page description
 * @param {string} [options.path] canonical route path, without a query string
 * @param {boolean} [options.noindex] keep private/throwaway screens out of indexes
 * @param {string} [options.image] social image path (absolute URLs pass through)
 * @param {string} [options.type] Open Graph type, normally "website"
 */
export function usePageMeta({
  title,
  description,
  path = "/",
  noindex = false,
  image = "/og-image-1200x630.png",
  type = "website",
}) {
  useEffect(() => {
    if (typeof document === "undefined") return;

    const configured = import.meta.env.VITE_SITE_URL?.trim();
    const origin = (configured || window.location.origin).replace(/\/$/, "");
    const url = `${origin}${path}`;
    const imageUrl = image.startsWith("http") ? image : `${origin}${image}`;

    document.title = title;

    setMeta("name", "description", description);
    setMeta("name", "robots", noindex ? "noindex, nofollow" : "index, follow");

    setMeta("property", "og:title", title);
    setMeta("property", "og:description", description);
    setMeta("property", "og:url", url);
    setMeta("property", "og:type", type);
    setMeta("property", "og:image", imageUrl);
    setMeta("property", "og:image:alt", `${site.office} — ${site.city}, ${site.province}`);
    setMeta("property", "og:image:width", "1200");
    setMeta("property", "og:image:height", "630");
    setMeta("property", "og:site_name", site.shortName);

    setMeta("name", "twitter:card", "summary_large_image");
    setMeta("name", "twitter:title", title);
    setMeta("name", "twitter:description", description);
    setMeta("name", "twitter:image", imageUrl);

    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (noindex) {
      canonical?.remove();
    } else {
      if (!canonical) {
        canonical = document.createElement("link");
        canonical.rel = "canonical";
        document.head.appendChild(canonical);
      }
      canonical.href = url;
    }
  }, [title, description, path, noindex, image, type]);
}

/** Insert or update one `<meta>` tag, leaving the rest of the head alone. */
function setMeta(attribute, key, content) {
  let tag = document.head.querySelector(`meta[${attribute}="${key}"]`);
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(attribute, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
}
