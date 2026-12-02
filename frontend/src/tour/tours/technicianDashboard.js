import { dashboardTour } from "./base";

export default {
  steps: dashboardTour(
    [
      {
        id: "overview",
        target: '[data-tour="technician-header"]',
        titleKey: "tour.technicianDashboard.overview.title",
        bodyKey: "tour.technicianDashboard.overview.body",
      },
      {
        id: "kpis",
        target: '[data-tour="technician-kpis"]',
        titleKey: "tour.technicianDashboard.kpis.title",
        bodyKey: "tour.technicianDashboard.kpis.body",
      },
      {
        id: "tasks",
        target: '[data-tour="technician-tasks"]',
        titleKey: "tour.technicianDashboard.tasks.title",
        bodyKey: "tour.technicianDashboard.tasks.body",
      },
      {
        id: "updates",
        target: '[data-tour="technician-updates"]',
        titleKey: "tour.technicianDashboard.updates.title",
        bodyKey: "tour.technicianDashboard.updates.body",
      },
      {
        id: "map",
        target: '[data-tour="technician-map"]',
        titleKey: "tour.technicianDashboard.map.title",
        bodyKey: "tour.technicianDashboard.map.body",
      },
    ],
    { page: false },
  ),
};
