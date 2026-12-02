import { dashboardTour } from "./base";

export default {
  steps: dashboardTour(
    [
      {
        id: "overview",
        target: '[data-tour="page-content"] section:first-of-type',
        titleKey: "tour.beneficiaries.overview.title",
        bodyKey: "tour.beneficiaries.overview.body",
      },
      {
        id: "add",
        target: '[data-tour="beneficiaries-add"]',
        titleKey: "tour.beneficiaries.add.title",
        bodyKey: "tour.beneficiaries.add.body",
      },
      {
        id: "kpis",
        target: '[data-tour="beneficiaries-kpis"]',
        titleKey: "tour.beneficiaries.kpis.title",
        bodyKey: "tour.beneficiaries.kpis.body",
      },
      {
        id: "filters",
        target: '[data-tour="beneficiaries-filters"]',
        titleKey: "tour.beneficiaries.filters.title",
        bodyKey: "tour.beneficiaries.filters.body",
      },
      {
        id: "list",
        target: '[data-tour="beneficiaries-list"]',
        titleKey: "tour.beneficiaries.list.title",
        bodyKey: "tour.beneficiaries.list.body",
      },
    ],
    { page: false },
  ),
};
