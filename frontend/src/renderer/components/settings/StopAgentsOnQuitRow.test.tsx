import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StopAgentsOnQuitRow } from "./StopAgentsOnQuitRow";

describe("StopAgentsOnQuitRow (orkesterHAN O6)", () => {
	it("is on by default and persists a change through uiSettings", async () => {
		const set = vi.spyOn(window.ao!.uiSettings, "set");
		const user = userEvent.setup();
		render(<StopAgentsOnQuitRow />);

		const toggle = screen.getByRole("switch", { name: "Stop running agents on quit" });
		await waitFor(() => expect(toggle).toBeChecked());
		await user.click(toggle);

		expect(set).toHaveBeenCalledWith({ stopAgentsOnQuit: false });
		await waitFor(() => expect(toggle).not.toBeChecked());
		set.mockRestore();
	});
});
