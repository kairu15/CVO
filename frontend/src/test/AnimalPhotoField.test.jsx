import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AnimalPhotoField } from "../components/AnimalPhotoField";
import { animalOwnershipApi } from "../api/animalOwnershipApi";
import { ToastProvider } from "../context/ToastContext";

vi.mock("../api/animalOwnershipApi", () => ({
  animalOwnershipApi: {
    uploadPhoto: vi.fn(),
    removePhoto: vi.fn(),
  },
}));

/**
 * jsdom has no image decoder: make the dimension probe resolve immediately so
 * the uploader's validation path can be exercised.
 */
class FakeImage {
  naturalWidth = 800;
  naturalHeight = 600;

  set src(_value) {
    queueMicrotask(() => this.onload?.());
  }
}

function renderField(props = {}) {
  return render(
    <ToastProvider>
      <AnimalPhotoField {...props} />
    </ToastProvider>,
  );
}

function chooseFile(name = "animal.jpg", type = "image/jpeg") {
  const file = new File([new Uint8Array([1, 2, 3])], name, { type });
  fireEvent.change(screen.getByLabelText("Choose animal photograph"), {
    target: { files: [file] },
  });
  return file;
}

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.Image = FakeImage;
  globalThis.URL.createObjectURL = vi.fn(() => "blob:animal-photo");
  globalThis.URL.revokeObjectURL = vi.fn();
});

describe("AnimalPhotoField", () => {
  it("previews a photo for a new animal without uploading it yet", async () => {
    const onPendingFile = vi.fn();
    renderField({ animalId: null, canManage: true, onPendingFile });

    const file = chooseFile();

    await waitFor(() => expect(onPendingFile).toHaveBeenCalledWith(file));
    expect(animalOwnershipApi.uploadPhoto).not.toHaveBeenCalled();
    expect(screen.getByText("Uploads when you save the animal.")).toBeInTheDocument();
  });

  it("uploads immediately for an existing animal and reports progress", async () => {
    const onChanged = vi.fn();
    animalOwnershipApi.uploadPhoto.mockResolvedValue({
      id: 5,
      has_photo: true,
      photo_url: "/api/v1/animals/5/photo?v=2",
    });

    renderField({
      animalId: 5,
      canManage: true,
      photoUrl: "/api/v1/animals/5/photo?v=1",
      onChanged,
    });

    const file = chooseFile("replacement.png", "image/png");

    await waitFor(() =>
      expect(animalOwnershipApi.uploadPhoto).toHaveBeenCalledWith(
        5,
        file,
        expect.any(Function),
      ),
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(screen.getByText("Photograph saved.")).toBeInTheDocument();
  });

  it("rejects a file that is not an accepted image type before calling the API", async () => {
    renderField({ animalId: 5, canManage: true });

    chooseFile("notes.gif", "image/gif");

    await waitFor(() =>
      expect(screen.getByText("Choose a JPG, PNG or WebP image.")).toBeInTheDocument(),
    );
    expect(animalOwnershipApi.uploadPhoto).not.toHaveBeenCalled();
  });

  it("shows the placeholder to a caller without photo permissions", () => {
    renderField({ animalId: 5, canManage: false });

    expect(screen.getByText("No photo yet")).toBeInTheDocument();
    expect(
      screen.getByText("No photograph has been uploaded for this animal."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /upload photo/i })).not.toBeInTheDocument();
  });
});
