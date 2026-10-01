import { describe, expect, it } from "vitest";
import { visibleGlobalSettings } from "./settingsCatalog";

describe("Updates settings section (orkesterHAN upstream gate)", () => {
	it("is hidden unless upstream updates are enabled", () => {
		const ids = (updatesEnabled?: boolean) => visibleGlobalSettings({ cloudEnabled: false, updatesEnabled }).map((item) => item.id);
		expect(ids()).not.toContain("updates");
		expect(ids(false)).not.toContain("updates");
		expect(ids(true)).toContain("updates");
	});
});
