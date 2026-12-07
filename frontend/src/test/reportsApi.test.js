import { describe, expect, it, vi, beforeEach } from "vitest";
import { api } from "../api/client";
import { reportsApi } from "../api/reportsApi";

vi.mock("../api/client", () => ({
  api: {
    post: vi.fn(),
  },
}));

describe("reportsApi.exportTemplate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses the server filename when Content-Disposition is readable", async () => {
    api.post.mockResolvedValue({
      data: new Blob(["workbook"]),
      headers: { "content-disposition": 'attachment; filename="server-report.xlsx"' },
    });

    const file = await reportsApi.exportTemplate({ name: "My Custom Report" });

    expect(file.filename).toBe("server-report.xlsx");
  });

  it("names the file after the entered report name when the header is hidden", async () => {
    api.post.mockResolvedValue({
      data: new Blob(["workbook"]),
      headers: {},
    });

    const file = await reportsApi.exportTemplate({ name: "Dawis — September 2026" });

    expect(file.filename).toBe("dawis-september-2026.xlsx");
  });
});
