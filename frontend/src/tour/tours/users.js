import { dashboardTour } from "./base";

const ADMIN = ["admin"];

export default {
  steps: dashboardTour(
    [
      {
        id: "header",
        target: '[data-tour="users-header"]',
        roles: ADMIN,
        titleKey: "tour.users.header.title",
        bodyKey: "tour.users.header.body",
      },
      {
        id: "create",
        target: '[data-tour="users-create"]',
        roles: ADMIN,
        titleKey: "tour.users.create.title",
        bodyKey: "tour.users.create.body",
      },
      {
        id: "filters",
        target: '[data-tour="users-filters"]',
        roles: ADMIN,
        titleKey: "tour.users.filters.title",
        bodyKey: "tour.users.filters.body",
      },
      {
        id: "list",
        target: '[data-tour="users-list"]',
        roles: ADMIN,
        titleKey: "tour.users.list.title",
        bodyKey: "tour.users.list.body",
      },
    ],
    { page: false },
  ),
};
