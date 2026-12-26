/**
 * @vitest-environment happy-dom
 *
 * The saved replies: a plain list whose rows open the editor, with deleting inside it.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import TemplatesSettingsPage from "./page";

const { viewer, templates, deleteTemplate, updateTemplate, mutation } = vi.hoisted(() => ({
  viewer: { role: "owner" },
  templates: { rows: [] as Record<string, unknown>[] },
  deleteTemplate: vi.fn(),
  updateTemplate: vi.fn(),
  mutation: () => ({ isPending: false, mutate: vi.fn() }),
}));

vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => viewer,
  useCompanyId: () => "co-1",
}));
vi.mock("@/lib/api/templates", () => ({
  useTemplates: () => ({
    isPending: false,
    isError: false,
    data: { data: templates.rows },
    refetch: vi.fn(),
  }),
  useCreateTemplate: mutation,
  useUpdateTemplate: () => ({ isPending: false, mutate: updateTemplate }),
  useDeleteTemplate: () => ({ isPending: false, mutate: deleteTemplate }),
}));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: undefined }) }));
vi.mock("@/components/settings/tag-management-card", () => ({ TagManagementCard: () => null }));

beforeEach(() => {
  viewer.role = "owner";
  deleteTemplate.mockReset();
  updateTemplate.mockReset();
  templates.rows = [
    {
      id: "t-1",
      name: "On my way",
      body: "On our way. See you in about 20 minutes.",
      category: null,
      updated_at: "2026-07-20T09:00:00.000Z",
      updated_by_name: "Dana",
    },
  ];
});
afterEach(cleanup);

describe("the saved replies", () => {
  it("shows the name and the words, and says who changed it only in the editor", () => {
    render(<TemplatesSettingsPage />);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "New template",
      "On my wayOn our way. See you in about 20 minutes.",
    ]);
    expect(screen.queryByText(/by Dana/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^On my way/ }));
    const editor = within(screen.getByRole("dialog", { name: "Edit template" }));
    expect(editor.getByText(/^Updated .* by Dana$/)).toBeInstanceOf(Element);
  });

  it("names the blanks in the list, and on the buttons that insert them", () => {
    templates.rows[0].body = "Hi {first_name}, we're on our way.";
    render(<TemplatesSettingsPage />);
    expect(screen.getByText("Hi [first name], we're on our way.")).toBeInstanceOf(Element);

    fireEvent.click(screen.getByRole("button", { name: /^On my way/ }));
    fireEvent.click(screen.getByRole("button", { name: "Address" }));
    expect(screen.getByLabelText<HTMLTextAreaElement>("Message").value).toBe(
      "Hi [first name], we're on our way. [address]",
    );
  });

  it("stores the blanks as the server reads them", async () => {
    templates.rows[0].body = "Hi {first_name}, we're on our way.";
    render(<TemplatesSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: /^On my way/ }));
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "Hello [first name], we're on our way." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(updateTemplate).toHaveBeenCalled());
    expect(updateTemplate.mock.calls[0][0].patch.body).toBe(
      "Hello {first_name}, we're on our way.",
    );
  });

  it("previews a message only when something in it will be filled in", () => {
    render(<TemplatesSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: /^On my way/ }));
    expect(screen.queryByText("Preview (for Dana)")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "First name" }));
    expect(screen.getByText("Preview (for Dana)")).toBeInstanceOf(Element);
  });

  it("speaks of parts only once a text is sent in more than one", () => {
    render(<TemplatesSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: /^On my way/ }));
    expect(screen.queryByText(/^Sent in/)).toBeNull();

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "On our way. ".repeat(20) } });
    expect(screen.getByText("Sent in 2 parts")).toBeInstanceOf(Element);
  });

  it("offers the crew's other categories, without an example in the empty field", () => {
    templates.rows = [
      { ...templates.rows[0], category: "Quoting" },
      { ...templates.rows[0], id: "t-2", name: "Deposit", category: "Money" },
    ];
    render(<TemplatesSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: /^On my way/ }));
    expect(screen.queryByRole("button", { name: "Quoting" })).toBeNull();
    expect(screen.getByRole("button", { name: "Money" })).toBeInstanceOf(Element);

    const field = screen.getByLabelText<HTMLInputElement>(/^Category/);
    expect(field.placeholder).toBe("");
    fireEvent.change(field, { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Quoting" })).toBeInstanceOf(Element);
  });

  it("says how long ago a template changed in words", () => {
    templates.rows[0].updated_at = new Date(Date.now() - 8.5 * 60_000).toISOString();
    render(<TemplatesSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: /^On my way/ }));
    expect(screen.getByText("Updated 8 minutes ago by Dana")).toBeInstanceOf(Element);
  });

  it("closes the editor before it asks about deleting", () => {
    render(<TemplatesSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: /^On my way/ }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.queryByRole("dialog", { name: "Edit template" })).toBeNull();

    const question = within(screen.getByRole("dialog", { name: 'Delete "On my way"?' }));
    fireEvent.click(question.getByRole("button", { name: "Delete" }));
    expect(deleteTemplate.mock.calls[0][0]).toBe("t-1");
  });

  it("has nothing to delete in a new one", () => {
    render(<TemplatesSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: "New template" }));
    expect(screen.getByRole("dialog", { name: "New template" })).toBeInstanceOf(Element);
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("is plain rows for somebody who may not edit", () => {
    viewer.role = "member";
    render(<TemplatesSettingsPage />);
    expect(screen.getByText("On my way")).toBeInstanceOf(Element);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers one way to make the first one", () => {
    templates.rows = [];
    render(<TemplatesSettingsPage />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});
