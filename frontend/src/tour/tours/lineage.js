import { dashboardTour } from "./base";

export default {
  steps: dashboardTour(
    [
      {
        id: "header",
        target: '[data-tour="lineage-header"]',
        titleKey: "tour.lineage.header.title",
        bodyKey: "tour.lineage.header.body",
      },
      {
        id: "chain",
        target: '[data-tour="lineage-chain"]',
        titleKey: "tour.lineage.chain.title",
        bodyKey: "tour.lineage.chain.body",
      },
      {
        id: "tag",
        target: '[data-tour="lineage-tag"]',
        titleKey: "tour.lineage.tag.title",
        bodyKey: "tour.lineage.tag.body",
      },
      {
        id: "tree",
        target: '[data-tour="lineage-tree"]',
        titleKey: "tour.lineage.tree.title",
        bodyKey: "tour.lineage.tree.body",
      },
    ],
    { page: false },
  ),
};
