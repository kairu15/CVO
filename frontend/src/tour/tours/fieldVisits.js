import { dashboardTour } from "./base";

export default {
  steps: dashboardTour(
    [
      {
        id: "overview",
        target: '[data-tour="page-content"] section:first-of-type',
        titleKey: "tour.fieldVisits.overview.title",
        bodyKey: "tour.fieldVisits.overview.body",
      },
      {
        id: "log",
        target: '[data-tour="field-visits-log"]',
        titleKey: "tour.fieldVisits.log.title",
        bodyKey: "tour.fieldVisits.log.body",
      },
      {
        id: "filters",
        target: '[data-tour="field-visits-filters"]',
        titleKey: "tour.fieldVisits.filters.title",
        bodyKey: "tour.fieldVisits.filters.body",
      },
      {
        id: "export",
        target: '[data-tour="field-visits-export"]',
        titleKey: "tour.fieldVisits.export.title",
        bodyKey: "tour.fieldVisits.export.body",
      },
      {
        id: "list",
        target: '[data-tour="field-visits-list"]',
        titleKey: "tour.fieldVisits.list.title",
        bodyKey: "tour.fieldVisits.list.body",
      },
    ],
    { page: false },
  ),
};
