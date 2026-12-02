import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EmailConfigurationSection } from "../components/EmailConfigurationSection";
import { emailSettingsApi } from "../api/emailSettingsApi";

vi.mock("../api/emailSettingsApi", () => ({
  emailSettingsApi: {
    get: vi.fn(),
    save: vi.fn(),
    test: vi.fn(),
  },
}));

const CONFIG = {
  office_email: "cvo@cityvets.org",
  smtp_host: "smtp.gmail.com",
  smtp_port: 587,
  smtp_encryption: "tls",
  smtp_username: "cvo@cityvets.org",
  smtp_from_name: "City Veterinary Office",
  smtp_enabled: true,
  has_password: true,
  configured: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  emailSettingsApi.get.mockResolvedValue(CONFIG);
  emailSettingsApi.save.mockResolvedValue({
    data: CONFIG,
    message: "Email configuration saved and verified.",
  });
  emailSettingsApi.test.mockResolvedValue({
    data: { status: "sent", recipient: "cvo@cityvets.org" },
    message: "Test email sent to cvo@cityvets.org.",
  });
});

describe("EmailConfigurationSection", () => {
  it("never displays the saved SMTP password", async () => {
    render(<EmailConfigurationSection />);

    expect(await screen.findByLabelText("Password / app password")).toHaveValue("");
    expect(screen.getByText(/A password is saved/)).toBeInTheDocument();
    expect(screen.getByText("Configured")).toBeInTheDocument();
  });

  it("saves the visible fields and leaves a blank password unchanged", async () => {
    render(<EmailConfigurationSection />);

    const host = await screen.findByLabelText("Host");
    await userEvent.clear(host);
    await userEvent.type(host, "smtp.office365.com");
    await userEvent.click(screen.getByRole("button", { name: "Save email settings" }));

    await waitFor(() =>
      expect(emailSettingsApi.save).toHaveBeenCalledWith(
        expect.objectContaining({
          office_email: "cvo@cityvets.org",
          smtp_host: "smtp.office365.com",
          smtp_port: 587,
          smtp_encryption: "tls",
          smtp_enabled: true,
          verify: true,
        }),
      ),
    );
    expect(emailSettingsApi.save.mock.calls[0][0]).not.toHaveProperty("smtp_password");
    expect(await screen.findByText("Email configuration saved and verified.")).toBeInTheDocument();
  });

  it("tells admins to replace a sample account with the real Gmail account", async () => {
    emailSettingsApi.get.mockResolvedValue({
      ...CONFIG,
      office_email: "cvo@example.gov.ph",
      smtp_username: "samplekylleuser@gmail.com",
      has_password: false,
      configured: false,
      requires_real_account: true,
      placeholder_fields: ["office_email", "smtp_username"],
    });

    render(<EmailConfigurationSection />);

    expect(await screen.findByText("Real account required")).toBeInTheDocument();
    expect(screen.getByText(/Use a real CVO Gmail account/)).toBeInTheDocument();
    expect(
      screen.getByText(/This is an example address, not a real mailbox/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/This is a sample fallback, not a real Gmail account/),
    ).toBeInTheDocument();
  });

  it("sends an actual test through the API and reports the recipient", async () => {
    render(<EmailConfigurationSection />);

    await screen.findByLabelText("Host");
    await userEvent.click(screen.getByRole("button", { name: "Send test email" }));

    await waitFor(() => expect(emailSettingsApi.test).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Test email sent to cvo@cityvets.org.")).toBeInTheDocument();
  });
});
