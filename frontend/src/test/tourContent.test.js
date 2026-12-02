import { describe, expect, it } from "vitest";
import en from "../i18n/locales/en.json";
import fil from "../i18n/locales/fil.json";
import ceb from "../i18n/locales/ceb.json";
import { TOUR_ROUTES, tourForPath } from "../tour/tourRoutes";

function valueAt(object, path) {
  return path.split(".").reduce((value, key) => value?.[key], object);
}

describe("tour content", () => {
  it("gives every registered route a tour with at least four steps", async () => {
    for (const entry of TOUR_ROUTES) {
      const module = await entry.load();
      const steps = module.default?.steps ?? [];
      expect(steps.length, entry.id).toBeGreaterThanOrEqual(4);
      expect(steps.length, entry.id).toBeLessThanOrEqual(9);
      for (const step of steps) {
        expect(step.target, `${entry.id}:${step.id}`).toMatch(/data-tour=/);
        expect(step.titleKey, `${entry.id}:${step.id}`).toMatch(/^tour\./);
        expect(step.bodyKey, `${entry.id}:${step.id}`).toMatch(/^tour\./);
      }
    }
  });

  it("has every step key in English, Filipino and Cebuano", async () => {
    for (const entry of TOUR_ROUTES) {
      const module = await entry.load();
      for (const step of module.default?.steps ?? []) {
        for (const locale of [en, fil, ceb]) {
          expect(valueAt(locale, step.titleKey), step.titleKey).toBeTruthy();
          expect(valueAt(locale, step.bodyKey), step.bodyKey).toBeTruthy();
        }
      }
      for (const locale of [en, fil, ceb]) {
        expect(valueAt(locale, entry.nameKey), entry.nameKey).toBeTruthy();
      }
    }
  });

  it("resolves role routes and dynamic lineage routes to their tours", () => {
    expect(tourForPath("/dashboard/admin/beneficiaries")?.id).toBe("beneficiaries");
    expect(tourForPath("/dashboard/technician/field-visits/")?.id).toBe(
      "technicianFieldVisits",
    );
    expect(tourForPath("/dashboard/admin/beneficiaries/42/lineage")?.id).toBe("lineage");
    expect(tourForPath("/not-a-covered-page")).toBeNull();
  });

  it("contains no write API calls in tour definitions", async () => {
    for (const entry of TOUR_ROUTES) {
      const module = await entry.load();
      const source = JSON.stringify(module.default?.steps ?? []);
      expect(source, entry.id).not.toMatch(/post|put|patch|delete|\.create\(|\.update\(/i);
    }
  });
});
